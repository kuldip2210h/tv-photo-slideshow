const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

let blobSdk = null;
function getBlobSdk() {
  if (!blobSdk) {
    blobSdk = require('@vercel/blob');
  }
  return blobSdk;
}

let sqlClient = null;
let pgSchemaPromise = null;

function getCfStorageUrl() {
  return (process.env.CLOUDFLARE_STORAGE_URL || '').trim().replace(/\/+$/, '');
}

function getCfStorageToken() {
  return (process.env.CLOUDFLARE_STORAGE_TOKEN || '').trim();
}

function isCloudflareStorageEnabled() {
  return Boolean(getCfStorageUrl() && getCfStorageToken());
}

async function cfRequest(subpath, options = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${getCfStorageUrl()}${subpath}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${getCfStorageToken()}`,
          ...(options.headers || {})
        }
      });
      if (res.status >= 500 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  throw lastErr || new Error('Cloudflare storage request failed.');
}

function getDbUrl() {
  return process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

function isPostgresEnabled() {
  return Boolean(getDbUrl());
}

function isBlobEnabled() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

let blobSuspended = false;
let pgQuotaExceededUntil = 0;
const PG_QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

function isPgQuotaError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('402') ||
    msg.includes('exceeded the quota') ||
    msg.includes('quota') ||
    msg.includes('compute time')
  );
}

function isPgActive() {
  return isPostgresEnabled() && Date.now() >= pgQuotaExceededUntil;
}

function markPgQuotaIfNeeded(err) {
  if (isPgQuotaError(err)) {
    pgQuotaExceededUntil = Date.now() + PG_QUOTA_COOLDOWN_MS;
    return true;
  }
  return false;
}

function getStorageMode() {
  if (isCloudflareStorageEnabled()) return 'cloudflare-d1';
  if (isPostgresEnabled()) {
    return Date.now() < pgQuotaExceededUntil ? 'postgres-quota-exceeded' : 'postgres';
  }
  if (isBlobEnabled()) return blobSuspended ? 'blob-suspended' : 'vercel-blob';
  if (process.env.VERCEL) return 'ephemeral-tmp';
  return 'local-disk';
}

function isBlobSuspendedErr(err) {
  const msg = String(err?.message || err?.name || '').toLowerCase();
  return err?.name === 'BlobStoreSuspendedError' || msg.includes('suspended');
}

async function getPg() {
  if (!sqlClient) {
    const { neon } = require('@neondatabase/serverless');
    sqlClient = neon(getDbUrl());
  }
  if (!pgSchemaPromise) {
    pgSchemaPromise = (async () => {
      await sqlClient`
        CREATE TABLE IF NOT EXISTS tv_kv (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `;
      await sqlClient`
        CREATE TABLE IF NOT EXISTS tv_media (
          filename TEXT PRIMARY KEY,
          content_type TEXT NOT NULL,
          data_base64 TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      pgSchemaPromise = null;
      throw err;
    });
  }
  await pgSchemaPromise;
  return sqlClient;
}

const LOCAL_BASE = process.env.VERCEL
  ? path.join('/tmp', 'tv-project')
  : __dirname;

const DATA_DIR = path.join(LOCAL_BASE, 'data');
const UPLOADS_DIR = path.join(LOCAL_BASE, 'uploads');

function ensureLocalDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function atomicWriteLocalJson(filePath, dataObj) {
  ensureLocalDirs();
  const json = JSON.stringify(dataObj, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, json, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

function guessContentType(filename) {
  const ext = path.extname(filename).toLowerCase();
  const map = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif'
  };
  return map[ext] || 'application/octet-stream';
}

async function readJson(key) {
  if (isCloudflareStorageEnabled()) {
    const cfRes = await cfRequest(`/kv/${encodeURIComponent(key)}`);
    if (cfRes.status === 404) return null;
    if (!cfRes.ok) throw new Error(`Cloudflare D1 read error (${cfRes.status})`);
    const body = await cfRes.json();
    if (!body?.value) return null;
    return JSON.parse(body.value);
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      const rows = await sql`SELECT value FROM tv_kv WHERE key = ${key} LIMIT 1`;
      if (!rows || rows.length === 0) return null;
      return typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { get } = getBlobSdk();
    try {
      const res = await get(`tv-slideshow/state/${key}`, { access: 'private', useCache: false });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const text = await new Response(res.stream).text();
      if (!text || !text.trim()) return null;
      return JSON.parse(text);
    } catch (err) {
      if (err?.name === 'BlobNotFoundError' || err?.statusCode === 404) return null;
      if (isBlobSuspendedErr(err)) {
        blobSuspended = true;
      } else {
        throw err;
      }
    }
  }

  ensureLocalDirs();
  const filePath = path.join(DATA_DIR, key);
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw || !raw.trim()) return null;
  return JSON.parse(raw);
}

async function writeJson(key, dataObj) {
  if (isCloudflareStorageEnabled()) {
    const cfRes = await cfRequest(`/kv/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: JSON.stringify(dataObj) })
    });
    if (!cfRes.ok) throw new Error(`Cloudflare D1 write error (${cfRes.status})`);
    return;
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      const payload = JSON.stringify(dataObj);
      await sql`
        INSERT INTO tv_kv (key, value, updated_at)
        VALUES (${key}, ${payload}::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;
      return;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { put } = getBlobSdk();
    try {
      await put(`tv-slideshow/state/${key}`, JSON.stringify(dataObj, null, 2), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      });
      return;
    } catch (err) {
      if (isBlobSuspendedErr(err)) {
        blobSuspended = true;
      } else {
        throw err;
      }
    }
  }

  const filePath = path.join(DATA_DIR, key);
  atomicWriteLocalJson(filePath, dataObj);
}

async function saveMedia(filename, buffer, contentType) {
  const safeName = path.basename(filename);
  const mime = contentType || guessContentType(safeName);

  if (isCloudflareStorageEnabled()) {
    const cfRes = await cfRequest(`/media/${encodeURIComponent(safeName)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentType: mime,
        dataBase64: buffer.toString('base64')
      })
    });
    if (!cfRes.ok) throw new Error(`Cloudflare D1 media write error (${cfRes.status})`);
    return;
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      const b64 = buffer.toString('base64');
      await sql`
        INSERT INTO tv_media (filename, content_type, data_base64)
        VALUES (${safeName}, ${mime}, ${b64})
        ON CONFLICT (filename) DO UPDATE SET content_type = EXCLUDED.content_type, data_base64 = EXCLUDED.data_base64
      `;
      return;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { put } = getBlobSdk();
    try {
      await put(`tv-slideshow/media/${safeName}`, buffer, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: mime
      });
      return;
    } catch (err) {
      if (isBlobSuspendedErr(err)) {
        blobSuspended = true;
      } else {
        throw err;
      }
    }
  }

  ensureLocalDirs();
  const filePath = path.join(UPLOADS_DIR, safeName);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, filePath);
}

async function streamMedia(filename, req, res, allowPublicCache = false) {
  const safeName = path.basename(filename || '');
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName) || safeName === '.' || safeName === '..') {
    return res.status(400).json({ error: 'Invalid filename.' });
  }

  const etag = `"tvmedia-${safeName}"`;
  const cacheHeader = allowPublicCache
    ? 'public, max-age=31536000, immutable'
    : 'private, max-age=86400, immutable';

  if (req && req.headers && req.headers['if-none-match'] === etag) {
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', cacheHeader);
    return res.status(304).end();
  }

  if (isCloudflareStorageEnabled()) {
    const cfRes = await cfRequest(`/media/${encodeURIComponent(safeName)}`);
    if (cfRes.status === 404) {
      return res.status(404).json({ error: 'Media not found.' });
    }
    if (!cfRes.ok) {
      return res.status(502).json({ error: `Cloudflare D1 media error (${cfRes.status})` });
    }
    const payload = await cfRes.json();
    const buf = Buffer.from(payload.dataBase64, 'base64');
    res.setHeader('Content-Type', payload.contentType || guessContentType(safeName));
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', cacheHeader);
    res.send(buf);
    return;
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      const rows = await sql`SELECT content_type, data_base64 FROM tv_media WHERE filename = ${safeName} LIMIT 1`;
      if (!rows || rows.length === 0) {
        return res.status(404).json({ error: 'Media not found.' });
      }
      const buf = Buffer.from(rows[0].data_base64, 'base64');
      res.setHeader('Content-Type', rows[0].content_type || guessContentType(safeName));
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheHeader);
      res.send(buf);
      return;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { get } = getBlobSdk();
    try {
      const result = await get(`tv-slideshow/media/${safeName}`, { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return res.status(404).json({ error: 'Media not found.' });
      }
      res.setHeader('Content-Type', result.blob?.contentType || guessContentType(safeName));
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheHeader);
      Readable.fromWeb(result.stream).pipe(res);
      return;
    } catch (err) {
      if (err?.name === 'BlobNotFoundError' || err?.statusCode === 404) {
        return res.status(404).json({ error: 'Media not found.' });
      }
      if (isBlobSuspendedErr(err)) {
        blobSuspended = true;
      } else {
        throw err;
      }
    }
  }

  ensureLocalDirs();
  const filePath = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media not found.' });
  }
  res.setHeader('Content-Type', guessContentType(safeName));
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', cacheHeader);
  fs.createReadStream(filePath).pipe(res);
}

async function deleteMedia(filename) {
  const safeName = path.basename(filename);
  if (isCloudflareStorageEnabled()) {
    await cfRequest(`/media/${encodeURIComponent(safeName)}`, { method: 'DELETE' });
    return;
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      await sql`DELETE FROM tv_media WHERE filename = ${safeName}`;
      return;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { del } = getBlobSdk();
    try {
      await del(`tv-slideshow/media/${safeName}`);
      return;
    } catch (err) {
      if (isBlobSuspendedErr(err)) blobSuspended = true;
      else return;
    }
  }

  const filePath = path.join(UPLOADS_DIR, safeName);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

async function mediaExists(filename) {
  const safeName = path.basename(filename);
  if (isCloudflareStorageEnabled()) {
    const cfRes = await cfRequest(`/media/${encodeURIComponent(safeName)}`, { method: 'HEAD' });
    return cfRes.status === 200;
  }

  if (isPgActive()) {
    try {
      const sql = await getPg();
      const rows = await sql`SELECT 1 FROM tv_media WHERE filename = ${safeName} LIMIT 1`;
      return rows.length > 0;
    } catch (err) {
      if (!markPgQuotaIfNeeded(err)) throw err;
    }
  }

  if (isBlobEnabled() && !blobSuspended) {
    const { head } = getBlobSdk();
    try {
      await head(`tv-slideshow/media/${safeName}`);
      return true;
    } catch (err) {
      if (isBlobSuspendedErr(err)) blobSuspended = true;
      else return false;
    }
  }
  return fs.existsSync(path.join(UPLOADS_DIR, safeName));
}

module.exports = {
  getStorageMode,
  isBlobEnabled,
  readJson,
  writeJson,
  saveMedia,
  streamMedia,
  deleteMedia,
  mediaExists
};
