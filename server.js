const express = require('express');
const multer = require('multer');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const storageAdapter = require('./storage');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const VIEWS_DIR = path.join(__dirname, 'views');

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']);
const SESSION_COOKIE_NAME = 'tv_studio_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEFAULT_TV_COUNT = 10;

const DEFAULT_TV_SETTINGS = {
  duration: 6,
  transition: 'fade',
  fit: 'contain',
  showClock: true,
  showProgress: true,
  loop: true
};

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function resolveTvId(raw) {
  if (!raw || typeof raw !== 'string') return 'tv-1';
  const clean = raw.trim().toLowerCase();
  if (/^\d{1,3}$/.test(clean)) return `tv-${Number(clean)}`;
  const slug = clean.replace(/[^a-z0-9-_]/g, '').slice(0, 32);
  return slug || 'tv-1';
}

function createDefaultTv(tvId, displayName) {
  return {
    id: tvId,
    name: displayName || tvId.toUpperCase().replace('-', ' '),
    settings: { ...DEFAULT_TV_SETTINGS },
    privacyLocked: false,
    lastCommand: null,
    slides: [
      {
        id: `${tvId}-welcome`,
        type: 'text',
        url: null,
        originalName: 'Welcome Slide',
        text: `${displayName || tvId.toUpperCase().replace('-', ' ')} Ready!\nUpload JPG photos, send GIFs, or write text from the Admin Panel.`,
        textStyle: {
          position: 'center',
          color: '#ffffff',
          size: 'large',
          backdrop: 'glass',
          bgGradient: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)'
        },
        duration: null,
        active: true,
        createdAt: new Date().toISOString()
      }
    ]
  };
}

function normalizeTv(tvId, rawTv = {}) {
  const defaultName = /^tv-(\d+)$/.test(tvId) ? `TV ${tvId.slice(3)}` : tvId.toUpperCase();
  return {
    id: tvId,
    name: typeof rawTv.name === 'string' && rawTv.name.trim() ? rawTv.name.trim().slice(0, 48) : defaultName,
    settings: { ...DEFAULT_TV_SETTINGS, ...(rawTv.settings || {}) },
    privacyLocked: rawTv.privacyLocked === true,
    lastCommand: rawTv.lastCommand || null,
    slides: Array.isArray(rawTv.slides) ? rawTv.slides : []
  };
}

function normalizeState(parsed) {
  const tvs = {};

  if (parsed && parsed.tvs && typeof parsed.tvs === 'object') {
    for (const [rawId, rawTv] of Object.entries(parsed.tvs)) {
      const tvId = resolveTvId(rawId);
      tvs[tvId] = normalizeTv(tvId, rawTv);
    }
  } else if (parsed && Array.isArray(parsed.slides)) {
    // Migrate legacy single-TV state seamlessly into tv-1
    tvs['tv-1'] = normalizeTv('tv-1', {
      name: 'TV 1',
      settings: parsed.settings,
      lastCommand: parsed.lastCommand,
      slides: parsed.slides
    });
  }

  for (let i = 1; i <= DEFAULT_TV_COUNT; i++) {
    const id = `tv-${i}`;
    if (!tvs[id]) {
      tvs[id] = createDefaultTv(id, `TV ${i}`);
    }
  }

  return {
    version: Number(parsed?.version) || 1,
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : 'init',
    tvs
  };
}

function getOrderedTvIds(tvs) {
  return Object.keys(tvs).sort((a, b) => {
    const ma = /^tv-(\d+)$/.exec(a);
    const mb = /^tv-(\d+)$/.exec(b);
    if (ma && mb) return Number(ma[1]) - Number(mb[1]);
    if (ma) return -1;
    if (mb) return 1;
    return a.localeCompare(b);
  });
}

function buildTvsSummary(state) {
  return getOrderedTvIds(state.tvs).map((id) => {
    const tv = state.tvs[id];
    const activeSlides = tv.slides.filter((s) => s.active !== false).length;
    return {
      id: tv.id,
      name: tv.name,
      totalSlides: tv.slides.length,
      activeSlides,
      privacyLocked: tv.privacyLocked
    };
  });
}

function isMediaReferencedAnywhere(state, url) {
  for (const tv of Object.values(state.tvs)) {
    if (tv.slides.some((s) => s.url === url)) return true;
  }
  return false;
}

async function readState() {
  try {
    const primary = await storageAdapter.readJson('slides.json');
    if (primary) return normalizeState(primary);
  } catch (err) {
    console.error('Primary slides.json unreadable, checking backup:', err.message);
  }

  try {
    const backup = await storageAdapter.readJson('slides.backup.json');
    if (backup) {
      const recovered = normalizeState(backup);
      await storageAdapter.writeJson('slides.json', recovered);
      console.warn('Recovered slides.json from backup successfully.');
      return recovered;
    }
  } catch (err) {
    console.error('Backup slides.backup.json unreadable:', err.message);
  }

  const initial = normalizeState({});
  await storageAdapter.writeJson('slides.json', initial);
  return initial;
}

async function writeState(state) {
  const normalized = normalizeState(state);
  normalized.version = (Number(normalized.version) || 0) + 1;
  normalized.updatedAt = new Date().toISOString();

  try {
    const existing = await storageAdapter.readJson('slides.json');
    if (existing) {
      await storageAdapter.writeJson('slides.backup.json', existing);
    }
  } catch {
    // Ignore backup step if primary was corrupted
  }

  await storageAdapter.writeJson('slides.json', normalized);
  return normalized;
}

async function readSecurityConfig() {
  try {
    const existing = await storageAdapter.readJson('security.json');
    if (existing && typeof existing.sessionSecret === 'string' && existing.sessionSecret.length >= 32) {
      return {
        pinHash: typeof existing.pinHash === 'string' ? existing.pinHash : null,
        sessionSecret: existing.sessionSecret,
        protectTv: existing.protectTv !== false,
        privacyLocked: existing.privacyLocked === true,
        updatedAt: typeof existing.updatedAt === 'string' ? existing.updatedAt : 'init'
      };
    }
  } catch {
    // Recreate security config if corrupted
  }

  const fresh = {
    pinHash: null,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    protectTv: true,
    privacyLocked: false,
    updatedAt: new Date().toISOString()
  };
  await storageAdapter.writeJson('security.json', fresh);
  return fresh;
}

async function writeSecurityConfig(cfg) {
  cfg.updatedAt = new Date().toISOString();
  await storageAdapter.writeJson('security.json', cfg);
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(String(pin), salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function createSessionToken(secret) {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + SESSION_TTL_MS, nonce: crypto.randomBytes(8).toString('hex') })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function buildCookieHeader(req, value, maxAgeSec) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}${secureFlag}`;
}

async function isAuthenticated(req) {
  const sec = await readSecurityConfig();
  if (!sec.pinHash) return true;
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], sec.sessionSecret);
}

// Rate limiter for PIN attempts
const loginAttempts = new Map();
const MAX_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 5 * 60 * 1000;

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (now - entry.firstAttempt > LOCK_WINDOW_MS) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((LOCK_WINDOW_MS - (now - entry.firstAttempt)) / 1000);
    return { allowed: false, retryAfter };
  }
  return { allowed: true };
}

function recordFailedAttempt(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAttempt > LOCK_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, firstAttempt: now });
  } else {
    entry.count += 1;
  }
}

function clearRateLimit(ip) {
  loginAttempts.delete(ip);
}

function hasValidImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return true; // GIF
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true; // WebP
  if (buf[0] === 0x42 && buf[1] === 0x4d) return true; // BMP
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') return true; // AVIF
  }
  return false;
}

function getNetworkUrls() {
  if (process.env.VERCEL_URL) {
    return [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL}`];
  }
  const interfaces = os.networkInterfaces();
  const urls = [`http://localhost:${PORT}`];
  for (const iface of Object.values(interfaces)) {
    if (!iface) continue;
    for (const alias of iface) {
      if (alias.family === 'IPv4' && !alias.internal) {
        urls.push(`http://${alias.address}:${PORT}`);
      }
    }
  }
  return urls;
}

const sseClients = new Set();

function broadcastEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

function sanitizeTextStyle(raw = {}) {
  const validPositions = ['top', 'center', 'bottom'];
  const validSizes = ['small', 'medium', 'large'];
  const validBackdrops = ['glass', 'gradient', 'solid', 'none'];
  return {
    position: validPositions.includes(raw.position) ? raw.position : 'bottom',
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.color.trim())
      ? raw.color.trim()
      : '#ffffff',
    size: validSizes.includes(raw.size) ? raw.size : 'medium',
    backdrop: validBackdrops.includes(raw.backdrop) ? raw.backdrop : 'glass',
    bgGradient: typeof raw.bgGradient === 'string' && /^[a-zA-Z0-9#(),.\s%-]+$/.test(raw.bgGradient.trim())
      ? raw.bgGradient.trim()
      : 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)'
  };
}

function detectMediaType(filenameOrUrl, mimetype = '') {
  const clean = (filenameOrUrl || '').split('?')[0].toLowerCase();
  if (mimetype === 'image/gif' || clean.endsWith('.gif')) {
    return 'gif';
  }
  return 'image';
}

function isValidHttpUrl(input) {
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// Security & privacy headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' https: http: blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
  );
  next();
});

app.use(express.json({ limit: '5mb' }));

// Static UI shell assets (CSS & JS only; HTML templates live in views/ and are explicitly routed)
app.use('/css', express.static(path.join(PUBLIC_DIR, 'css')));
app.use('/js', express.static(path.join(PUBLIC_DIR, 'js')));

// TV Player Routes (zero Studio/Admin buttons on screen)
app.get('/', (_req, res) => {
  res.sendFile(path.join(VIEWS_DIR, 'tv.html'));
});

app.get('/tv', (_req, res) => {
  res.sendFile(path.join(VIEWS_DIR, 'tv.html'));
});

app.get('/tv/:tvId', (_req, res) => {
  res.sendFile(path.join(VIEWS_DIR, 'tv.html'));
});

// Dedicated Admin Panel Route (only reachable via /admin)
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(VIEWS_DIR, 'admin.html'));
});

const requireStudioAuth = asyncHandler(async (req, res, next) => {
  if (!(await isAuthenticated(req))) {
    return res.status(401).json({ error: 'Authentication required. Please unlock with your PIN.' });
  }
  next();
});

const requireTvOrStudioAuth = asyncHandler(async (req, res, next) => {
  const sec = await readSecurityConfig();
  if (sec.pinHash && sec.protectTv && !(await isAuthenticated(req))) {
    return res.status(401).json({ error: 'TV & Photos are PIN-protected. Please unlock.' });
  }
  next();
});

// ========================
// AUTH & SECURITY ROUTES
// ========================
app.get('/api/auth/status', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  res.json({
    pinEnabled: Boolean(sec.pinHash),
    authenticated: await isAuthenticated(req),
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked,
    syncMode: process.env.VERCEL ? 'poll' : 'sse'
  });
}));

app.post('/api/auth/setup', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  if (sec.pinHash && !(await isAuthenticated(req))) {
    return res.status(401).json({ error: 'Unlock with your current PIN before changing it.' });
  }

  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (pin.length < 4 || pin.length > 24) {
    return res.status(400).json({ error: 'PIN / Passcode must be 4 to 24 characters.' });
  }

  sec.pinHash = hashPin(pin);
  if (typeof req.body?.protectTv === 'boolean') {
    sec.protectTv = req.body.protectTv;
  }
  await writeSecurityConfig(sec);

  const token = createSessionToken(sec.sessionSecret);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({ ok: true, pinEnabled: true, authenticated: true, protectTv: sec.protectTv });
}));

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many failed attempts. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  if (!sec.pinHash) {
    return res.json({ ok: true, pinEnabled: false, authenticated: true });
  }

  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!verifyPin(pin, sec.pinHash)) {
    recordFailedAttempt(ip);
    return res.status(401).json({ error: 'Incorrect PIN.' });
  }

  clearRateLimit(ip);
  const token = createSessionToken(sec.sessionSecret);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({
    ok: true,
    pinEnabled: true,
    authenticated: true,
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked
  });
}));

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', buildCookieHeader(req, '', 0));
  res.json({ ok: true });
});

app.patch('/api/security', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  const body = req.body || {};

  if (typeof body.protectTv === 'boolean') {
    sec.protectTv = body.protectTv;
  }
  if (typeof body.privacyLocked === 'boolean') {
    sec.privacyLocked = body.privacyLocked;
  }
  if (body.disablePin === true) {
    const currentPin = typeof body.currentPin === 'string' ? body.currentPin.trim() : '';
    if (sec.pinHash && !verifyPin(currentPin, sec.pinHash)) {
      return res.status(401).json({ error: 'Enter current PIN to disable lock.' });
    }
    sec.pinHash = null;
  }
  await writeSecurityConfig(sec);

  // Per-TV privacy lock support
  if (typeof body.tvPrivacyLocked === 'boolean' && body.tvId) {
    const tvId = resolveTvId(body.tvId);
    const state = await readState();
    if (state.tvs[tvId]) {
      state.tvs[tvId].privacyLocked = body.tvPrivacyLocked;
      const saved = await writeState(state);
      broadcastEvent('state', { version: saved.version, tvs: saved.tvs });
    }
  }

  broadcastEvent('security', { protectTv: sec.protectTv, privacyLocked: sec.privacyLocked });
  res.json({
    pinEnabled: Boolean(sec.pinHash),
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked
  });
}));

// Protected uploaded media route
app.get('/uploads/:filename', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  await storageAdapter.streamMedia(req.params.filename, res);
}));

// ========================
// MULTI-TV MANAGEMENT APIs
// ========================
app.post('/api/tvs', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const state = await readState();
  const existingIds = getOrderedTvIds(state.tvs);

  let tvId = req.body?.id ? resolveTvId(req.body.id) : '';
  if (!tvId) {
    let n = existingIds.length + 1;
    while (state.tvs[`tv-${n}`]) n += 1;
    tvId = `tv-${n}`;
  }
  if (state.tvs[tvId]) {
    return res.status(400).json({ error: `TV "${tvId}" already exists.` });
  }

  state.tvs[tvId] = createDefaultTv(tvId, rawName || tvId.toUpperCase().replace('-', ' '));
  const saved = await writeState(state);
  broadcastEvent('state', { version: saved.version, tvs: saved.tvs });

  res.status(201).json({
    tv: saved.tvs[tvId],
    tvsSummary: buildTvsSummary(saved),
    version: saved.version
  });
}));

app.patch('/api/tvs/:tvId', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const tvId = resolveTvId(req.params.tvId);
  const state = await readState();
  if (!state.tvs[tvId]) {
    return res.status(404).json({ error: 'TV not found.' });
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    state.tvs[tvId].name = req.body.name.trim().slice(0, 48);
  }
  if (typeof req.body?.privacyLocked === 'boolean') {
    state.tvs[tvId].privacyLocked = req.body.privacyLocked;
  }

  const saved = await writeState(state);
  broadcastEvent('state', { version: saved.version, tvs: saved.tvs });
  res.json({
    tv: saved.tvs[tvId],
    tvsSummary: buildTvsSummary(saved),
    version: saved.version
  });
}));

// ========================
// LIVE SYNC & STATE APIs
// ========================
app.get('/api/events', requireTvOrStudioAuth, (req, res) => {
  if (process.env.VERCEL) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(204).end();
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive'
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  const client = { res };
  sseClients.add(client);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(client);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(client);
  });
});

app.get('/api/state', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const tvId = resolveTvId(req.query.tvId);
  const [state, sec, authed] = await Promise.all([
    readState(),
    readSecurityConfig(),
    isAuthenticated(req)
  ]);

  const tv = state.tvs[tvId] || createDefaultTv(tvId);
  res.json({
    version: state.version,
    updatedAt: state.updatedAt,
    tv,
    privacyLocked: Boolean(sec.privacyLocked || tv.privacyLocked),
    globalPrivacyLocked: sec.privacyLocked,
    protectTv: sec.protectTv,
    storageMode: storageAdapter.getStorageMode(),
    tvsSummary: authed ? buildTvsSummary(state) : undefined,
    networkUrls: authed ? getNetworkUrls() : []
  });
}));

app.get('/api/sync', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const tvId = resolveTvId(req.query.tvId);
  const [state, sec, authed] = await Promise.all([
    readState(),
    readSecurityConfig(),
    isAuthenticated(req)
  ]);

  const sinceVersion = Number(req.query.version || 0);
  const sinceSec = String(req.query.secAt || '');
  const stateChanged = state.version !== sinceVersion;
  const secChanged = sec.updatedAt !== sinceSec;
  const tv = state.tvs[tvId] || createDefaultTv(tvId);

  res.json({
    changed: stateChanged || secChanged,
    version: state.version,
    secAt: sec.updatedAt,
    privacyLocked: Boolean(sec.privacyLocked || tv.privacyLocked),
    globalPrivacyLocked: sec.privacyLocked,
    protectTv: sec.protectTv,
    tv: stateChanged ? tv : undefined,
    tvsSummary: authed && stateChanged ? buildTvsSummary(state) : undefined
  });
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: process.env.VERCEL ? 4 * 1024 * 1024 : 50 * 1024 * 1024,
    files: 30
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk = (file.mimetype || '').startsWith('image/') && file.mimetype !== 'image/svg+xml';
    if (ALLOWED_EXTENSIONS.has(ext) && (mimeOk || !file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, GIF, WebP, BMP, and AVIF image files are supported.'));
    }
  }
});

function parseTargetTvIds(rawTvIds, fallbackTvId, state) {
  let ids = [];
  if (Array.isArray(rawTvIds)) {
    ids = rawTvIds.map(resolveTvId);
  } else if (typeof rawTvIds === 'string' && rawTvIds.trim()) {
    try {
      const parsed = JSON.parse(rawTvIds);
      if (Array.isArray(parsed)) ids = parsed.map(resolveTvId);
    } catch {
      ids = rawTvIds.split(',').map(resolveTvId);
    }
  }
  if (ids.length === 0) {
    ids = [resolveTvId(fallbackTvId)];
  }
  return [...new Set(ids)].filter((id) => Boolean(state.tvs[id]));
}

app.post('/api/slides/upload', requireStudioAuth, upload.array('files', 30), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'Please select at least one image or GIF file.' });
  }

  for (const file of files) {
    if (!hasValidImageMagicBytes(file.buffer)) {
      return res.status(400).json({ error: `Invalid or unsafe image file detected: ${file.originalname}` });
    }
  }

  let parsedStyle = {};
  if (req.body.textStyle) {
    try {
      parsedStyle = typeof req.body.textStyle === 'string'
        ? JSON.parse(req.body.textStyle)
        : req.body.textStyle;
    } catch {
      parsedStyle = {};
    }
  }

  const text = typeof req.body.text === 'string' ? req.body.text.trim().slice(0, 1000) : '';
  const durationVal = req.body.duration ? Number(req.body.duration) : null;
  const duration = Number.isFinite(durationVal) && durationVal >= 2 && durationVal <= 120 ? durationVal : null;
  const showNow = req.body.showNow === 'true' || req.body.showNow === true;

  const state = await readState();
  const targetTvIds = parseTargetTvIds(req.body.tvIds, req.body.tvId, state);
  if (targetTvIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one valid TV.' });
  }

  const savedFiles = [];
  for (const file of files) {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.jpg';
    const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    await storageAdapter.saveMedia(uniqueName, file.buffer, file.mimetype);
    savedFiles.push({
      url: `/uploads/${uniqueName}`,
      type: detectMediaType(uniqueName, file.mimetype),
      originalName: path.basename(file.originalname || uniqueName)
    });
  }

  const activeTvId = resolveTvId(req.body.tvId || targetTvIds[0]);
  let createdForActive = [];

  for (const tid of targetTvIds) {
    const createdForTv = savedFiles.map((f) => ({
      id: crypto.randomUUID(),
      type: f.type,
      url: f.url,
      originalName: f.originalName,
      text,
      textStyle: sanitizeTextStyle(parsedStyle),
      duration,
      active: true,
      createdAt: new Date().toISOString()
    }));

    state.tvs[tid].slides.push(...createdForTv);
    if (showNow && createdForTv.length > 0) {
      state.tvs[tid].lastCommand = {
        id: crypto.randomUUID(),
        action: 'jump',
        slideId: createdForTv[0].id,
        at: new Date().toISOString()
      };
      broadcastEvent('control', { tvId: tid, action: 'jump', slideId: createdForTv[0].id });
    }
    if (tid === activeTvId) {
      createdForActive = createdForTv;
    }
  }

  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });

  res.status(201).json({
    slides: createdForActive,
    targetTvIds,
    version: savedState.version,
    tv: savedState.tvs[activeTvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.post('/api/slides/url', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { url, type, text, textStyle, duration, showNow, tvId, tvIds } = req.body || {};
  const cleanText = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  const cleanUrl = typeof url === 'string' ? url.trim() : '';

  const isTextSlide = type === 'text' || (!cleanUrl && cleanText.length > 0);

  if (!isTextSlide) {
    const validLocal = cleanUrl.startsWith('/uploads/') && !cleanUrl.includes('..');
    if (!cleanUrl || (!validLocal && !isValidHttpUrl(cleanUrl))) {
      return res.status(400).json({ error: 'Provide a valid http/https image or GIF URL.' });
    }
  }

  if (isTextSlide && !cleanText) {
    return res.status(400).json({ error: 'Please write some text for the text slide.' });
  }

  const durationVal = duration ? Number(duration) : null;
  const validDuration = Number.isFinite(durationVal) && durationVal >= 2 && durationVal <= 120 ? durationVal : null;

  const state = await readState();
  const targetTvIds = parseTargetTvIds(tvIds, tvId, state);
  if (targetTvIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one valid TV.' });
  }

  const activeTvId = resolveTvId(tvId || targetTvIds[0]);
  let createdSlide = null;

  for (const tid of targetTvIds) {
    const slide = {
      id: crypto.randomUUID(),
      type: isTextSlide ? 'text' : (type === 'gif' ? 'gif' : detectMediaType(cleanUrl)),
      url: isTextSlide ? null : cleanUrl,
      originalName: isTextSlide ? 'Text Slide' : cleanUrl.split('/').pop()?.split('?')[0] || 'Media URL',
      text: cleanText,
      textStyle: sanitizeTextStyle(textStyle || (isTextSlide ? { position: 'center', size: 'large' } : {})),
      duration: validDuration,
      active: true,
      createdAt: new Date().toISOString()
    };

    state.tvs[tid].slides.push(slide);
    if (showNow) {
      state.tvs[tid].lastCommand = {
        id: crypto.randomUUID(),
        action: 'jump',
        slideId: slide.id,
        at: new Date().toISOString()
      };
      broadcastEvent('control', { tvId: tid, action: 'jump', slideId: slide.id });
    }
    if (tid === activeTvId) {
      createdSlide = slide;
    }
  }

  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });

  res.status(201).json({
    slide: createdSlide,
    targetTvIds,
    version: savedState.version,
    tv: savedState.tvs[activeTvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.patch('/api/slides/:id', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { id } = req.params;
  const tvId = resolveTvId(req.body?.tvId || req.query.tvId);
  const state = await readState();
  const tv = state.tvs[tvId];
  if (!tv) {
    return res.status(404).json({ error: 'TV not found.' });
  }

  const idx = tv.slides.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Slide not found.' });
  }

  const current = tv.slides[idx];
  const updates = req.body || {};

  if (typeof updates.text === 'string') {
    current.text = updates.text.trim().slice(0, 1000);
  }
  if (updates.textStyle && typeof updates.textStyle === 'object') {
    current.textStyle = sanitizeTextStyle({ ...current.textStyle, ...updates.textStyle });
  }
  if (updates.duration !== undefined) {
    const d = updates.duration === null || updates.duration === '' ? null : Number(updates.duration);
    current.duration = Number.isFinite(d) && d >= 2 && d <= 120 ? d : null;
  }
  if (typeof updates.active === 'boolean') {
    current.active = updates.active;
  }

  tv.slides[idx] = current;
  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });

  res.json({
    slide: current,
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.post('/api/slides/reorder', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { orderedIds, tvId: rawTvId } = req.body || {};
  const tvId = resolveTvId(rawTvId);
  if (!Array.isArray(orderedIds)) {
    return res.status(400).json({ error: 'orderedIds must be an array.' });
  }

  const state = await readState();
  const tv = state.tvs[tvId];
  if (!tv) {
    return res.status(404).json({ error: 'TV not found.' });
  }

  const map = new Map(tv.slides.map((s) => [s.id, s]));
  const reordered = [];

  for (const id of orderedIds) {
    if (map.has(id)) {
      reordered.push(map.get(id));
      map.delete(id);
    }
  }
  for (const remaining of map.values()) {
    reordered.push(remaining);
  }

  tv.slides = reordered;
  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });

  res.json({
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.delete('/api/slides/:id', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { id } = req.params;
  const tvId = resolveTvId(req.query.tvId || req.body?.tvId);
  const state = await readState();
  const tv = state.tvs[tvId];
  if (!tv) {
    return res.status(404).json({ error: 'TV not found.' });
  }

  const idx = tv.slides.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Slide not found.' });
  }

  const [removed] = tv.slides.splice(idx, 1);
  const savedState = await writeState(state);

  if (removed.url && removed.url.startsWith('/uploads/')) {
    if (!isMediaReferencedAnywhere(savedState, removed.url)) {
      await storageAdapter.deleteMedia(path.basename(removed.url));
    }
  }

  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });
  res.json({
    removedId: id,
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.patch('/api/settings', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body || {};
  const tvId = resolveTvId(body.tvId);
  const state = await readState();
  const tv = state.tvs[tvId];
  if (!tv) {
    return res.status(404).json({ error: 'TV not found.' });
  }

  if (body.duration !== undefined) {
    const d = Number(body.duration);
    if (Number.isFinite(d) && d >= 2 && d <= 120) {
      tv.settings.duration = d;
    }
  }
  if (['fade', 'slide', 'zoom', 'none'].includes(body.transition)) {
    tv.settings.transition = body.transition;
  }
  if (['contain', 'cover'].includes(body.fit)) {
    tv.settings.fit = body.fit;
  }
  if (typeof body.showClock === 'boolean') {
    tv.settings.showClock = body.showClock;
  }
  if (typeof body.showProgress === 'boolean') {
    tv.settings.showProgress = body.showProgress;
  }
  if (typeof body.loop === 'boolean') {
    tv.settings.loop = body.loop;
  }

  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });
  res.json({
    settings: savedState.tvs[tvId].settings,
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState)
  });
}));

app.post('/api/tv/control', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { action, slideId, tvId: rawTvId } = req.body || {};
  const tvId = resolveTvId(rawTvId);
  const allowed = ['next', 'prev', 'pause', 'play', 'jump', 'reload'];
  if (!allowed.includes(action)) {
    return res.status(400).json({ error: 'Invalid TV control action.' });
  }

  const state = await readState();
  if (!state.tvs[tvId]) {
    return res.status(404).json({ error: 'TV not found.' });
  }

  state.tvs[tvId].lastCommand = {
    id: crypto.randomUUID(),
    action,
    slideId: slideId || null,
    at: new Date().toISOString()
  };
  await writeState(state);

  broadcastEvent('control', { tvId, action, slideId: slideId || null });
  res.json({ ok: true });
}));

app.get('/api/backup', requireStudioAuth, asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const state = await readState();
  const filename = `tv-fleet-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.json({
    exportedAt: new Date().toISOString(),
    version: 2,
    tvs: state.tvs
  });
}));

app.post('/api/restore', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body || {};
  const current = await readState();
  let added = 0;

  async function restoreSlidesIntoTv(tvObj, slidesArr) {
    const existingIds = new Set(tvObj.slides.map((s) => s.id));
    for (const s of slidesArr) {
      if (!s || typeof s !== 'object') continue;
      const id = typeof s.id === 'string' && s.id ? s.id : crypto.randomUUID();
      if (existingIds.has(id)) continue;

      let validUrl = null;
      if (s.type !== 'text' && typeof s.url === 'string') {
        if (s.url.startsWith('/uploads/')) {
          const exists = await storageAdapter.mediaExists(path.basename(s.url));
          if (!exists) continue;
          validUrl = `/uploads/${path.basename(s.url)}`;
        } else if (isValidHttpUrl(s.url)) {
          validUrl = s.url;
        } else {
          continue;
        }
      }

      tvObj.slides.push({
        id,
        type: ['image', 'gif', 'text'].includes(s.type) ? s.type : 'image',
        url: validUrl,
        originalName: typeof s.originalName === 'string' ? s.originalName : 'Restored Slide',
        text: typeof s.text === 'string' ? s.text.slice(0, 1000) : '',
        textStyle: sanitizeTextStyle(s.textStyle || {}),
        duration: Number.isFinite(Number(s.duration)) ? Number(s.duration) : null,
        active: s.active !== false,
        createdAt: s.createdAt || new Date().toISOString()
      });
      existingIds.add(id);
      added += 1;
    }
  }

  if (body.tvs && typeof body.tvs === 'object') {
    for (const [rawId, rawTv] of Object.entries(body.tvs)) {
      const tid = resolveTvId(rawId);
      if (!current.tvs[tid]) {
        current.tvs[tid] = createDefaultTv(tid, rawTv?.name);
      }
      if (Array.isArray(rawTv?.slides)) {
        await restoreSlidesIntoTv(current.tvs[tid], rawTv.slides);
      }
    }
  } else if (Array.isArray(body.slides)) {
    const tid = resolveTvId(req.query.tvId || 'tv-1');
    await restoreSlidesIntoTv(current.tvs[tid], body.slides);
  } else {
    return res.status(400).json({ error: 'Invalid backup file format.' });
  }

  const savedState = await writeState(current);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });
  res.json({ ok: true, added, version: savedState.version, tvsSummary: buildTvsSummary(savedState) });
}));

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File is too large (max 4 MB per upload on cloud / 50 MB locally).' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    return res.status(400).json({ error: err.message || 'Request failed.' });
  }
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module && !process.env.VERCEL) {
  Promise.all([readSecurityConfig(), readState()])
    .then(() => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log('\nMulti-TV Slideshow Server running (10 TVs + /admin)!');
        for (const url of getNetworkUrls()) {
          console.log(`  Admin Panel:     ${url}/admin`);
          console.log(`  TV 1 .. TV 10:   ${url}/tv/1  ...  ${url}/tv/10`);
        }
        console.log('');
      });
    })
    .catch((err) => {
      console.error('Failed to initialize server:', err);
      process.exit(1);
    });
}

module.exports = app;
