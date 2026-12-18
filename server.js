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

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']);
const SESSION_COOKIE_NAME = 'tv_studio_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const DEFAULT_STATE = {
  version: 1,
  updatedAt: new Date().toISOString(),
  lastCommand: null,
  settings: {
    duration: 6,
    transition: 'fade',
    fit: 'contain',
    showClock: true,
    showProgress: true,
    loop: true
  },
  slides: [
    {
      id: 'welcome-slide',
      type: 'text',
      url: null,
      text: 'Welcome to TV Slideshow!\nUpload JPG photos, send GIFs, or write your own message from the Studio.',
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

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function normalizeState(parsed) {
  return {
    version: Number(parsed?.version) || 1,
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    lastCommand: parsed?.lastCommand || null,
    settings: { ...DEFAULT_STATE.settings, ...(parsed?.settings || {}) },
    slides: Array.isArray(parsed?.slides) ? parsed.slides : []
  };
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

  const initial = JSON.parse(JSON.stringify(DEFAULT_STATE));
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

// Static UI shell assets
app.use('/css', express.static(path.join(PUBLIC_DIR, 'css')));
app.use('/js', express.static(path.join(PUBLIC_DIR, 'js')));

app.get('/', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/tv', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'tv.html'));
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
    privacyLocked: sec.privacyLocked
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
  broadcastEvent('security', { protectTv: sec.protectTv, privacyLocked: sec.privacyLocked });
  res.json({
    pinEnabled: Boolean(sec.pinHash),
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked
  });
}));

// Protected uploaded media route (streams from local disk or private Vercel Blob)
app.get('/uploads/:filename', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  await storageAdapter.streamMedia(req.params.filename, res);
}));

// ========================
// LIVE SYNC & STATE APIs
// ========================
app.get('/api/events', requireTvOrStudioAuth, (req, res) => {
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
  const [state, sec, authed] = await Promise.all([
    readState(),
    readSecurityConfig(),
    isAuthenticated(req)
  ]);
  res.json({
    ...state,
    privacyLocked: sec.privacyLocked,
    protectTv: sec.protectTv,
    storageMode: storageAdapter.isBlobEnabled() ? 'vercel-blob' : 'local-disk',
    networkUrls: authed ? getNetworkUrls() : []
  });
}));

// Lightweight cross-instance sync endpoint (used for serverless live sync)
app.get('/api/sync', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const [state, sec] = await Promise.all([readState(), readSecurityConfig()]);
  const sinceVersion = Number(req.query.version || 0);
  const sinceSec = String(req.query.secAt || '');
  const stateChanged = state.version !== sinceVersion;
  const secChanged = sec.updatedAt !== sinceSec;

  res.json({
    changed: stateChanged || secChanged,
    version: state.version,
    secAt: sec.updatedAt,
    privacyLocked: sec.privacyLocked,
    protectTv: sec.protectTv,
    state: stateChanged ? state : undefined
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

  const createdSlides = [];
  for (const file of files) {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.jpg';
    const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    await storageAdapter.saveMedia(uniqueName, file.buffer, file.mimetype);

    createdSlides.push({
      id: crypto.randomUUID(),
      type: detectMediaType(uniqueName, file.mimetype),
      url: `/uploads/${uniqueName}`,
      originalName: path.basename(file.originalname || uniqueName),
      text,
      textStyle: sanitizeTextStyle(parsedStyle),
      duration,
      active: true,
      createdAt: new Date().toISOString()
    });
  }

  const state = await readState();
  state.slides.push(...createdSlides);
  if (showNow && createdSlides.length > 0) {
    state.lastCommand = {
      id: crypto.randomUUID(),
      action: 'jump',
      slideId: createdSlides[0].id,
      at: new Date().toISOString()
    };
  }
  const savedState = await writeState(state);

  broadcastEvent('state', savedState);
  if (showNow && createdSlides.length > 0) {
    broadcastEvent('control', { action: 'jump', slideId: createdSlides[0].id });
  }

  res.status(201).json({ slides: createdSlides, state: savedState });
}));

app.post('/api/slides/url', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { url, type, text, textStyle, duration, showNow } = req.body || {};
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

  const state = await readState();
  state.slides.push(slide);
  if (showNow) {
    state.lastCommand = {
      id: crypto.randomUUID(),
      action: 'jump',
      slideId: slide.id,
      at: new Date().toISOString()
    };
  }
  const savedState = await writeState(state);

  broadcastEvent('state', savedState);
  if (showNow) {
    broadcastEvent('control', { action: 'jump', slideId: slide.id });
  }

  res.status(201).json({ slide, state: savedState });
}));

app.patch('/api/slides/:id', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { id } = req.params;
  const state = await readState();
  const idx = state.slides.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Slide not found.' });
  }

  const current = state.slides[idx];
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

  state.slides[idx] = current;
  const savedState = await writeState(state);
  broadcastEvent('state', savedState);

  res.json({ slide: current, state: savedState });
}));

app.post('/api/slides/reorder', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds)) {
    return res.status(400).json({ error: 'orderedIds must be an array.' });
  }

  const state = await readState();
  const map = new Map(state.slides.map((s) => [s.id, s]));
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

  state.slides = reordered;
  const savedState = await writeState(state);
  broadcastEvent('state', savedState);

  res.json({ state: savedState });
}));

app.delete('/api/slides/:id', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { id } = req.params;
  const state = await readState();
  const idx = state.slides.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Slide not found.' });
  }

  const [removed] = state.slides.splice(idx, 1);
  const savedState = await writeState(state);

  if (removed.url && removed.url.startsWith('/uploads/')) {
    const stillReferenced = savedState.slides.some((s) => s.url === removed.url);
    if (!stillReferenced) {
      await storageAdapter.deleteMedia(path.basename(removed.url));
    }
  }

  broadcastEvent('state', savedState);
  res.json({ removedId: id, state: savedState });
}));

app.patch('/api/settings', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const state = await readState();
  const body = req.body || {};

  if (body.duration !== undefined) {
    const d = Number(body.duration);
    if (Number.isFinite(d) && d >= 2 && d <= 120) {
      state.settings.duration = d;
    }
  }
  if (['fade', 'slide', 'zoom', 'none'].includes(body.transition)) {
    state.settings.transition = body.transition;
  }
  if (['contain', 'cover'].includes(body.fit)) {
    state.settings.fit = body.fit;
  }
  if (typeof body.showClock === 'boolean') {
    state.settings.showClock = body.showClock;
  }
  if (typeof body.showProgress === 'boolean') {
    state.settings.showProgress = body.showProgress;
  }
  if (typeof body.loop === 'boolean') {
    state.settings.loop = body.loop;
  }

  const savedState = await writeState(state);
  broadcastEvent('state', savedState);
  res.json({ settings: savedState.settings, state: savedState });
}));

app.post('/api/tv/control', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { action, slideId } = req.body || {};
  const allowed = ['next', 'prev', 'pause', 'play', 'jump', 'reload'];
  if (!allowed.includes(action)) {
    return res.status(400).json({ error: 'Invalid TV control action.' });
  }

  const state = await readState();
  state.lastCommand = {
    id: crypto.randomUUID(),
    action,
    slideId: slideId || null,
    at: new Date().toISOString()
  };
  await writeState(state);

  broadcastEvent('control', { action, slideId: slideId || null });
  res.json({ ok: true });
}));

app.get('/api/backup', requireStudioAuth, asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const state = await readState();
  const filename = `tv-slideshow-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.json({
    exportedAt: new Date().toISOString(),
    version: 1,
    settings: state.settings,
    slides: state.slides
  });
}));

app.post('/api/restore', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body || {};
  if (!Array.isArray(body.slides)) {
    return res.status(400).json({ error: 'Invalid backup file format (slides array missing).' });
  }

  const current = await readState();
  const existingIds = new Set(current.slides.map((s) => s.id));
  let added = 0;

  for (const s of body.slides) {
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

    current.slides.push({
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

  const savedState = await writeState(current);
  broadcastEvent('state', savedState);
  res.json({ ok: true, added, state: savedState });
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
        console.log('\nTV Slideshow Server running (Secure & Durable Mode)!');
        for (const url of getNetworkUrls()) {
          console.log(`  Studio / Upload: ${url}`);
          console.log(`  TV Slideshow:    ${url}/tv`);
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
