const express = require('express');
const multer = require('multer');
const nodemailer = require('nodemailer');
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
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days (stays logged in until Logout)
const DEFAULT_TV_COUNT = 10;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'kuldip2210h@gmail.com').trim().toLowerCase();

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
    slides: []
  };
}

function normalizeTv(tvId, rawTv = {}) {
  const defaultName = /^tv-(\d+)$/.test(tvId) ? `TV ${tvId.slice(3)}` : tvId.toUpperCase();
  const slides = Array.isArray(rawTv.slides)
    ? rawTv.slides.filter((s) => s && typeof s.id === 'string' && !s.id.endsWith('-welcome'))
    : [];
  return {
    id: tvId,
    name: typeof rawTv.name === 'string' && rawTv.name.trim() ? rawTv.name.trim().slice(0, 48) : defaultName,
    settings: { ...DEFAULT_TV_SETTINGS, ...(rawTv.settings || {}) },
    privacyLocked: rawTv.privacyLocked === true,
    lastCommand: rawTv.lastCommand || null,
    slides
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

  const library = Array.isArray(parsed?.library) ? [...parsed.library] : [];
  const libById = new Map(library.map((item) => [item.id, item]));
  const libBySig = new Map(library.map((item) => [`${item.type}|${item.url || ''}|${item.text || ''}`, item]));

  // Auto-sync any non-welcome slides from TVs into the central Media Library
  for (const tv of Object.values(tvs)) {
    for (const slide of tv.slides) {
      if (slide.id === `${tv.id}-welcome`) continue;
      if (slide.libraryId && libById.has(slide.libraryId)) continue;
      const sig = `${slide.type}|${slide.url || ''}|${slide.text || ''}`;
      if (libBySig.has(sig)) {
        slide.libraryId = libBySig.get(sig).id;
        continue;
      }
      const libItem = {
        id: slide.libraryId || crypto.randomUUID(),
        type: slide.type || 'image',
        url: slide.url || null,
        originalName: slide.originalName || 'Media',
        text: slide.text || '',
        blogBody: typeof slide.blogBody === 'string' ? slide.blogBody : '',
        blogStyle: sanitizeBlogStyle(slide.blogStyle || {}),
        textStyle: sanitizeTextStyle(slide.textStyle || {}),
        duration: slide.duration || null,
        createdAt: slide.createdAt || new Date().toISOString()
      };
      slide.libraryId = libItem.id;
      library.push(libItem);
      libById.set(libItem.id, libItem);
      libBySig.set(sig, libItem);
    }
  }

  return {
    version: Number(parsed?.version) || 1,
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : 'init',
    library,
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

function buildLibraryWithAssignments(state) {
  const orderedIds = getOrderedTvIds(state.tvs);
  return (state.library || []).map((item) => {
    const assignedTvs = orderedIds.filter((tid) =>
      state.tvs[tid].slides.some((s) => s.libraryId === item.id || (item.url && s.url === item.url))
    );
    return { ...item, assignedTvs };
  });
}

function isMediaReferencedAnywhere(state, url) {
  if (!url) return false;
  if ((state.library || []).some((l) => l.url === url)) return true;
  for (const tv of Object.values(state.tvs)) {
    if (tv.slides.some((s) => s.url === url)) return true;
  }
  return false;
}

const STATE_CACHE_TTL_MS = 15 * 1000;
const SEC_CACHE_TTL_MS = 60 * 1000;
let cachedStateEntry = { data: null, expiresAt: 0, mode: '' };
let cachedSecEntry = { data: null, expiresAt: 0, mode: '' };

let lastKnownGoodState = null;
let lastKnownGoodSec = null;

async function readState() {
  const mode = storageAdapter.getStorageMode();
  if (cachedStateEntry.data && cachedStateEntry.mode === mode && Date.now() < cachedStateEntry.expiresAt) {
    return cachedStateEntry.data;
  }

  let loaded = null;
  let primaryErrored = false;
  try {
    const primary = await storageAdapter.readJson('slides.json');
    if (primary) loaded = normalizeState(primary);
  } catch (err) {
    primaryErrored = true;
    console.error('Primary slides.json unreadable, checking backup:', err.message);
  }

  let backupErrored = false;
  if (!loaded) {
    try {
      const backup = await storageAdapter.readJson('slides.backup.json');
      if (backup) {
        const recovered = normalizeState(backup);
        await storageAdapter.writeJson('slides.json', recovered);
        console.warn('Recovered slides.json from backup successfully.');
        loaded = recovered;
      }
    } catch (err) {
      backupErrored = true;
      console.error('Backup slides.backup.json unreadable:', err.message);
    }
  }

  if (!loaded) {
    if ((primaryErrored || backupErrored) && lastKnownGoodState) {
      // Transient storage outage: serve last known good state without overwriting DB or poisoning cache
      return lastKnownGoodState;
    }
    loaded = normalizeState({});
    if (!primaryErrored && !backupErrored) {
      try {
        await storageAdapter.writeJson('slides.json', loaded);
      } catch (err) {
        console.error('Initial slides.json write skipped:', err.message);
      }
    } else {
      return loaded;
    }
  }

  lastKnownGoodState = loaded;
  cachedStateEntry = {
    data: loaded,
    expiresAt: Date.now() + STATE_CACHE_TTL_MS,
    mode: storageAdapter.getStorageMode()
  };
  return loaded;
}

async function writeState(state) {
  const normalized = normalizeState(state);
  normalized.version = (Number(normalized.version) || 0) + 1;
  normalized.updatedAt = new Date().toISOString();

  if (cachedStateEntry.data) {
    try {
      await storageAdapter.writeJson('slides.backup.json', cachedStateEntry.data);
    } catch {
      // Ignore backup write error
    }
  }

  await storageAdapter.writeJson('slides.json', normalized);
  lastKnownGoodState = normalized;
  cachedStateEntry = {
    data: normalized,
    expiresAt: Date.now() + STATE_CACHE_TTL_MS,
    mode: storageAdapter.getStorageMode()
  };
  return normalized;
}

function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(secret), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(String(secret), salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function getStableSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.ADMIN_INITIAL_PASSWORD) {
    return crypto
      .createHmac('sha256', 'tv-slideshow-session-v1')
      .update(`${ADMIN_EMAIL}|${process.env.ADMIN_INITIAL_PASSWORD}|${process.env.ADMIN_RECOVERY_KEY || ''}`)
      .digest('hex');
  }
  return null;
}

async function readSecurityConfig() {
  const mode = storageAdapter.getStorageMode();
  if (cachedSecEntry.data && cachedSecEntry.mode === mode && Date.now() < cachedSecEntry.expiresAt) {
    return cachedSecEntry.data;
  }

  const stableSecret = getStableSessionSecret();
  let readErrored = false;
  try {
    const existing = await storageAdapter.readJson('security.json');
    if (existing && typeof existing.sessionSecret === 'string' && existing.sessionSecret.length >= 32) {
      const migratedPassHash = existing.passwordHash || existing.pinHash || null;
      let passwordHash = typeof migratedPassHash === 'string' ? migratedPassHash : null;
      let recoveryKeyHash = typeof existing.recoveryKeyHash === 'string' ? existing.recoveryKeyHash : null;
      let changed = false;

      if (!passwordHash && process.env.ADMIN_INITIAL_PASSWORD) {
        passwordHash = hashSecret(process.env.ADMIN_INITIAL_PASSWORD.trim());
        changed = true;
      }
      if (!recoveryKeyHash && process.env.ADMIN_RECOVERY_KEY) {
        recoveryKeyHash = hashSecret(process.env.ADMIN_RECOVERY_KEY.trim());
        changed = true;
      }

      const cfg = {
        adminEmail: ADMIN_EMAIL,
        passwordHash,
        recoveryKeyHash,
        requireEmailOtp: existing.requireEmailOtp === true,
        otpState: existing.otpState || null,
        sessionSecret: stableSecret || existing.sessionSecret,
        tokenVersion: Number.isInteger(existing.tokenVersion) && existing.tokenVersion >= 1 ? existing.tokenVersion : 1,
        protectTv: existing.protectTv === true,
        privacyLocked: existing.privacyLocked === true,
        updatedAt: typeof existing.updatedAt === 'string' ? existing.updatedAt : 'init'
      };
      if (changed) {
        await writeSecurityConfig(cfg);
      }
      lastKnownGoodSec = cfg;
      cachedSecEntry = {
        data: cfg,
        expiresAt: Date.now() + SEC_CACHE_TTL_MS,
        mode: storageAdapter.getStorageMode()
      };
      return cfg;
    }
  } catch {
    readErrored = true;
    if (lastKnownGoodSec) return lastKnownGoodSec;
  }

  const fresh = {
    adminEmail: ADMIN_EMAIL,
    passwordHash: process.env.ADMIN_INITIAL_PASSWORD ? hashSecret(process.env.ADMIN_INITIAL_PASSWORD.trim()) : null,
    recoveryKeyHash: process.env.ADMIN_RECOVERY_KEY ? hashSecret(process.env.ADMIN_RECOVERY_KEY.trim()) : null,
    requireEmailOtp: false,
    otpState: null,
    sessionSecret: stableSecret || crypto.randomBytes(32).toString('hex'),
    tokenVersion: 1,
    protectTv: false,
    privacyLocked: false,
    updatedAt: new Date().toISOString()
  };
  if (!readErrored) {
    try {
      await storageAdapter.writeJson('security.json', fresh);
    } catch {
      // Allow auth via env fallback even if persistent storage write failed
    }
    lastKnownGoodSec = fresh;
    cachedSecEntry = {
      data: fresh,
      expiresAt: Date.now() + SEC_CACHE_TTL_MS,
      mode: storageAdapter.getStorageMode()
    };
  }
  return fresh;
}

async function writeSecurityConfig(cfg) {
  cfg.updatedAt = new Date().toISOString();
  await storageAdapter.writeJson('security.json', cfg);
  lastKnownGoodSec = cfg;
  cachedSecEntry = {
    data: cfg,
    expiresAt: Date.now() + SEC_CACHE_TTL_MS,
    mode: storageAdapter.getStorageMode()
  };
}

function isGmailSmtpConfigured() {
  return Boolean(process.env.GMAIL_APP_PASSWORD || (process.env.SMTP_USER && process.env.SMTP_PASS));
}

async function sendGmailOtp(toEmail, otpCode, purposeLabel) {
  const user = process.env.SMTP_USER || ADMIN_EMAIL;
  const pass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (!pass) {
    throw new Error('Gmail SMTP is not configured.');
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) === 465 : true,
    auth: { user, pass }
  });

  await transporter.sendMail({
    from: `"TV Admin Security" <${user}>`,
    to: toEmail,
    subject: `TV Admin Verification Code: ${otpCode}`,
    text: `Your TV Slideshow Admin ${purposeLabel} verification code is: ${otpCode}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`
  });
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

function createSessionToken(secret, email, tokenVersion = 1) {
  const payload = Buffer.from(
    JSON.stringify({
      email,
      tv: tokenVersion,
      exp: Date.now() + SESSION_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex')
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token, secret, expectedEmail, expectedTokenVersion = 1) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return (
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now() &&
      decoded.email === expectedEmail &&
      Number(decoded.tv || 1) === Number(expectedTokenVersion || 1)
    );
  } catch {
    return false;
  }
}

function buildCookieHeader(req, value, maxAgeSec) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secureFlag}`;
}

async function isAuthenticated(req) {
  const sec = await readSecurityConfig();
  if (!sec.passwordHash) return false; // Admin ALWAYS requires password setup or login
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], sec.sessionSecret, sec.adminEmail, sec.tokenVersion || 1);
}

// Bounded Rate Limiter (by both IP and account/key to block brute-force & memory DoS)
const loginAttempts = new Map();
const MAX_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_KEYS = 2000;

function pruneRateLimitMap() {
  const now = Date.now();
  for (const [k, entry] of loginAttempts.entries()) {
    if (now - entry.firstAttempt > LOCK_WINDOW_MS) {
      loginAttempts.delete(k);
    }
  }
  while (loginAttempts.size > MAX_RATE_KEYS) {
    const oldestKey = loginAttempts.keys().next().value;
    if (oldestKey === undefined) break;
    loginAttempts.delete(oldestKey);
  }
}

function checkRateLimit(...keys) {
  const now = Date.now();
  for (const key of keys) {
    if (!key) continue;
    const entry = loginAttempts.get(key);
    if (!entry) continue;
    if (now - entry.firstAttempt > LOCK_WINDOW_MS) {
      loginAttempts.delete(key);
      continue;
    }
    if (entry.count >= MAX_ATTEMPTS) {
      const retryAfter = Math.ceil((LOCK_WINDOW_MS - (now - entry.firstAttempt)) / 1000);
      return { allowed: false, retryAfter };
    }
  }
  return { allowed: true };
}

function recordFailedAttempt(...keys) {
  pruneRateLimitMap();
  const now = Date.now();
  for (const key of keys) {
    if (!key) continue;
    const entry = loginAttempts.get(key);
    if (!entry || now - entry.firstAttempt > LOCK_WINDOW_MS) {
      loginAttempts.set(key, { count: 1, firstAttempt: now });
    } else {
      entry.count += 1;
    }
  }
}

function clearRateLimit(...keys) {
  for (const key of keys) {
    if (key) loginAttempts.delete(key);
  }
}

function hasValidImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return true;
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  if (buf[0] === 0x42 && buf[1] === 0x4d) return true;
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') return true;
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

function sanitizeBlogStyle(raw = {}) {
  const validLayouts = ['split', 'stacked'];
  const validSpeeds = ['slow', 'medium', 'fast'];
  const validReadModes = ['char', 'word', 'paragraph'];
  return {
    layout: validLayouts.includes(raw.layout) ? raw.layout : 'split',
    scrollSpeed: validSpeeds.includes(raw.scrollSpeed) ? raw.scrollSpeed : 'slow',
    readMode: validReadModes.includes(raw.readMode) ? raw.readMode : 'char'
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
  if (typeof input !== 'string' || input.length > 2048) return false;
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Security & privacy headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' https: http: blob: data:; style-src 'self' 'unsafe-inline' https://accounts.google.com; script-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
  );
  next();
});

// CSRF protection: enforce same-origin on browser state-changing API requests
app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const host = req.get('host');
  if (!host) return next();

  const origin = req.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== host) {
        return res.status(403).json({ error: 'Forbidden: Cross-origin request blocked (CSRF protection).' });
      }
    } catch {
      return res.status(403).json({ error: 'Forbidden: Invalid Origin header.' });
    }
    return next();
  }

  const referer = req.get('referer');
  if (referer) {
    try {
      if (new URL(referer).host !== host) {
        return res.status(403).json({ error: 'Forbidden: Cross-origin referer blocked (CSRF protection).' });
      }
    } catch {
      return res.status(403).json({ error: 'Forbidden: Invalid Referer header.' });
    }
  }
  next();
});

app.use(express.json({ limit: '5mb' }));

// Static UI shell assets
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

// Dedicated Admin Panel Route
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(VIEWS_DIR, 'admin.html'));
});

const requireStudioAuth = asyncHandler(async (req, res, next) => {
  if (!(await isAuthenticated(req))) {
    return res.status(401).json({ error: 'Admin login required.' });
  }
  next();
});

const requireTvOrStudioAuth = asyncHandler(async (req, res, next) => {
  const sec = await readSecurityConfig();
  if (sec.protectTv && !(await isAuthenticated(req))) {
    return res.status(401).json({ error: 'TV & Photos require login.' });
  }
  next();
});

// ========================
// AUTH & GMAIL SECURITY ROUTES
// ========================
app.get('/api/auth/status', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  res.json({
    needsInitialSetup: !sec.passwordHash,
    authenticated: await isAuthenticated(req),
    adminEmail: sec.adminEmail,
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked,
    requireEmailOtp: sec.requireEmailOtp,
    gmailSmtpConfigured: isGmailSmtpConfigured(),
    googleClientId: process.env.GOOGLE_CLIENT_ID || null,
    syncMode: process.env.VERCEL ? 'poll' : 'sse'
  });
}));

app.post('/api/auth/setup', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(`ip:${ip}`);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many requests. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  if (sec.passwordHash && !(await isAuthenticated(req))) {
    recordFailedAttempt(`ip:${ip}`);
    return res.status(401).json({ error: 'Please sign in before changing your password.' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : sec.adminEmail;
  if (email !== sec.adminEmail) {
    recordFailedAttempt(`ip:${ip}`);
    return res.status(403).json({ error: `Only authorized Gmail (${sec.adminEmail}) is allowed.` });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (password.length < 6 || password.length > 64) {
    return res.status(400).json({ error: 'Password must be 6 to 64 characters.' });
  }

  sec.passwordHash = hashSecret(password);
  sec.tokenVersion = (sec.tokenVersion || 1) + 1;
  let generatedRecoveryKey = null;
  if (!sec.recoveryKeyHash || req.body?.rotateRecovery === true) {
    generatedRecoveryKey = `TV-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    sec.recoveryKeyHash = hashSecret(generatedRecoveryKey);
  }
  if (typeof req.body?.protectTv === 'boolean') {
    sec.protectTv = req.body.protectTv;
  }
  await writeSecurityConfig(sec);
  clearRateLimit(`ip:${ip}`);

  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({
    ok: true,
    authenticated: true,
    needsInitialSetup: false,
    recoveryKey: generatedRecoveryKey,
    protectTv: sec.protectTv
  });
}));

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rate = checkRateLimit(`ip:${ip}`, email ? `acct:${email}` : null);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many failed attempts. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  if (!sec.passwordHash) {
    return res.status(400).json({ error: 'Initial admin password is not set yet.' });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (email !== sec.adminEmail || !verifySecret(password, sec.passwordHash)) {
    recordFailedAttempt(`ip:${ip}`, `acct:${sec.adminEmail}`);
    return res.status(401).json({ error: 'Invalid Gmail or Password.' });
  }

  clearRateLimit(`ip:${ip}`, `acct:${sec.adminEmail}`);

  // If Gmail 2FA OTP is enabled and SMTP is configured, send 6-digit OTP to Gmail
  if (sec.requireEmailOtp && isGmailSmtpConfigured()) {
    const code = String(crypto.randomInt(100000, 999999));
    sec.otpState = {
      codeHash: hashSecret(code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      purpose: 'login',
      attempts: 0
    };
    await writeSecurityConfig(sec);
    await sendGmailOtp(sec.adminEmail, code, 'Login');
    return res.json({
      ok: true,
      otpRequired: true,
      message: `Verification code sent to ${sec.adminEmail}`
    });
  }

  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion || 1);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({
    ok: true,
    authenticated: true,
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked
  });
}));

app.post('/api/auth/verify-otp', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(`ip:${ip}`, `otp:${ADMIN_EMAIL}`);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many attempts. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  const stateOtp = sec.otpState;

  if (!stateOtp || stateOtp.purpose !== 'login' || Date.now() > stateOtp.expiresAt) {
    return res.status(400).json({ error: 'OTP expired or not requested. Please login again.' });
  }
  if (stateOtp.attempts >= 5) {
    return res.status(429).json({ error: 'Too many invalid OTP attempts. Please login again.' });
  }
  if (!verifySecret(otp, stateOtp.codeHash)) {
    stateOtp.attempts += 1;
    await writeSecurityConfig(sec);
    recordFailedAttempt(`ip:${ip}`, `otp:${ADMIN_EMAIL}`);
    return res.status(401).json({ error: 'Incorrect verification code.' });
  }

  sec.otpState = null;
  await writeSecurityConfig(sec);
  clearRateLimit(`ip:${ip}`, `otp:${ADMIN_EMAIL}`);

  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion || 1);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({ ok: true, authenticated: true });
}));

app.post('/api/auth/google', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(`ip:${ip}`);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many attempts. Try again in ${rate.retryAfter}s.` });
  }
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return res.status(400).json({ error: 'Google Sign-In is not configured (GOOGLE_CLIENT_ID missing).' });
  }

  const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
  if (!credential) {
    return res.status(400).json({ error: 'Google credential token missing.' });
  }

  const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!verifyRes.ok) {
    recordFailedAttempt(`ip:${ip}`);
    return res.status(401).json({ error: 'Invalid Google sign-in token.' });
  }
  const info = await verifyRes.json();
  const sec = await readSecurityConfig();

  if (info.aud !== clientId || info.email_verified !== 'true' || String(info.email || '').toLowerCase() !== sec.adminEmail) {
    recordFailedAttempt(`ip:${ip}`);
    return res.status(403).json({ error: `Access denied. Only ${sec.adminEmail} is authorized.` });
  }

  clearRateLimit(`ip:${ip}`);
  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion || 1);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({ ok: true, authenticated: true });
}));

app.post('/api/auth/forgot', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(`ip:${ip}`, `forgot:${ADMIN_EMAIL}`);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many requests. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (email !== sec.adminEmail) {
    recordFailedAttempt(`ip:${ip}`, `forgot:${ADMIN_EMAIL}`);
    return res.status(403).json({ error: `Only authorized Gmail (${sec.adminEmail}) can reset password.` });
  }

  if (!isGmailSmtpConfigured()) {
    return res.json({
      ok: true,
      smtpConfigured: false,
      hasRecoveryKey: Boolean(sec.recoveryKeyHash),
      message: 'Gmail SMTP is not configured on this server. Enter your Recovery Key below to reset password (or configure GMAIL_APP_PASSWORD in Vercel Env for Gmail inbox OTP).'
    });
  }

  const code = String(crypto.randomInt(100000, 999999));
  sec.otpState = {
    codeHash: hashSecret(code),
    expiresAt: Date.now() + 10 * 60 * 1000,
    purpose: 'reset',
    attempts: 0
  };
  await writeSecurityConfig(sec);
  await sendGmailOtp(sec.adminEmail, code, 'Password Reset');

  res.json({
    ok: true,
    smtpConfigured: true,
    message: `6-digit reset OTP sent to ${sec.adminEmail}. Check your Gmail inbox.`
  });
}));

app.post('/api/auth/reset-password', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip || 'unknown';
  const rate = checkRateLimit(`ip:${ip}`, `reset:${ADMIN_EMAIL}`);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Too many attempts. Try again in ${rate.retryAfter}s.` });
  }

  const sec = await readSecurityConfig();
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const codeOrKey = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

  if (email !== sec.adminEmail) {
    recordFailedAttempt(`ip:${ip}`, `reset:${ADMIN_EMAIL}`);
    return res.status(403).json({ error: 'Unauthorized Gmail address.' });
  }
  if (newPassword.length < 6 || newPassword.length > 64) {
    return res.status(400).json({ error: 'New password must be 6 to 64 characters.' });
  }

  const otpValid = Boolean(
    sec.otpState &&
    sec.otpState.purpose === 'reset' &&
    Date.now() <= sec.otpState.expiresAt &&
    sec.otpState.attempts < 5 &&
    verifySecret(codeOrKey, sec.otpState.codeHash)
  );
  const recoveryValid = Boolean(sec.recoveryKeyHash && verifySecret(codeOrKey, sec.recoveryKeyHash));

  if (!otpValid && !recoveryValid) {
    if (sec.otpState && sec.otpState.purpose === 'reset') {
      sec.otpState.attempts += 1;
      await writeSecurityConfig(sec);
    }
    recordFailedAttempt(`ip:${ip}`, `reset:${ADMIN_EMAIL}`);
    return res.status(401).json({ error: 'Invalid OTP or Recovery Key.' });
  }

  sec.passwordHash = hashSecret(newPassword);
  sec.tokenVersion = (sec.tokenVersion || 1) + 1;
  sec.otpState = null;
  await writeSecurityConfig(sec);
  clearRateLimit(`ip:${ip}`, `reset:${ADMIN_EMAIL}`, `acct:${sec.adminEmail}`);

  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion);
  res.setHeader('Set-Cookie', buildCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({ ok: true, authenticated: true, message: 'Password reset successful!' });
}));

app.post('/api/auth/rotate-recovery', requireStudioAuth, asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  const recoveryKey = `TV-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  sec.recoveryKeyHash = hashSecret(recoveryKey);
  sec.tokenVersion = (sec.tokenVersion || 1) + 1;
  await writeSecurityConfig(sec);
  const token = createSessionToken(sec.sessionSecret, sec.adminEmail, sec.tokenVersion);
  res.setHeader('Set-Cookie', buildCookieHeader(_req, token, Math.floor(SESSION_TTL_MS / 1000)));
  res.json({ ok: true, recoveryKey });
}));

app.post('/api/auth/logout-all', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sec = await readSecurityConfig();
  sec.tokenVersion = (sec.tokenVersion || 1) + 1;
  await writeSecurityConfig(sec);
  res.setHeader('Set-Cookie', buildCookieHeader(req, '', 0));
  res.json({ ok: true });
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
  if (typeof body.requireEmailOtp === 'boolean') {
    if (body.requireEmailOtp && !isGmailSmtpConfigured()) {
      return res.status(400).json({ error: 'Add GMAIL_APP_PASSWORD in Vercel Environment Variables first to enable Gmail OTP.' });
    }
    sec.requireEmailOtp = body.requireEmailOtp;
  }
  await writeSecurityConfig(sec);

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
    protectTv: sec.protectTv,
    privacyLocked: sec.privacyLocked,
    requireEmailOtp: sec.requireEmailOtp
  });
}));

// Protected uploaded media route
app.get('/uploads/:filename', requireTvOrStudioAuth, asyncHandler(async (req, res) => {
  const sec = await readSecurityConfig();
  await storageAdapter.streamMedia(req.params.filename, req, res, !sec.protectTv);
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
    library: buildLibraryWithAssignments(saved),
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
    library: buildLibraryWithAssignments(saved),
    version: saved.version
  });
}));

// ========================
// CENTRAL MEDIA LIBRARY & FAST ASSIGNMENT APIs
// ========================
app.post('/api/library/assign', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { libraryIds, tvIds, mode = 'add', showNow = false, activeTvId: rawActiveTvId } = req.body || {};
  if (!Array.isArray(libraryIds) || libraryIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one photo/GIF from Media Library.' });
  }
  if (!Array.isArray(tvIds) || tvIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one target TV.' });
  }

  const state = await readState();
  const libMap = new Map(state.library.map((l) => [l.id, l]));
  const selectedLibItems = libraryIds.map((id) => libMap.get(id)).filter(Boolean);
  if (selectedLibItems.length === 0) {
    return res.status(404).json({ error: 'Selected media items not found.' });
  }

  const validTvIds = [...new Set(tvIds.map(resolveTvId))].filter((id) => Boolean(state.tvs[id]));
  if (validTvIds.length === 0) {
    return res.status(400).json({ error: 'No valid target TVs found.' });
  }

  for (const tid of validTvIds) {
    const tv = state.tvs[tid];
    if (mode === 'replace') {
      tv.slides = selectedLibItems.map((item) => ({
        id: crypto.randomUUID(),
        libraryId: item.id,
        type: item.type,
        url: item.url,
        originalName: item.originalName,
        text: item.text || '',
        blogBody: item.blogBody || '',
        blogStyle: sanitizeBlogStyle(item.blogStyle || {}),
        textStyle: sanitizeTextStyle(item.textStyle || {}),
        duration: item.duration || null,
        active: true,
        createdAt: new Date().toISOString()
      }));
    } else if (mode === 'remove') {
      const removeSet = new Set(selectedLibItems.map((i) => i.id));
      tv.slides = tv.slides.filter((s) => !removeSet.has(s.libraryId));
    } else {
      // mode === 'add' (avoid duplicate libraryId on same TV)
      const existingLibIds = new Set(tv.slides.map((s) => s.libraryId));
      const newSlides = [];
      for (const item of selectedLibItems) {
        if (existingLibIds.has(item.id)) continue;
        newSlides.push({
          id: crypto.randomUUID(),
          libraryId: item.id,
          type: item.type,
          url: item.url,
          originalName: item.originalName,
          text: item.text || '',
          blogBody: item.blogBody || '',
          blogStyle: sanitizeBlogStyle(item.blogStyle || {}),
          textStyle: sanitizeTextStyle(item.textStyle || {}),
          duration: item.duration || null,
          active: true,
          createdAt: new Date().toISOString()
        });
      }
      tv.slides.push(...newSlides);
      if (showNow && newSlides.length > 0) {
        tv.lastCommand = { id: crypto.randomUUID(), action: 'jump', slideId: newSlides[0].id, at: new Date().toISOString() };
        broadcastEvent('control', { tvId: tid, action: 'jump', slideId: newSlides[0].id });
      }
    }
  }

  const saved = await writeState(state);
  const activeTvId = resolveTvId(rawActiveTvId || validTvIds[0]);
  broadcastEvent('state', { version: saved.version, tvs: saved.tvs });

  res.json({
    ok: true,
    version: saved.version,
    tv: saved.tvs[activeTvId],
    tvsSummary: buildTvsSummary(saved),
    library: buildLibraryWithAssignments(saved)
  });
}));

app.post('/api/library/toggle-tv', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { libraryId, tvId: rawTvId, assigned, activeTvId: rawActiveTvId } = req.body || {};
  const tvId = resolveTvId(rawTvId);

  const state = await readState();
  const item = state.library.find((l) => l.id === libraryId);
  const tv = state.tvs[tvId];
  if (!item || !tv) {
    return res.status(404).json({ error: 'Media item or TV not found.' });
  }

  if (assigned) {
    const already = tv.slides.some((s) => s.libraryId === item.id);
    if (!already) {
      tv.slides.push({
        id: crypto.randomUUID(),
        libraryId: item.id,
        type: item.type,
        url: item.url,
        originalName: item.originalName,
        text: item.text || '',
        blogBody: item.blogBody || '',
        blogStyle: sanitizeBlogStyle(item.blogStyle || {}),
        textStyle: sanitizeTextStyle(item.textStyle || {}),
        duration: item.duration || null,
        active: true,
        createdAt: new Date().toISOString()
      });
    }
  } else {
    tv.slides = tv.slides.filter((s) => s.libraryId !== item.id);
  }

  const saved = await writeState(state);
  const activeTvId = resolveTvId(rawActiveTvId || tvId);
  broadcastEvent('state', { version: saved.version, tvs: saved.tvs });

  res.json({
    ok: true,
    version: saved.version,
    tv: saved.tvs[activeTvId],
    tvsSummary: buildTvsSummary(saved),
    library: buildLibraryWithAssignments(saved)
  });
}));

app.delete('/api/library/:libraryId', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { libraryId } = req.params;
  const activeTvId = resolveTvId(req.query.tvId || 'tv-1');
  const state = await readState();
  const idx = state.library.findIndex((l) => l.id === libraryId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Media item not found.' });
  }

  const [removed] = state.library.splice(idx, 1);
  for (const tv of Object.values(state.tvs)) {
    tv.slides = tv.slides.filter((s) => s.libraryId !== libraryId);
  }

  const saved = await writeState(state);
  if (removed.url && removed.url.startsWith('/uploads/') && !isMediaReferencedAnywhere(saved, removed.url)) {
    await storageAdapter.deleteMedia(path.basename(removed.url));
  }

  broadcastEvent('state', { version: saved.version, tvs: saved.tvs });
  res.json({
    removedId: libraryId,
    version: saved.version,
    tv: saved.tvs[activeTvId],
    tvsSummary: buildTvsSummary(saved),
    library: buildLibraryWithAssignments(saved)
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
    library: authed ? buildLibraryWithAssignments(state) : undefined,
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
    tvsSummary: authed && stateChanged ? buildTvsSummary(state) : undefined,
    library: authed && stateChanged ? buildLibraryWithAssignments(state) : undefined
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

function parseTargetTvIds(rawTvIds, fallbackTvId, state, allowEmpty = false) {
  let ids = null;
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
  if (ids === null) {
    ids = allowEmpty ? [] : [resolveTvId(fallbackTvId)];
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

  let parsedBlogStyle = {};
  if (req.body.blogStyle) {
    try {
      parsedBlogStyle = typeof req.body.blogStyle === 'string'
        ? JSON.parse(req.body.blogStyle)
        : req.body.blogStyle;
    } catch {
      parsedBlogStyle = {};
    }
  }

  const isBlog = req.body.type === 'blog';
  const text = typeof req.body.text === 'string' ? req.body.text.trim().slice(0, 1000) : '';
  const blogBody = typeof req.body.blogBody === 'string' ? req.body.blogBody.trim().slice(0, 30000) : '';
  if (isBlog && !text && !blogBody) {
    return res.status(400).json({ error: 'Please write a Purpose or Blog text.' });
  }
  const durationVal = req.body.duration ? Number(req.body.duration) : null;
  const duration = Number.isFinite(durationVal) && durationVal >= 2 && durationVal <= 900 ? durationVal : null;
  const showNow = req.body.showNow === 'true' || req.body.showNow === true;

  const state = await readState();
  const targetTvIds = parseTargetTvIds(req.body.tvIds, req.body.tvId, state, true);

  const createdLibraryItems = [];
  for (const file of files) {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.jpg';
    const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    await storageAdapter.saveMedia(uniqueName, file.buffer, file.mimetype);

    const libItem = {
      id: crypto.randomUUID(),
      type: isBlog ? 'blog' : detectMediaType(uniqueName, file.mimetype),
      url: `/uploads/${uniqueName}`,
      originalName: path.basename(file.originalname || uniqueName),
      text,
      blogBody: isBlog ? blogBody : '',
      blogStyle: sanitizeBlogStyle(parsedBlogStyle),
      textStyle: sanitizeTextStyle(parsedStyle),
      duration,
      createdAt: new Date().toISOString()
    };
    state.library.push(libItem);
    createdLibraryItems.push(libItem);
  }

  const activeTvId = resolveTvId(req.body.tvId || targetTvIds[0] || 'tv-1');
  let createdForActive = [];

  for (const tid of targetTvIds) {
    const createdForTv = createdLibraryItems.map((item) => ({
      id: crypto.randomUUID(),
      libraryId: item.id,
      type: item.type,
      url: item.url,
      originalName: item.originalName,
      text: item.text,
      blogBody: item.blogBody || '',
      blogStyle: sanitizeBlogStyle(item.blogStyle || {}),
      textStyle: sanitizeTextStyle(item.textStyle),
      duration: item.duration,
      active: true,
      createdAt: item.createdAt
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
    libraryItems: createdLibraryItems,
    targetTvIds,
    version: savedState.version,
    tv: savedState.tvs[activeTvId],
    tvsSummary: buildTvsSummary(savedState),
    library: buildLibraryWithAssignments(savedState)
  });
}));

app.post('/api/slides/url', requireStudioAuth, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { url, type, text, blogBody: rawBlogBody, blogStyle, textStyle, duration, showNow, tvId, tvIds } = req.body || {};
  const cleanText = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  const cleanBlogBody = typeof rawBlogBody === 'string' ? rawBlogBody.trim().slice(0, 30000) : '';
  const cleanUrl = typeof url === 'string' ? url.trim() : '';

  const isBlog = type === 'blog';
  const isTextSlide = !isBlog && (type === 'text' || (!cleanUrl && cleanText.length > 0));

  if (cleanUrl) {
    const validLocal = cleanUrl.startsWith('/uploads/') && !cleanUrl.includes('..');
    if (!validLocal && !isValidHttpUrl(cleanUrl)) {
      return res.status(400).json({ error: 'Provide a valid http/https image or GIF URL.' });
    }
  } else if (!isTextSlide && !isBlog) {
    return res.status(400).json({ error: 'Provide a valid http/https image or GIF URL.' });
  }

  if (isTextSlide && !cleanText) {
    return res.status(400).json({ error: 'Please write some text for the text slide.' });
  }
  if (isBlog && !cleanText && !cleanBlogBody) {
    return res.status(400).json({ error: 'Please enter a Purpose / Title or Blog content.' });
  }

  const durationVal = duration ? Number(duration) : null;
  const validDuration = Number.isFinite(durationVal) && durationVal >= 2 && durationVal <= 900 ? durationVal : null;

  const state = await readState();
  const targetTvIds = parseTargetTvIds(tvIds, tvId, state, true);

  const slideType = isBlog ? 'blog' : (isTextSlide ? 'text' : (type === 'gif' ? 'gif' : detectMediaType(cleanUrl)));
  const libItem = {
    id: crypto.randomUUID(),
    type: slideType,
    url: isTextSlide ? null : (cleanUrl || null),
    originalName: isBlog ? (cleanText || 'Blog Post') : (isTextSlide ? 'Text Slide' : cleanUrl.split('/').pop()?.split('?')[0] || 'Media URL'),
    text: cleanText,
    blogBody: isBlog ? cleanBlogBody : '',
    blogStyle: sanitizeBlogStyle(blogStyle || {}),
    textStyle: sanitizeTextStyle(textStyle || (isTextSlide ? { position: 'center', size: 'large' } : {})),
    duration: validDuration,
    createdAt: new Date().toISOString()
  };
  state.library.push(libItem);

  const activeTvId = resolveTvId(tvId || targetTvIds[0] || 'tv-1');
  let createdSlide = null;

  for (const tid of targetTvIds) {
    const slide = {
      id: crypto.randomUUID(),
      libraryId: libItem.id,
      type: libItem.type,
      url: libItem.url,
      originalName: libItem.originalName,
      text: libItem.text,
      blogBody: libItem.blogBody,
      blogStyle: sanitizeBlogStyle(libItem.blogStyle),
      textStyle: sanitizeTextStyle(libItem.textStyle),
      duration: libItem.duration,
      active: true,
      createdAt: libItem.createdAt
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
    libraryItem: libItem,
    targetTvIds,
    version: savedState.version,
    tv: savedState.tvs[activeTvId],
    tvsSummary: buildTvsSummary(savedState),
    library: buildLibraryWithAssignments(savedState)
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
  if (typeof updates.blogBody === 'string') {
    current.blogBody = updates.blogBody.trim().slice(0, 30000);
  }
  if (updates.blogStyle && typeof updates.blogStyle === 'object') {
    current.blogStyle = sanitizeBlogStyle({ ...(current.blogStyle || {}), ...updates.blogStyle });
  }
  if (updates.textStyle && typeof updates.textStyle === 'object') {
    current.textStyle = sanitizeTextStyle({ ...current.textStyle, ...updates.textStyle });
  }
  if (updates.duration !== undefined) {
    const d = updates.duration === null || updates.duration === '' ? null : Number(updates.duration);
    current.duration = Number.isFinite(d) && d >= 2 && d <= 900 ? d : null;
  }
  if (typeof updates.active === 'boolean') {
    current.active = updates.active;
  }

  tv.slides[idx] = current;
  if (current.libraryId) {
    const libItem = state.library.find((l) => l.id === current.libraryId);
    if (libItem) {
      libItem.text = current.text;
      libItem.blogBody = current.blogBody || '';
      libItem.blogStyle = sanitizeBlogStyle(current.blogStyle || {});
      libItem.textStyle = sanitizeTextStyle(current.textStyle || {});
      libItem.duration = current.duration;
    }
  }
  const savedState = await writeState(state);
  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });

  res.json({
    slide: current,
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState),
    library: buildLibraryWithAssignments(savedState)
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

  if (removed.url && removed.url.startsWith('/uploads/') && !isMediaReferencedAnywhere(savedState, removed.url)) {
    await storageAdapter.deleteMedia(path.basename(removed.url));
  }

  broadcastEvent('state', { version: savedState.version, tvs: savedState.tvs });
  res.json({
    removedId: id,
    version: savedState.version,
    tv: savedState.tvs[tvId],
    tvsSummary: buildTvsSummary(savedState),
    library: buildLibraryWithAssignments(savedState)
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
    version: 3,
    library: state.library,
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
      if (s.type !== 'text' && typeof s.url === 'string' && s.url.trim()) {
        if (s.url.startsWith('/uploads/')) {
          const base = path.basename(s.url);
          const exists = await storageAdapter.mediaExists(base);
          if (!exists) continue;
          validUrl = `/uploads/${base}`;
        } else if (isValidHttpUrl(s.url)) {
          validUrl = s.url;
        } else {
          continue;
        }
      }

      tvObj.slides.push({
        id,
        libraryId: s.libraryId || null,
        type: ['image', 'gif', 'text', 'blog'].includes(s.type) ? s.type : 'image',
        url: validUrl,
        originalName: typeof s.originalName === 'string' ? s.originalName : 'Restored Slide',
        text: typeof s.text === 'string' ? s.text.slice(0, 1000) : '',
        blogBody: typeof s.blogBody === 'string' ? s.blogBody.slice(0, 30000) : '',
        blogStyle: sanitizeBlogStyle(s.blogStyle || {}),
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
  res.json({
    ok: true,
    added,
    version: savedState.version,
    tvsSummary: buildTvsSummary(savedState),
    library: buildLibraryWithAssignments(savedState)
  });
}));

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File is too large (max 4 MB per upload on cloud / 50 MB locally).' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    console.error('Server request error:', err);
    return res.status(400).json({ error: err.message || String(err) || 'Request failed.' });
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
