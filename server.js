/**
 * MinimalKicks — Node.js Backend Server
 * Fully dynamic, runs on any server that supports Node.js
 * No PHP, no MySQL — data stored in JSON files
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.NOW_REGION);
const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const SEED_DATA_DIR = path.join(ROOT_DIR, 'data');
const SEED_UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const DATA_DIR = IS_VERCEL ? path.join(os.tmpdir(), 'minimalkicks-data') : SEED_DATA_DIR;
const UPLOADS_DIR = IS_VERCEL ? path.join(os.tmpdir(), 'minimalkicks-uploads') : SEED_UPLOADS_DIR;
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BRANDS_FILE = path.join(DATA_DIR, 'brands.json');
const ANALYTICS_FILE = path.join(DATA_DIR, 'analytics.json');

// Secret portal route (customizable via ADMIN_PORTAL_PATH env var; never linked in HTML/JS)
const ADMIN_PORTAL_PATH = (process.env.ADMIN_PORTAL_PATH || '/mk-vault').trim();

const DEFAULT_BRANDS = ['Nike', 'Adidas', 'New Balance', 'Puma', 'On Cloud', 'Birkenstock', 'Crocs', 'Onitsuka Tiger', 'Girls'];

// Ensure writable directories exist (using /tmp on read-only Vercel serverless filesystem)
try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (_) {}

// On Vercel, seed writable /tmp copies from read-only bundled data/ directory
if (IS_VERCEL) {
  ['products.json', 'settings.json', 'brands.json'].forEach((fname) => {
    const src = path.join(SEED_DATA_DIR, fname);
    const dest = path.join(DATA_DIR, fname);
    if (!fs.existsSync(dest) && fs.existsSync(src)) {
      try { fs.copyFileSync(src, dest); } catch (_) {}
    }
  });
}

// Password Hashing Helpers (Salted PBKDF2 with SHA-512)
function hashPin(pin, salt) {
  if (!salt) salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(String(pin), salt, 100000, 64, 'sha512').toString('hex');
  return { hash, salt };
}

function verifyPin(enteredPin, storedHash, storedSalt) {
  if (!storedHash || !storedSalt || !enteredPin) return false;
  try {
    const testHash = crypto.pbkdf2Sync(String(enteredPin), storedSalt, 100000, 64, 'sha512').toString('hex');
    const testBuf = Buffer.from(testHash);
    const storedBuf = Buffer.from(storedHash);
    if (testBuf.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(testBuf, storedBuf);
  } catch (_) {
    return false;
  }
}

function ensureSecureSettings() {
  try {
    const settings = readJson(SETTINGS_FILE, {});
    let modified = false;

    // Migrate plain-text adminPin to salted SHA-512 hash
    if (settings.adminPin) {
      const { hash, salt } = hashPin(settings.adminPin);
      settings.adminPinHash = hash;
      settings.adminPinSalt = salt;
      delete settings.adminPin;
      modified = true;
    } else if (!settings.adminPinHash || !settings.adminPinSalt) {
      const { hash, salt } = hashPin('MinimalKicks@Admin');
      settings.adminPinHash = hash;
      settings.adminPinSalt = salt;
      modified = true;
    }

    if (typeof settings.tokenEpoch !== 'number') {
      settings.tokenEpoch = 1;
      modified = true;
    }

    if (modified) {
      writeJson(SETTINGS_FILE, settings);
      console.log('[Security] Settings hardened and migrated.');
    }
  } catch (err) {
    console.error('[Security Migration Error]', err.message);
  }
}

// Initialize data files if not present
if (!fs.existsSync(PRODUCTS_FILE)) {
  fs.writeFileSync(PRODUCTS_FILE, JSON.stringify([], null, 2), 'utf8');
}

if (!fs.existsSync(SETTINGS_FILE)) {
  const { hash, salt } = hashPin('MinimalKicks@Admin');
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify({
    whatsappNumber: '917779012100',
    instagramUrl: 'https://instagram.com/minimal_kicks',
    adminPinHash: hash,
    adminPinSalt: salt,
    tokenEpoch: 1
  }, null, 2), 'utf8');
} else {
  ensureSecureSettings();
}

if (!fs.existsSync(BRANDS_FILE)) {
  fs.writeFileSync(BRANDS_FILE, JSON.stringify(DEFAULT_BRANDS, null, 2), 'utf8');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon'
};

function readJson(filePath, defaultValue) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return defaultValue;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

const sseClients = new Set();

function broadcastEvent(type, data) {
  const payload = `data: ${JSON.stringify({ type, data, timestamp: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch (_) {
      sseClients.delete(client);
    }
  }
}

// ==========================================
// SECURITY: SESSION TOKENS, EPOCH & AUTH
// ==========================================
const SECRET_FILE = path.join(SEED_DATA_DIR, '.server_secret');
let SERVER_SECRET = (process.env.ADMIN_JWT_SECRET || '').trim();
if (!SERVER_SECRET && !IS_VERCEL) {
  if (fs.existsSync(SECRET_FILE)) {
    try { SERVER_SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch (_) {}
  }
  if (!SERVER_SECRET) {
    SERVER_SECRET = crypto.randomBytes(32).toString('hex');
    try { fs.writeFileSync(SECRET_FILE, SERVER_SECRET, 'utf8'); } catch (_) {}
  }
}
if (!SERVER_SECRET) {
  // Deterministic fallback when env var is missing on serverless (set ADMIN_JWT_SECRET for production!)
  SERVER_SECRET = crypto.randomBytes(32).toString('hex');
}

function getCurrentTokenEpoch() {
  const settings = readJson(SETTINGS_FILE, {});
  return typeof settings.tokenEpoch === 'number' ? settings.tokenEpoch : 1;
}

function bumpTokenEpoch() {
  const settings = readJson(SETTINGS_FILE, {});
  settings.tokenEpoch = (typeof settings.tokenEpoch === 'number' ? settings.tokenEpoch : 1) + 1;
  writeJson(SETTINGS_FILE, settings);
  return settings.tokenEpoch;
}

function signAdminToken(durationMs = 12 * 60 * 60 * 1000) {
  const epoch = getCurrentTokenEpoch();
  const payload = {
    role: 'admin',
    epoch,
    exp: Date.now() + durationMs,
    nonce: crypto.randomBytes(8).toString('hex')
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', SERVER_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${signature}`;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || token.length > 512) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, signature] = parts;

  try {
    const expectedSig = crypto.createHmac('sha256', SERVER_SECRET).update(payloadB64).digest('base64url');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return false;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.role !== 'admin') return false;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return false;
    if (payload.epoch !== getCurrentTokenEpoch()) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function extractBearerToken(req) {
  const authHeader = req.headers['authorization'] || req.headers['x-admin-token'] || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return authHeader.trim();
}

function requireAdminAuth(req, res) {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.writeHead(401, { 'Content-Type': 'application/json', 'Connection': 'close' });
    res.end(JSON.stringify({ error: 'Unauthorized: Valid Admin session token required.' }));
    return false;
  }
  return true;
}

// ==========================================
// SECURITY: SPOOF-RESISTANT IP & RATE LIMITER
// ==========================================
function getClientIp(req) {
  if (IS_VERCEL) {
    // On Vercel Edge, only trust platform-overwritten IP headers (never trust spoofable cf-connecting-ip)
    const vercelReal = req.headers['x-real-ip'];
    if (vercelReal && typeof vercelReal === 'string') return vercelReal.trim();

    const vercelFwd = req.headers['x-vercel-forwarded-for'];
    if (vercelFwd && typeof vercelFwd === 'string') {
      const parts = vercelFwd.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }

    const xff = req.headers['x-forwarded-for'];
    if (xff && typeof xff === 'string') {
      const parts = xff.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
    return req.socket?.remoteAddress || 'unknown';
  }

  const cfIp = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
  if (cfIp && typeof cfIp === 'string') return cfIp.trim();

  const xff = req.headers['x-forwarded-for'];
  if (xff && typeof xff === 'string') {
    const parts = xff.split(',').map(s => s.trim()).filter(Boolean);
    // Use rightmost proxy-appended IP (harder for client to spoof than leftmost)
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}

const loginAttempts = new Map();
let globalLoginFailures = { count: 0, windowStart: Date.now(), lockedUntil: 0 };

function pruneMapIfNeeded(map, maxEntries = 2000) {
  if (map.size <= maxEntries) return;
  const now = Date.now();
  for (const [key, val] of map.entries()) {
    if ((val.lockedUntil && now > val.lockedUntil) || (val.resetAt && now > val.resetAt)) {
      map.delete(key);
    }
    if (map.size <= maxEntries) break;
  }
  if (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
}

function checkRateLimit(ip) {
  const now = Date.now();

  if (globalLoginFailures.lockedUntil && now < globalLoginFailures.lockedUntil) {
    const waitMins = Math.ceil((globalLoginFailures.lockedUntil - now) / 60000);
    return { allowed: false, error: `Security Lockout: Login temporarily paused due to high failure rate. Try again in ${waitMins} minute(s).` };
  }
  if (globalLoginFailures.lockedUntil && now >= globalLoginFailures.lockedUntil) {
    globalLoginFailures = { count: 0, windowStart: now, lockedUntil: 0 };
  }

  const record = loginAttempts.get(ip);
  if (!record) return { allowed: true };

  if (record.lockedUntil && now < record.lockedUntil) {
    const waitMins = Math.ceil((record.lockedUntil - now) / 60000);
    return { allowed: false, error: `Security Lockout: Too many failed attempts. Try again in ${waitMins} minute(s).` };
  }

  if (record.lockedUntil && now >= record.lockedUntil) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }

  return { allowed: true };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  pruneMapIfNeeded(loginAttempts);
  const record = loginAttempts.get(ip) || { count: 0, firstAttempt: now };
  if (now - record.firstAttempt > 15 * 60 * 1000) {
    record.count = 0;
    record.firstAttempt = now;
  }
  record.count++;
  if (record.count >= 5) {
    record.lockedUntil = now + 15 * 60 * 1000;
    console.warn(`[Security Alert] IP ${ip} locked out after 5 failed login attempts.`);
  }
  loginAttempts.set(ip, record);

  if (now - globalLoginFailures.windowStart > 15 * 60 * 1000) {
    globalLoginFailures = { count: 0, windowStart: now, lockedUntil: 0 };
  }
  globalLoginFailures.count++;
  if (globalLoginFailures.count >= 15) {
    globalLoginFailures.lockedUntil = now + 10 * 60 * 1000;
    console.warn('[Security Alert] Global login circuit breaker activated.');
  }
}

function resetLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

// Generic sliding-window limiter for CAPTCHA, Inquiries, etc.
const actionBuckets = new Map();
function checkActionLimit(bucketKey, maxHits, windowMs) {
  const now = Date.now();
  pruneMapIfNeeded(actionBuckets);
  let entry = actionBuckets.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
  }
  entry.count++;
  actionBuckets.set(bucketKey, entry);
  return entry.count <= maxHits;
}

// ==========================================
// SECURITY: GRAPHIC PNG CAPTCHA (ZERO DEPS)
// ==========================================
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FONT_5X7 = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01111','10000','10000','10000','10000','10000','01111'],
  D: ['11110','10001','10001','10001','10001','10001','11110'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  F: ['11111','10000','10000','11110','10000','10000','10000'],
  G: ['01111','10000','10000','10111','10001','10001','01111'],
  H: ['10001','10001','10001','11111','10001','10001','10001'],
  J: ['00111','00010','00010','00010','10010','10010','01100'],
  K: ['10001','10010','10100','11000','10100','10010','10001'],
  L: ['10000','10000','10000','10000','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  N: ['10001','11001','10101','10011','10001','10001','10001'],
  P: ['11110','10001','10001','11110','10000','10000','10000'],
  Q: ['01110','10001','10001','10001','10101','10010','01101'],
  R: ['11110','10001','10001','11110','10100','10010','10001'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'],
  U: ['10001','10001','10001','10001','10001','10001','01110'],
  V: ['10001','10001','10001','10001','10001','01010','00100'],
  W: ['10001','10001','10001','10101','10101','11011','10001'],
  X: ['10001','10001','01010','00100','01010','10001','10001'],
  Y: ['10001','10001','01010','00100','00100','00100','00100'],
  Z: ['11111','00001','00010','00100','01000','10000','11111'],
  '2': ['01110','10001','00001','00110','01000','10000','11111'],
  '3': ['11110','00001','00001','01110','00001','00001','11110'],
  '4': ['10001','10001','10001','11111','00001','00001','00001'],
  '5': ['11111','10000','10000','11110','00001','00001','11110'],
  '6': ['01110','10000','10000','11110','10001','10001','01110'],
  '7': ['11111','00001','00010','00100','01000','01000','01000'],
  '8': ['01110','10001','10001','01110','10001','10001','01110'],
  '9': ['01110','10001','10001','01111','00001','00001','01110']
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateCaptchaPngDataUrl(code) {
  const width = 170;
  const height = 52;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);

  // Dark slate/indigo gradient background
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // PNG filter type 0
    for (let x = 0; x < width; x++) {
      const p = rowStart + 1 + x * 3;
      raw[p] = 17 + Math.floor((x / width) * 10);
      raw[p + 1] = 20 + Math.floor((y / height) * 8);
      raw[p + 2] = 38 + Math.floor((x / width) * 14);
    }
  }

  const setPixel = (x, y, r, g, b) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = y * stride + 1 + x * 3;
    raw[p] = r; raw[p + 1] = g; raw[p + 2] = b;
  };

  // Noise interference lines
  for (let i = 0; i < 5; i++) {
    const y1 = crypto.randomInt(5, height - 5);
    const y2 = crypto.randomInt(5, height - 5);
    const col = i % 2 === 0 ? [95, 75, 165] : [65, 130, 175];
    for (let x = 0; x < width; x++) {
      const y = Math.round(y1 + ((y2 - y1) * x) / width);
      setPixel(x, y, col[0], col[1], col[2]);
    }
  }

  // Render each character with slight random vertical shift & color
  const palette = [[167, 139, 250], [104, 180, 232], [110, 231, 183], [244, 114, 182]];
  for (let ci = 0; ci < code.length; ci++) {
    const glyph = FONT_5X7[code[ci]];
    if (!glyph) continue;
    const scale = 4;
    const baseX = 14 + ci * 30 + crypto.randomInt(-2, 3);
    const baseY = 12 + crypto.randomInt(-3, 4);
    const [r, g, b] = palette[ci % palette.length];
    const skew = (ci % 2 === 0 ? 1 : -1) * 0.14;

    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = Math.round(baseX + gx * scale + sx + (gy - 3) * skew * scale);
            const py = baseY + gy * scale + sy;
            setPixel(px, py, r, g, b);
          }
        }
      }
    }
  }

  // Subtle background noise dots
  for (let d = 0; d < 90; d++) {
    setPixel(crypto.randomInt(0, width), crypto.randomInt(0, height), 130, 145, 190);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const usedCaptchas = new Map();
function createCaptchaChallenge() {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
  }
  const cid = crypto.randomBytes(10).toString('hex');
  const answerHash = crypto.createHmac('sha256', SERVER_SECRET).update(code).digest('hex');
  const payload = { id: cid, hash: answerHash, exp: Date.now() + 5 * 60 * 1000 };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SERVER_SECRET).update(payloadB64).digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    image: generateCaptchaPngDataUrl(code)
  };
}

function verifyCaptchaChallenge(token, userAnswer) {
  if (!token || !userAnswer || typeof token !== 'string' || typeof userAnswer !== 'string') {
    return { valid: false, error: 'Please complete the security CAPTCHA code.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, error: 'Invalid CAPTCHA token.' };
  const [payloadB64, sig] = parts;

  try {
    const expectedSig = crypto.createHmac('sha256', SERVER_SECRET).update(payloadB64).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, error: 'Invalid CAPTCHA signature.' };
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
      return { valid: false, error: 'Security code expired. Please refresh and try again.' };
    }

    const now = Date.now();
    // Clean expired used IDs
    if (usedCaptchas.size > 2000) {
      for (const [k, exp] of usedCaptchas.entries()) {
        if (now > exp) usedCaptchas.delete(k);
      }
    }
    if (usedCaptchas.has(payload.id)) {
      return { valid: false, error: 'Security code already used. Please refresh for a new one.' };
    }

    const cleanAnswer = userAnswer.trim().toUpperCase();
    const enteredHash = crypto.createHmac('sha256', SERVER_SECRET).update(cleanAnswer).digest('hex');
    const ehBuf = Buffer.from(enteredHash);
    const thBuf = Buffer.from(payload.hash);
    if (ehBuf.length !== thBuf.length || !crypto.timingSafeEqual(ehBuf, thBuf)) {
      return { valid: false, error: 'Incorrect CAPTCHA code. Please try again.' };
    }

    // Consume single-use CAPTCHA
    usedCaptchas.set(payload.id, payload.exp);
    return { valid: true };
  } catch (_) {
    return { valid: false, error: 'Invalid CAPTCHA verification.' };
  }
}

// GitHub & Cloud Persistence Configuration
const GITHUB_REPO = process.env.GITHUB_REPO || 'minimalkicks/MinimalKicks';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';

function getGitHubToken() {
  const settings = readJson(SETTINGS_FILE, {});
  return (process.env.GITHUB_TOKEN || settings.githubToken || '').trim();
}

function getUpstashConfig() {
  const settings = readJson(SETTINGS_FILE, {});
  return {
    url: (process.env.UPSTASH_REDIS_REST_URL || settings.upstashUrl || '').trim(),
    token: (process.env.UPSTASH_REDIS_REST_TOKEN || settings.upstashToken || '').trim()
  };
}

let _gitSyncTimer = null;
async function scheduleCloudSync(products) {
  syncToUpstash(products);

  if (IS_VERCEL) {
    if (getGitHubToken()) {
      try { await syncCatalogToGitHub(); } catch (err) { console.error('[GitSync Error]', err.message); }
    }
    return;
  }

  if (_gitSyncTimer) clearTimeout(_gitSyncTimer);
  _gitSyncTimer = setTimeout(() => {
    syncCatalogToGitHub().catch(err => console.error('[GitSync Error]', err.message));
  }, 3000);
}

async function syncCatalogToGitHub() {
  const token = getGitHubToken();
  if (!token) {
    console.log('[GitSync Notice] No GitHub token configured. Changes saved locally to disk.');
    return { success: false, reason: 'No GitHub token configured. Set GITHUB_TOKEN or add it in Store Settings.' };
  }

  if (!fs.existsSync(PRODUCTS_FILE)) return { success: false, reason: 'products.json not found' };
  const content = fs.readFileSync(PRODUCTS_FILE, 'utf8');
  const pathInRepo = 'data/products.json';
  const base64Content = Buffer.from(content, 'utf8').toString('base64');

  // Step 1: Get existing file SHA from GitHub
  const getSha = () => new Promise((resolve) => {
    const req = https.request({
      hostname: 'api.github.com',
      path: `/repos/${GITHUB_REPO}/contents/${pathInRepo}?ref=${GITHUB_BRANCH}`,
      method: 'GET',
      headers: {
        'User-Agent': 'MinimalKicks-Server',
        'Authorization': `token ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve(json.sha || null);
        } catch (_) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.end();
  });

  const sha = await getSha();

  // Step 2: PUT updated file to GitHub repo
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      message: `Auto-sync sneaker catalog [${new Date().toISOString()}]`,
      content: base64Content,
      branch: GITHUB_BRANCH,
      ...(sha ? { sha } : {})
    });

    const req = https.request({
      hostname: 'api.github.com',
      path: `/repos/${GITHUB_REPO}/contents/${pathInRepo}`,
      method: 'PUT',
      headers: {
        'User-Agent': 'MinimalKicks-Server',
        'Authorization': `token ${token}`,
        'Content-Type': 'application/json',
        'Accept': 'application/vnd.github.v3+json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          console.log('[GitSync Success] Catalog committed to GitHub permanently!');
          resolve({ success: true, message: 'Committed to GitHub successfully!' });
        } else {
          console.error('[GitSync Failed]', res.statusCode, data);
          resolve({ success: false, status: res.statusCode, error: data });
        }
      });
    });
    req.on('error', err => {
      console.error('[GitSync Network Error]', err.message);
      resolve({ success: false, error: err.message });
    });
    req.write(payload);
    req.end();
  });
}

function syncToUpstash(products) {
  const { url, token } = getUpstashConfig();
  if (!url || !token) return;
  try {
    const endpoint = new URL(`/set/products`, url);
    const payload = JSON.stringify(products);
    const req = https.request(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, () => {});
    req.on('error', () => {});
    req.write(payload);
    req.end();
  } catch (_) {}
}

// ==========================================
// PRIVACY-SAFE VISITOR ANALYTICS ENGINE
// ==========================================
function getIstDateKey(offsetDays = 0) {
  const istMs = Date.now() + (5.5 * 60 * 60 * 1000) - (offsetDays * 24 * 60 * 60 * 1000);
  return new Date(istMs).toISOString().slice(0, 10);
}

function defaultAnalyticsData() {
  return {
    totalVisits: 0,
    totalPageViews: 0,
    devices: { mobile: 0, desktop: 0 },
    sources: { instagram: 0, whatsapp: 0, facebook: 0, google: 0, direct: 0, other: 0 },
    daily: {}
  };
}

function parseCookieHeader(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  cookieHeader.split(';').forEach(part => {
    const eqIdx = part.indexOf('=');
    if (eqIdx > 0) {
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      out[k] = v;
    }
  });
  return out;
}

function isLikelyBotUserAgent(ua) {
  if (!ua || typeof ua !== 'string' || !ua.trim()) return true;
  return /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|twitterbot|vercel-favicon|curl|wget|python|go-http-client|^node$/i.test(ua);
}

function classifyVisitorSource(referrer, ua) {
  const uaLow = String(ua || '').toLowerCase();
  const refLow = String(referrer || '').toLowerCase();
  if (uaLow.includes('instagram') || refLow.includes('instagram.com') || refLow.includes('ig.me')) return 'instagram';
  if (uaLow.includes('whatsapp') || refLow.includes('whatsapp.com') || refLow.includes('wa.me')) return 'whatsapp';
  if (uaLow.includes('fban') || uaLow.includes('fbav') || refLow.includes('facebook.com') || refLow.includes('fb.com')) return 'facebook';
  if (refLow.includes('google.')) return 'google';
  if (!refLow) return 'direct';
  try {
    const refHost = new URL(refLow).hostname;
    if (refHost && (refHost.includes('minimalkicks') || refHost === 'localhost')) return 'direct';
  } catch (_) {}
  return 'other';
}

function readAnalyticsData() {
  const raw = readJson(ANALYTICS_FILE, null);
  const base = defaultAnalyticsData();
  if (!raw || typeof raw !== 'object') return base;
  return {
    totalVisits: Number(raw.totalVisits) || 0,
    totalPageViews: Number(raw.totalPageViews) || 0,
    devices: {
      mobile: Number(raw.devices?.mobile) || 0,
      desktop: Number(raw.devices?.desktop) || 0
    },
    sources: {
      instagram: Number(raw.sources?.instagram) || 0,
      whatsapp: Number(raw.sources?.whatsapp) || 0,
      facebook: Number(raw.sources?.facebook) || 0,
      google: Number(raw.sources?.google) || 0,
      direct: Number(raw.sources?.direct) || 0,
      other: Number(raw.sources?.other) || 0
    },
    daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {}
  };
}

function writeAnalyticsData(data) {
  try {
    const keys = Object.keys(data.daily || {}).sort();
    if (keys.length > 45) {
      keys.slice(0, keys.length - 45).forEach(k => delete data.daily[k]);
    }
    writeJson(ANALYTICS_FILE, data);
    syncAnalyticsToUpstash(data);
  } catch (_) {}
}

function syncAnalyticsToUpstash(data) {
  const { url, token } = getUpstashConfig();
  if (!url || !token) return;
  try {
    const endpoint = new URL(`/set/mk_analytics`, url);
    const payload = JSON.stringify(data);
    const req = https.request(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, () => {});
    req.on('error', () => {});
    req.write(payload);
    req.end();
  } catch (_) {}
}

async function loadAnalyticsFromUpstash() {
  const { url, token } = getUpstashConfig();
  if (!url || !token) return null;
  return new Promise((resolve) => {
    try {
      const endpoint = new URL(`/get/mk_analytics`, url);
      const req = https.request(endpoint, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${token}` }
      }, res => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (parsed && parsed.result) {
              const obj = typeof parsed.result === 'string' ? JSON.parse(parsed.result) : parsed.result;
              if (obj && typeof obj === 'object') return resolve(obj);
            }
            resolve(null);
          } catch (_) { resolve(null); }
        });
      });
      req.on('error', () => resolve(null));
      req.end();
    } catch (_) { resolve(null); }
  });
}

let _analyticsRestoredOnce = false;
async function ensureAnalyticsInitialized() {
  if (_analyticsRestoredOnce) return;
  _analyticsRestoredOnce = true;
  const upstashData = await loadAnalyticsFromUpstash();
  if (upstashData && typeof upstashData.totalVisits === 'number') {
    const local = readAnalyticsData();
    if (upstashData.totalVisits >= local.totalVisits) {
      writeJson(ANALYTICS_FILE, upstashData);
    }
  }
}

async function loadFromUpstash() {
  const { url, token } = getUpstashConfig();
  if (!url || !token) return null;
  return new Promise((resolve) => {
    try {
      const endpoint = new URL(`/get/products`, url);
      const req = https.request(endpoint, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${token}` }
      }, res => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => {
          try {
            const data = JSON.parse(body);
            if (data && data.result) {
              const parsed = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
              if (Array.isArray(parsed) && parsed.length > 0) return resolve(parsed);
            }
            resolve(null);
          } catch (_) { resolve(null); }
        });
      });
      req.on('error', () => resolve(null));
      req.end();
    } catch (_) { resolve(null); }
  });
}

// ==========================================
// SECURITY: INPUT VALIDATION & UPLOAD GUARD
// ==========================================
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeId(id) {
  return typeof id === 'string' &&
    !FORBIDDEN_KEYS.has(id) &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(id);
}

function isSafeExternalUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (_) {
    return false;
  }
}

function hasValidImageMagicBytes(buf, ext) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (ext === 'png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  }
  if (ext === 'jpg') {
    return buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  }
  if (ext === 'gif') {
    const hdr = buf.slice(0, 4).toString('ascii');
    return hdr === 'GIF8';
  }
  if (ext === 'webp') {
    return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function sanitizeImagePathOrSave(img, id, index) {
  if (typeof img !== 'string') return null;
  const trimmed = img.trim();
  if (!trimmed) return null;

  // Handle newly uploaded base64 raster images ONLY (SVG strictly blocked to prevent Stored XSS)
  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    try {
      let ext = match[1].toLowerCase();
      if (ext === 'jpeg') ext = 'jpg';
      const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return null;
      if (!hasValidImageMagicBytes(buf, ext)) return null;

      const safePrefix = String(id || 'shoe').toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 32) || 'shoe';
      const filename = `${safePrefix}-${Date.now()}-${index}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
      return `uploads/${filename}`;
    } catch (_) {
      return null;
    }
  }

  if (trimmed === 'MINIMAL.PNG') return trimmed;

  if (trimmed.startsWith('uploads/')) {
    const rel = trimmed.slice('uploads/'.length);
    if (!rel || rel.includes('..') || rel.includes('/') || rel.includes('\\') || /[<>"\0\r\n]/.test(rel)) {
      return null;
    }
    if (!/\.(png|jpe?g|webp|gif)$/i.test(rel)) return null;
    return trimmed;
  }

  if (isSafeExternalUrl(trimmed) && !/[<>"\0\r\n]/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function sanitizeProductPayload(payload, sku, existing = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid product payload');
  }

  const name = String(payload.name ?? existing?.name ?? '').replace(/[\0\r\n]/g, ' ').trim().slice(0, 140);
  const brand = String(payload.brand ?? existing?.brand ?? '').replace(/[\0\r\n]/g, ' ').trim().slice(0, 60);
  if (!name || !brand) throw new Error('Sneaker name and brand are required.');

  const priceNum = Number(payload.price ?? existing?.price ?? 0);
  const price = Number.isFinite(priceNum) && priceNum >= 0 && priceNum <= 1000000 ? Math.round(priceNum) : 0;

  const description = String(payload.description ?? existing?.description ?? '').replace(/\0/g, '').trim().slice(0, 1200);
  const category = String(payload.category ?? existing?.category ?? 'Sneakers').replace(/[\0\r\n]/g, ' ').trim().slice(0, 50);
  const girls = payload.girls_collection !== undefined
    ? (payload.girls_collection === true || payload.girls_collection === 1 || payload.girls_collection === '1' ? 1 : 0)
    : (existing?.girls_collection || 0);

  const rawSizes = Array.isArray(payload.sizes) ? payload.sizes : (Array.isArray(existing?.sizes) ? existing.sizes : null);
  const sizes = rawSizes && rawSizes.length > 0
    ? rawSizes.slice(0, 20).map(s => String(s).replace(/[\0\r\n<>"']/g, '').trim().slice(0, 20)).filter(Boolean)
    : (girls ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7'] : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11']);

  const rawImages = Array.isArray(payload.images) ? payload.images : (Array.isArray(existing?.images) ? existing.images : []);
  const savedImages = rawImages.slice(0, 10).map((img, i) => sanitizeImagePathOrSave(img, sku, i)).filter(Boolean);

  const trending = payload.trending !== undefined ? Boolean(payload.trending) : Boolean(existing?.trending);
  const rankNum = Number(payload.trendingRank ?? existing?.trendingRank);
  const trendingRank = trending && Number.isFinite(rankNum) && rankNum >= 1 && rankNum <= 999 ? Math.round(rankNum) : undefined;

  const doc = {
    id: sku,
    name,
    brand,
    category,
    price,
    description,
    girls_collection: girls,
    trending,
    sizes,
    images: savedImages,
    image_style: 'product-visual',
    inStock: payload.inStock !== undefined ? Boolean(payload.inStock) : (existing ? existing.inStock !== false : true),
    createdAt: existing?.createdAt || (typeof payload.createdAt === 'string' && !Number.isNaN(Date.parse(payload.createdAt)) ? payload.createdAt : new Date().toISOString())
  };
  if (trendingRank !== undefined) doc.trendingRank = trendingRank;
  return doc;
}

function parseJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct && !ct.includes('application/json')) {
      reject(new Error('Unsupported Content-Type: application/json required'));
      return;
    }

    let settled = false;
    let totalBytes = 0;
    const chunks = [];

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        fail(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      try {
        const body = Buffer.concat(chunks).toString('utf8');
        if (!body) {
          settled = true;
          resolve({});
          return;
        }
        // Strip prototype-pollution keys at all nesting depths
        const parsed = JSON.parse(body, (key, value) => (FORBIDDEN_KEYS.has(key) ? undefined : value));
        settled = true;
        resolve(parsed);
      } catch (_) {
        fail(new Error('Invalid JSON payload'));
      }
    });

    req.on('error', err => fail(err));
  });
}

// ==========================================
// SECURITY: HTTP HEADERS, HOST GUARD & STRICT CORS
// ==========================================
function isValidHostHeader(req) {
  const host = req.headers.host;
  if (!host) return true;
  return typeof host === 'string' && /^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(host.trim());
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const reqHost = (req.headers.host || '').trim().toLowerCase();
    return Boolean(reqHost) && o.host.toLowerCase() === reqHost;
  } catch (_) {
    return false;
  }
}

function isTrustedMutationSource(req) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;

  if (req.headers.origin) {
    return isSameOrigin(req);
  }
  const referer = req.headers.referer;
  if (referer && req.headers.host) {
    try {
      return new URL(referer).host.toLowerCase() === req.headers.host.trim().toLowerCase();
    } catch (_) {
      return false;
    }
  }
  return true;
}

function timingSafePathMatch(actual, expected) {
  const aHash = crypto.createHash('sha256').update(String(actual || '')).digest();
  const bHash = crypto.createHash('sha256').update(String(expected || '')).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function applySecurityHeaders(req, res, pathname = '/') {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Origin-Agent-Cluster', '?1');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-XSS-Protection', '0');

  const isPublicImage = pathname === '/MINIMAL.PNG' || pathname.startsWith('/uploads/');
  res.setHeader('Cross-Origin-Resource-Policy', isPublicImage ? 'cross-origin' : 'same-origin');

  const portalNorm = ADMIN_PORTAL_PATH.startsWith('/') ? ADMIN_PORTAL_PATH : `/${ADMIN_PORTAL_PATH}`;
  if (pathname.startsWith('/api/') || timingSafePathMatch(pathname, portalNorm) || timingSafePathMatch(pathname, `${portalNorm}/`)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  const isHttps = req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com https://api.fontshare.com https://cdn.fontshare.com; " +
    "font-src 'self' data: https://cdnjs.cloudflare.com https://fonts.gstatic.com https://api.fontshare.com https://cdn.fontshare.com; " +
    "img-src 'self' data: blob: https: http:; " +
    "connect-src 'self'; " +
    "object-src 'none'; " +
    "base-uri 'self'; " +
    "form-action 'self' https://wa.me https://api.whatsapp.com; " +
    "frame-ancestors 'none'" +
    (isHttps ? '; upgrade-insecure-requests' : '')
  );

  // Strict same-origin CORS (never wildcard '*' on API/Admin routes)
  if (req.headers.origin && isSameOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
}

const server = http.createServer(async (req, res) => {
  let pathname = '/';
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch (_) {
    applySecurityHeaders(req, res, '/');
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('400 Bad Request');
    return;
  }

  applySecurityHeaders(req, res, pathname);

  // Reject malformed Host headers (Host header injection / CRLF guard)
  if (!isValidHostHeader(req)) {
    res.writeHead(400, { 'Content-Type': 'text/plain', 'Connection': 'close' });
    res.end('400 Bad Request');
    return;
  }

  // Block framework subrequest bypass probes & null-byte / backslash path smuggling
  if (req.headers['x-middleware-subrequest'] || pathname.includes('\0') || pathname.includes('\\')) {
    res.writeHead(403, { 'Content-Type': 'text/plain', 'Connection': 'close' });
    res.end('403 Forbidden');
    return;
  }

  if (req.method === 'TRACE' || req.method === 'TRACK' || req.method === 'CONNECT') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('405 Method Not Allowed');
    return;
  }

  if (req.method === 'OPTIONS') {
    if (!isSameOrigin(req)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    res.writeHead(204);
    res.end();
    return;
  }

  // Block cross-site POST / PUT / DELETE requests (CSRF & cross-origin abuse mitigation)
  if ((req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') && !isTrustedMutationSource(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json', 'Connection': 'close' });
    res.end(JSON.stringify({ error: 'Forbidden: Cross-origin state-changing requests are blocked.' }));
    return;
  }

  const clientIp = getClientIp(req);

  // Secret Owner Portal Route (never linked on public page or exposed in frontend JS)
  const portalNorm = ADMIN_PORTAL_PATH.startsWith('/') ? ADMIN_PORTAL_PATH : `/${ADMIN_PORTAL_PATH}`;
  if ((timingSafePathMatch(pathname, portalNorm) || timingSafePathMatch(pathname, `${portalNorm}/`)) && req.method === 'GET') {
    const secureFlag = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.writeHead(302, {
      'Location': '/',
      'Set-Cookie': `mk_portal_open=1; Path=/; SameSite=Strict; Max-Age=25${secureFlag}`,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end();
    return;
  }

  // GET /api/events (Real-Time Server-Sent Events stream with IP rate limit)
  if (pathname === '/api/events' && req.method === 'GET') {
    if (IS_VERCEL) {
      // Avoid tying up serverless function duration; client polls gracefully via retry/fallback
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform'
      });
      res.end('retry: 8000\n\n');
      return;
    }
    if (sseClients.size >= 500 || !checkActionLimit(`sse:${clientIp}`, 25, 60 * 1000)) {
      res.writeHead(429, { 'Content-Type': 'text/plain' });
      res.end('Too Many Requests');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive'
    });
    res.write('retry: 3000\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  // GET /api/captcha (Server-generated Graphic PNG CAPTCHA)
  if (pathname === '/api/captcha' && req.method === 'GET') {
    if (!checkActionLimit(`captcha:${clientIp}`, 30, 60 * 1000)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Too many CAPTCHA requests. Please wait a minute.' }));
      return;
    }
    const challenge = createCaptchaChallenge();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify(challenge));
    return;
  }

  // POST /api/inquiry/verify (Human-verified WhatsApp custom request gatekeeper)
  if (pathname === '/api/inquiry/verify' && req.method === 'POST') {
    if (!checkActionLimit(`inquiry:${clientIp}`, 8, 10 * 60 * 1000)) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Connection': 'close' });
      res.end(JSON.stringify({ success: false, error: 'Too many inquiries sent recently. Please wait a few minutes.' }));
      return;
    }
    try {
      const payload = await parseJsonBody(req, 16 * 1024);

      // Silent bot trap (honeypot must remain empty)
      if (payload.website && String(payload.website).trim() !== '') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Verification failed.' }));
        return;
      }

      const captchaResult = verifyCaptchaChallenge(payload.captchaToken, payload.captchaAnswer);
      if (!captchaResult.valid) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: captchaResult.error }));
        return;
      }

      const name = String(payload.name || '').replace(/[\0\r\n]/g, ' ').trim().slice(0, 80);
      const rawPhone = String(payload.phone || '').trim().slice(0, 25);
      const phoneDigits = rawPhone.replace(/\D/g, '');
      const message = String(payload.message || '').replace(/[\0]/g, '').trim().slice(0, 500);

      if (name.length < 2) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Please enter a valid name.' }));
        return;
      }
      if (phoneDigits.length < 7 || phoneDigits.length > 15) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Please enter a valid WhatsApp phone number (7–15 digits).' }));
        return;
      }
      if (message.length < 3) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Please describe the sneaker you are looking for.' }));
        return;
      }

      const settings = readJson(SETTINGS_FILE, {});
      const waTarget = /^\d{7,15}$/.test(String(settings.whatsappNumber || ''))
        ? String(settings.whatsappNumber)
        : '917779012100';

      const text = `Hi MinimalKicks, I am looking for a sneaker:\n\nName: ${name}\nPhone: ${rawPhone}\nRequest: ${message}`;
      const whatsappUrl = `https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, whatsappUrl }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // GET /api/products
  if (pathname === '/api/products' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify(readJson(PRODUCTS_FILE, [])));
    return;
  }

  // POST /api/products (ADMIN ONLY)
  if (pathname === '/api/products' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const payload = await parseJsonBody(req, 15 * 1024 * 1024);
      const products = readJson(PRODUCTS_FILE, []);
      const brandPrefix = String(payload.brand || 'MK').replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'MK';
      const candidateId = isSafeId(payload.id) ? payload.id : `MK-${brandPrefix}-${Date.now().toString().slice(-5)}`;
      const newProduct = sanitizeProductPayload(payload, candidateId);

      const existingIdx = products.findIndex(p => p.id === candidateId);
      if (existingIdx !== -1) products[existingIdx] = newProduct;
      else products.unshift(newProduct);

      writeJson(PRODUCTS_FILE, products);
      broadcastEvent('catalog_updated', { action: 'create', id: candidateId });
      await scheduleCloudSync(products);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(newProduct));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // PUT /api/products/:id (ADMIN ONLY)
  if (pathname.startsWith('/api/products/') && req.method === 'PUT') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const targetId = pathname.slice('/api/products/'.length);
      if (!isSafeId(targetId)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid product ID format' }));
        return;
      }
      const payload = await parseJsonBody(req, 15 * 1024 * 1024);
      const products = readJson(PRODUCTS_FILE, []);
      const idx = products.findIndex(p => p.id === targetId);
      if (idx === -1) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Product not found' }));
        return;
      }
      products[idx] = sanitizeProductPayload(payload, targetId, products[idx]);
      writeJson(PRODUCTS_FILE, products);
      broadcastEvent('catalog_updated', { action: 'update', id: targetId });
      await scheduleCloudSync(products);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(products[idx]));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // DELETE /api/products/:id (ADMIN ONLY)
  if (pathname.startsWith('/api/products/') && req.method === 'DELETE') {
    if (!requireAdminAuth(req, res)) return;
    const targetId = pathname.slice('/api/products/'.length);
    if (!isSafeId(targetId)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid product ID format' }));
      return;
    }
    let products = readJson(PRODUCTS_FILE, []);
    const target = products.find(p => p.id === targetId);
    if (target && Array.isArray(target.images)) {
      const uploadsBase = path.resolve(UPLOADS_DIR) + path.sep;
      target.images.forEach(img => {
        if (typeof img === 'string' && img.startsWith('uploads/')) {
          const fname = img.slice('uploads/'.length);
          const resolved = path.resolve(UPLOADS_DIR, fname);
          if (resolved.startsWith(uploadsBase) && fs.existsSync(resolved)) {
            try { fs.unlinkSync(resolved); } catch (_) {}
          }
        }
      });
    }
    products = products.filter(p => p.id !== targetId);
    writeJson(PRODUCTS_FILE, products);
    broadcastEvent('catalog_updated', { action: 'delete', id: targetId });
    await scheduleCloudSync(products);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ deleted: targetId }));
    return;
  }

  // POST /api/catalog/import (ADMIN ONLY)
  if (pathname === '/api/catalog/import' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const payload = await parseJsonBody(req, 15 * 1024 * 1024);
      const rawList = Array.isArray(payload) ? payload : (payload.products || []);
      if (!Array.isArray(rawList) || rawList.length === 0 || rawList.length > 2000) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid catalog format. Expected 1–2000 sneaker entries.' }));
        return;
      }
      const sanitizedList = [];
      for (let i = 0; i < rawList.length; i++) {
        const raw = rawList[i];
        const sid = isSafeId(raw?.id) ? raw.id : `MK-IMP-${Date.now().toString().slice(-4)}-${i}`;
        sanitizedList.push(sanitizeProductPayload(raw, sid));
      }
      writeJson(PRODUCTS_FILE, sanitizedList);
      broadcastEvent('catalog_updated', { action: 'import', count: sanitizedList.length });
      await scheduleCloudSync(sanitizedList);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, count: sanitizedList.length }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // POST /api/cloud/sync (ADMIN ONLY)
  if (pathname === '/api/cloud/sync' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const gitRes = await syncCatalogToGitHub();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(gitRes));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // GET /api/settings (PUBLIC STOREFRONT SETTINGS - ZERO CREDENTIALS EXPOSED)
  if (pathname === '/api/settings' && req.method === 'GET') {
    const settings = readJson(SETTINGS_FILE, {});
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify({
      whatsappNumber: settings.whatsappNumber || '917779012100',
      instagramUrl: settings.instagramUrl || 'https://instagram.com/minimal_kicks'
    }));
    return;
  }

  // GET /api/admin/settings (AUTHENTICATED ADMIN ONLY)
  if (pathname === '/api/admin/settings' && req.method === 'GET') {
    if (!requireAdminAuth(req, res)) return;
    const settings = readJson(SETTINGS_FILE, {});
    const hasToken = !!(process.env.GITHUB_TOKEN || settings.githubToken);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(JSON.stringify({
      whatsappNumber: settings.whatsappNumber || '917779012100',
      instagramUrl: settings.instagramUrl || 'https://instagram.com/minimal_kicks',
      hasGithubToken: hasToken,
      githubTokenMasked: hasToken ? '••••••••••••••••••••' : ''
    }));
    return;
  }

  // POST /api/settings (ADMIN ONLY)
  if (pathname === '/api/settings' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const payload = await parseJsonBody(req, 16 * 1024);
      const current = readJson(SETTINGS_FILE, {});
      if (payload.whatsappNumber !== undefined) {
        const waDigits = String(payload.whatsappNumber).replace(/\D/g, '');
        if (!/^\d{7,15}$/.test(waDigits)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid WhatsApp number (must be 7–15 digits with country code).' }));
          return;
        }
        current.whatsappNumber = waDigits;
      }
      if (payload.instagramUrl !== undefined) {
        const ig = String(payload.instagramUrl).trim();
        if (!isSafeExternalUrl(ig)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Instagram URL must start with https:// or http://.' }));
          return;
        }
        current.instagramUrl = ig.slice(0, 200);
      }
      if (payload.githubToken !== undefined && String(payload.githubToken).trim() !== '') {
        current.githubToken = String(payload.githubToken).trim().slice(0, 200);
      }
      writeJson(SETTINGS_FILE, current);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // POST /api/admin/login (RATE LIMITED & SALTED CRYPTOGRAPHIC VERIFICATION)
  if (pathname === '/api/admin/login' && req.method === 'POST') {
    const rateCheck = checkRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Connection': 'close' });
      res.end(JSON.stringify({ success: false, error: rateCheck.error }));
      return;
    }

    try {
      const payload = await parseJsonBody(req, 16 * 1024);
      const entered = String(payload.pin || '').trim();
      const settings = readJson(SETTINGS_FILE, {});

      const isValid = verifyPin(entered, settings.adminPinHash, settings.adminPinSalt);
      if (isValid) {
        resetLoginAttempts(clientIp);
        const token = signAdminToken();
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store'
        });
        res.end(JSON.stringify({ success: true, token }));
      } else {
        recordFailedLogin(clientIp);
        // Artificial delay slows brute-force bots
        await new Promise(r => setTimeout(r, 450));
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Incorrect Admin PIN' }));
      }
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // POST /api/admin/logout (IMMEDIATELY REVOKES ALL ISSUED SESSION TOKENS)
  if (pathname === '/api/admin/logout' && req.method === 'POST') {
    if (verifyAdminToken(extractBearerToken(req))) {
      bumpTokenEpoch();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
    return;
  }

  // GET /api/admin/verify (VERIFY EXISTING ADMIN SESSION TOKEN)
  if (pathname === '/api/admin/verify' && req.method === 'GET') {
    const token = extractBearerToken(req);
    const valid = verifyAdminToken(token);
    res.writeHead(valid ? 200 : 401, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ valid }));
    return;
  }

  // POST /api/admin/change-pin (ADMIN ONLY - VERIFIES CURRENT PIN, STRONG MIN 8 CHARS, ROTATES EPOCH)
  if (pathname === '/api/admin/change-pin' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const payload = await parseJsonBody(req, 16 * 1024);
      const currentPin = String(payload.currentPin || '').trim();
      const newPin = String(payload.newPin || '').trim();
      const settings = readJson(SETTINGS_FILE, {});

      if (!currentPin || !verifyPin(currentPin, settings.adminPinHash, settings.adminPinSalt)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Current Admin PIN is incorrect.' }));
        return;
      }

      if (!newPin || newPin.length < 8) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'New PIN/Password must be at least 8 characters long.' }));
        return;
      }

      const { hash, salt } = hashPin(newPin);
      settings.adminPinHash = hash;
      settings.adminPinSalt = salt;
      settings.tokenEpoch = (typeof settings.tokenEpoch === 'number' ? settings.tokenEpoch : 1) + 1;
      delete settings.adminPin;
      writeJson(SETTINGS_FILE, settings);

      const newToken = signAdminToken();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: true, token: newToken }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // GET /api/brands
  if (pathname === '/api/brands' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(readJson(BRANDS_FILE, DEFAULT_BRANDS)));
    return;
  }

  // POST /api/brands (ADMIN ONLY)
  if (pathname === '/api/brands' && req.method === 'POST') {
    if (!requireAdminAuth(req, res)) return;
    try {
      const payload = await parseJsonBody(req, 16 * 1024);
      const name = String(payload.name || '').replace(/[\0\r\n<>"']/g, '').trim().slice(0, 60);
      if (!name) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Valid brand name required' }));
        return;
      }
      const brands = readJson(BRANDS_FILE, DEFAULT_BRANDS);
      if (!brands.some(b => b.toLowerCase() === name.toLowerCase())) brands.push(name);
      writeJson(BRANDS_FILE, brands);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(brands));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // DELETE /api/brands/:name (ADMIN ONLY)
  if (pathname.startsWith('/api/brands/') && req.method === 'DELETE') {
    if (!requireAdminAuth(req, res)) return;
    const targetBrand = pathname.slice('/api/brands/'.length).trim();
    if (!targetBrand) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Brand name required' }));
      return;
    }
    let brands = readJson(BRANDS_FILE, DEFAULT_BRANDS);
    brands = brands.filter(b => b.toLowerCase() !== targetBrand.toLowerCase());
    writeJson(BRANDS_FILE, brands);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(brands));
    return;
  }

  // POST /api/visit (PUBLIC BOT-FILTERED VISITOR COUNTER)
  if (pathname === '/api/visit' && req.method === 'POST') {
    if (!checkActionLimit(`visit:${clientIp}`, 30, 60 * 1000)) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ tracked: false, reason: 'rate_limit' }));
      return;
    }

    const ua = String(req.headers['user-agent'] || '');
    if (isLikelyBotUserAgent(ua)) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ tracked: false, reason: 'bot' }));
      return;
    }

    let payload = {};
    try {
      payload = await parseJsonBody(req, 2048);
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid visit payload' }));
      return;
    }

    await ensureAnalyticsInitialized();
    const todayKey = getIstDateKey(0);
    const cookies = parseCookieHeader(req.headers.cookie);
    const isNewDailyVisit = cookies.mk_dv !== todayKey;

    const data = readAnalyticsData();
    if (!data.daily[todayKey] || typeof data.daily[todayKey] !== 'object') {
      data.daily[todayKey] = { visits: 0, pageViews: 0 };
    }

    data.totalPageViews += 1;
    data.daily[todayKey].pageViews = (Number(data.daily[todayKey].pageViews) || 0) + 1;

    if (isNewDailyVisit) {
      data.totalVisits += 1;
      data.daily[todayKey].visits = (Number(data.daily[todayKey].visits) || 0) + 1;

      const isMobile = /android|iphone|ipad|ipod|mobile|blackberry|iemobile/i.test(ua) || payload?.device === 'mobile';
      if (isMobile) data.devices.mobile += 1;
      else data.devices.desktop += 1;

      const src = classifyVisitorSource(payload?.referrer, ua);
      data.sources[src] = (Number(data.sources[src]) || 0) + 1;
    }

    writeAnalyticsData(data);

    const headers = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    };
    if (isNewDailyVisit) {
      const secureFlag = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      headers['Set-Cookie'] = `mk_dv=${todayKey}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secureFlag}`;
    }

    res.writeHead(200, headers);
    res.end(JSON.stringify({ tracked: true, isNewDailyVisit }));
    return;
  }

  // GET /api/admin/analytics (AUTHENTICATED ADMIN ONLY)
  if (pathname === '/api/admin/analytics' && req.method === 'GET') {
    if (!requireAdminAuth(req, res)) return;
    await ensureAnalyticsInitialized();
    const data = readAnalyticsData();
    const todayKey = getIstDateKey(0);
    const yesterdayKey = getIstDateKey(1);

    const getDay = (k) => ({
      visits: Number(data.daily?.[k]?.visits) || 0,
      pageViews: Number(data.daily?.[k]?.pageViews) || 0
    });

    let last7Visits = 0;
    let last7Views = 0;
    const dailyHistory = [];
    for (let i = 6; i >= 0; i--) {
      const k = getIstDateKey(i);
      const dayStats = getDay(k);
      last7Visits += dayStats.visits;
      last7Views += dayStats.pageViews;
      dailyHistory.push({ date: k, visits: dayStats.visits, pageViews: dayStats.pageViews });
    }

    let last30Visits = 0;
    let last30Views = 0;
    for (let i = 29; i >= 0; i--) {
      const dayStats = getDay(getIstDateKey(i));
      last30Visits += dayStats.visits;
      last30Views += dayStats.pageViews;
    }

    const upstashCfg = getUpstashConfig();
    const storageMode = (upstashCfg.url && upstashCfg.token)
      ? 'upstash-persistent'
      : (IS_VERCEL ? 'vercel-ephemeral-tmp' : 'local-disk');

    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({
      today: getDay(todayKey),
      yesterday: getDay(yesterdayKey),
      last7Days: { visits: last7Visits, pageViews: last7Views },
      last30Days: { visits: last30Visits, pageViews: last30Views },
      allTime: { visits: data.totalVisits, pageViews: data.totalPageViews },
      devices: data.devices,
      sources: data.sources,
      dailyHistory,
      storageMode
    }));
    return;
  }

  if (pathname.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'API endpoint not found' }));
    return;
  }

  // ==========================================
  // STRICT STATIC FILE ALLOWLIST
  // (Blocks server.js, data/, .git/, .env, .bat, yaml, json, etc.)
  // ==========================================
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('405 Method Not Allowed');
    return;
  }

  // Prevent browser console 403 noise on live server while keeping /data/ strictly locked down
  if (pathname === '/data/catalog-fallback.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('/* Live API mode */');
    return;
  }

  const PUBLIC_EXACT_FILES = new Set([
    '/',
    '/index.html',
    '/css/style.css',
    '/js/app.js',
    '/js/products.js',
    '/MINIMAL.PNG',
    '/favicon.ico'
  ]);

  let filePath = null;
  let isUploadAsset = false;

  if (PUBLIC_EXACT_FILES.has(pathname)) {
    const safeRel = pathname === '/' ? 'index.html' : pathname.slice(1);
    filePath = path.resolve(ROOT_DIR, safeRel);
  } else if (pathname.startsWith('/uploads/')) {
    const rel = pathname.slice('/uploads/'.length);
    if (
      rel &&
      !rel.includes('..') &&
      !rel.includes('/') &&
      !rel.includes('\\') &&
      /\.(png|jpe?g|webp|gif)$/i.test(rel)
    ) {
      const runtimeCandidate = path.resolve(UPLOADS_DIR, rel);
      const runtimeBase = path.resolve(UPLOADS_DIR) + path.sep;
      const seedCandidate = path.resolve(SEED_UPLOADS_DIR, rel);
      const seedBase = path.resolve(SEED_UPLOADS_DIR) + path.sep;
      if (runtimeCandidate.startsWith(runtimeBase) && fs.existsSync(runtimeCandidate)) {
        filePath = runtimeCandidate;
        isUploadAsset = true;
      } else if (seedCandidate.startsWith(seedBase)) {
        filePath = seedCandidate;
        isUploadAsset = true;
      }
    }
  }

  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheHeader = isUploadAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache, no-store, must-revalidate';

    const headers = {
      'Content-Type': contentType,
      'Cache-Control': cacheHeader
    };
    if (!isUploadAsset) {
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }

    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
});

server.requestTimeout = 30000;
server.headersTimeout = 15000;

if (!IS_VERCEL) {
  server.listen(PORT, async () => {
    console.log(`MinimalKicks Server running at http://localhost:${PORT}`);
    try {
      const cloudItems = await loadFromUpstash();
      if (Array.isArray(cloudItems) && cloudItems.length > 0) {
        writeJson(PRODUCTS_FILE, cloudItems);
        console.log(`[CloudSync] Restored ${cloudItems.length} sneakers from Upstash Cloud Database.`);
      }
    } catch (_) {}
  });
}

module.exports = server;
