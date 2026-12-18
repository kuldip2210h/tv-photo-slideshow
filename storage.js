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

function isBlobEnabled() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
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

async function readJson(key) {
  if (isBlobEnabled()) {
    const { get } = getBlobSdk();
    try {
      const res = await get(`state/${key}`, { access: 'private', useCache: false });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const text = await new Response(res.stream).text();
      if (!text || !text.trim()) return null;
      return JSON.parse(text);
    } catch (err) {
      if (err?.name === 'BlobNotFoundError' || err?.statusCode === 404) return null;
      throw err;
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
  if (isBlobEnabled()) {
    const { put } = getBlobSdk();
    await put(`state/${key}`, JSON.stringify(dataObj, null, 2), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json'
    });
    return;
  }

  const filePath = path.join(DATA_DIR, key);
  atomicWriteLocalJson(filePath, dataObj);
}

async function saveMedia(filename, buffer, contentType) {
  const safeName = path.basename(filename);
  if (isBlobEnabled()) {
    const { put } = getBlobSdk();
    await put(`media/${safeName}`, buffer, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: contentType || 'application/octet-stream'
    });
    return;
  }

  ensureLocalDirs();
  const filePath = path.join(UPLOADS_DIR, safeName);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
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

async function streamMedia(filename, res) {
  const safeName = path.basename(filename);
  if (!safeName || safeName === '.' || safeName === '..') {
    return res.status(400).end();
  }

  if (isBlobEnabled()) {
    const { get } = getBlobSdk();
    try {
      const result = await get(`media/${safeName}`, { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return res.status(404).json({ error: 'Media not found.' });
      }
      res.setHeader('Content-Type', result.blob?.contentType || guessContentType(safeName));
      res.setHeader('Cache-Control', 'private, max-age=3600');
      Readable.fromWeb(result.stream).pipe(res);
      return;
    } catch (err) {
      if (err?.name === 'BlobNotFoundError' || err?.statusCode === 404) {
        return res.status(404).json({ error: 'Media not found.' });
      }
      throw err;
    }
  }

  ensureLocalDirs();
  const filePath = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media not found.' });
  }
  res.setHeader('Content-Type', guessContentType(safeName));
  res.setHeader('Cache-Control', 'private, no-store');
  fs.createReadStream(filePath).pipe(res);
}

async function deleteMedia(filename) {
  const safeName = path.basename(filename);
  if (isBlobEnabled()) {
    const { del } = getBlobSdk();
    try {
      await del(`media/${safeName}`);
    } catch {}
    return;
  }

  const filePath = path.join(UPLOADS_DIR, safeName);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

async function mediaExists(filename) {
  const safeName = path.basename(filename);
  if (isBlobEnabled()) {
    const { head } = getBlobSdk();
    try {
      await head(`media/${safeName}`);
      return true;
    } catch {
      return false;
    }
  }
  return fs.existsSync(path.join(UPLOADS_DIR, safeName));
}

module.exports = {
  isBlobEnabled,
  readJson,
  writeJson,
  saveMedia,
  streamMedia,
  deleteMedia,
  mediaExists
};
