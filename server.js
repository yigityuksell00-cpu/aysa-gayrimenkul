const express = require('express');
const cors = require('cors');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const multer = require('multer');
const QRCode = require('qrcode');
const { createStorage } = require('./storage');

const app = express();
const PORT = process.env.PORT || 3000;
const START_TIME = Date.now();

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Helpers
function trNormalize(str) {
  if (!str) return '';
  return String(str)
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

function normalizeUsername(username) {
  return trNormalize(username).replace(/\s+/g, '');
}

function getInitials(name) {
  const parts = String(name || 'AY').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase('tr-TR');
  }
  return (parts[0] || 'AY').substring(0, 2).toLocaleUpperCase('tr-TR');
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function parseUserAgent(uaRaw) {
  const ua = String(uaRaw || '');
  if (!ua) return 'Bilinmeyen Cihaz';

  let osName = 'Masaüstü';
  if (/iPhone/i.test(ua)) osName = 'iPhone (iOS)';
  else if (/iPad/i.test(ua)) osName = 'iPad (iPadOS)';
  else if (/Android/i.test(ua)) osName = 'Android';
  else if (/Windows/i.test(ua)) osName = 'Windows PC';
  else if (/Macintosh|Mac OS/i.test(ua)) osName = 'Mac';
  else if (/Linux/i.test(ua)) osName = 'Linux';

  let browser = 'Tarayıcı';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/node/i.test(ua)) browser = 'API İstemcisi';

  return `${osName} • ${browser}`;
}

// --- PASSWORD HASHING & HMAC TOKEN ENGINE ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function buildDefaultSystemConfig() {
  return {
    siteTitle: 'AYSA GAYRİMENKUL',
    siteSubtitle: 'Ofis Portföy Havuzu',
    primaryColor: '#1b75bb',
    maintenanceMode: false,
    watermarkEnabled: true,
    clientShareEnabled: true,
    showLiveClock: false,
    globalBannerText: '',
    customHeaderHtml: '',
    customCss: ''
  };
}

function buildDevYigitUser() {
  return {
    id: 'u-dev-yigit',
    username: 'dev-yigit',
    passwordHash: hashPassword('1010'),
    name: 'Yiğit Yüksel',
    role: 'Sistem Geliştiricisi (Super Admin)',
    phone: '',
    avatar: 'YY',
    isAdmin: true,
    isSuperAdmin: true,
    active: true,
    tokenVersion: 1,
    createdAt: new Date().toISOString()
  };
}

function buildDefaultUsers() {
  const users = [
    buildDevYigitUser(),
    {
      id: 'u1',
      username: 'muratozcan',
      passwordHash: hashPassword('1919'),
      name: 'Murat Özcan',
      role: 'Yönetici (Admin)',
      phone: '',
      avatar: 'MÖ',
      isAdmin: true,
      isSuperAdmin: false,
      active: true,
      tokenVersion: 1,
      createdAt: new Date().toISOString()
    }
  ];

  for (let i = 1; i <= 8; i++) {
    users.push({
      id: `u-d${i}`,
      username: String(i),
      passwordHash: hashPassword('12345'),
      name: `Danışman ${i}`,
      role: 'Gayrimenkul Danışmanı',
      phone: '',
      avatar: `D${i}`,
      isAdmin: false,
      isSuperAdmin: false,
      active: true,
      tokenVersion: 1,
      createdAt: new Date().toISOString()
    });
  }
  return users;
}

function buildDefaultDB() {
  return {
    meta: {
      version: 3,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      lastWeeklyBackupAt: null
    },
    systemConfig: buildDefaultSystemConfig(),
    users: buildDefaultUsers(),
    sessions: [],
    auditLogs: [],
    devRequests: [],
    notifications: [
      {
        id: 'notif-welcome',
        sender: 'Murat Özcan (Yönetici)',
        title: 'AYSA Gayrimenkul Portföy Sistemi Aktif',
        message: 'Hoş geldiniz! Tüm portföylerinizi, müşteri taleplerinizi ve eşleşmeleri buradan takip edebilirsiniz.',
        createdAt: new Date().toISOString()
      }
    ],
    listings: [],
    demands: []
  };
}

function onNormalizeDB(parsed) {
  let changed = false;
  if (!parsed.systemConfig || typeof parsed.systemConfig !== 'object') {
    parsed.systemConfig = buildDefaultSystemConfig();
    changed = true;
  } else {
    const defCfg = buildDefaultSystemConfig();
    for (const k of Object.keys(defCfg)) {
      if (parsed.systemConfig[k] === undefined) {
        parsed.systemConfig[k] = defCfg[k];
        changed = true;
      }
    }
  }
  if (!Array.isArray(parsed.sessions)) {
    parsed.sessions = [];
    changed = true;
  }
  if (!Array.isArray(parsed.auditLogs)) {
    parsed.auditLogs = [];
    changed = true;
  }
  if (!Array.isArray(parsed.devRequests)) {
    parsed.devRequests = [];
    changed = true;
  }
  const hasDevYigit = (parsed.users || []).some(
    (u) => u.id === 'u-dev-yigit' || normalizeUsername(u.username) === 'dev-yigit'
  );
  if (!hasDevYigit) {
    parsed.users = parsed.users || [];
    parsed.users.unshift(buildDevYigitUser());
    changed = true;
  }
  return changed;
}

const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');

const storage = createStorage({ dataDir, buildDefaultDB, onNormalizeDB });
const readDB = () => storage.readDB();
const writeDB = (data) => storage.writeDB(data);

function getSessionSecret(db) {
  return process.env.SESSION_SECRET || (db && db.meta && db.meta.sessionSecret) || 'aysa-fallback-secret-change-in-env';
}

function signToken(user, sid, db) {
  const secret = getSessionSecret(db);
  const payloadObj = {
    uid: user.id,
    ver: user.tokenVersion || 1,
    sid,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token, db) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;

  const secret = getSessionSecret(db);
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload.uid || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function sanitizeUser(u, includeAdminFields = false) {
  if (!u) return null;
  const base = {
    id: u.id,
    name: u.name,
    role: u.role,
    phone: u.phone || '',
    avatar: u.avatar || getInitials(u.name),
    isAdmin: !!u.isAdmin,
    isSuperAdmin: !!u.isSuperAdmin,
    active: u.active !== false
  };
  if (includeAdminFields) {
    base.username = u.username;
    base.createdAt = u.createdAt || null;
  }
  return base;
}

function appendAuditLog(db, { user, username, action, detail, ip, device }) {
  db.auditLogs = db.auditLogs || [];
  db.auditLogs.unshift({
    id: 'log-' + Date.now() + '-' + Math.round(Math.random() * 1e3),
    time: new Date().toISOString(),
    userId: user ? user.id : null,
    userName: user ? user.name : (username || 'Anonim'),
    username: user ? user.username : (username || ''),
    action,
    detail: detail || '',
    ip: ip || '',
    device: device || ''
  });
  if (db.auditLogs.length > 150) {
    db.auditLogs = db.auditLogs.slice(0, 150);
  }
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && req.query.token) {
    return String(req.query.token).trim();
  }
  return null;
}

// Track last DB persist time per session to avoid unnecessary DB writes on frequent reads
const lastSessionPersistAt = new Map();

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const db = readDB();
  const payload = verifyToken(token, db);
  if (!payload) {
    return res.status(401).json({ error: 'Oturum süresi doldu veya giriş yapılmadı. Lütfen giriş yapın.' });
  }
  const user = (db.users || []).find((u) => u.id === payload.uid);
  if (!user || user.active === false) {
    return res.status(401).json({ error: 'Hesabınız pasif durumda veya bulunamadı.' });
  }
  if ((user.tokenVersion || 1) !== (payload.ver || 1)) {
    return res.status(401).json({ error: 'Şifreniz değiştirildi, lütfen tekrar giriş yapın.' });
  }

  // Verify active session not revoked by dev-yigit
  db.sessions = db.sessions || [];
  const session = payload.sid ? db.sessions.find((s) => s.sid === payload.sid) : null;
  if (payload.sid && !session) {
    return res.status(401).json({ error: 'Oturumunuz yönetici tarafından sonlandırıldı.' });
  }

  // Maintenance mode blocks non-superadmin users
  if (db.systemConfig && db.systemConfig.maintenanceMode && !user.isSuperAdmin) {
    return res.status(503).json({
      maintenance: true,
      error: 'Sistem şu anda bakım çalışması nedeniyle geçici olarak kapalıdır.'
    });
  }

  if (session) {
    session.lastSeenAt = new Date().toISOString();
    session.lastAction = `${req.method} ${req.path}`;
    session.ip = getClientIp(req);
    session.device = parseUserAgent(req.headers['user-agent']);

    const lastWrite = lastSessionPersistAt.get(session.sid) || 0;
    if (Date.now() - lastWrite > 60 * 1000) {
      lastSessionPersistAt.set(session.sid, Date.now());
      Promise.resolve(writeDB(db)).catch(() => {});
    }
  }

  req.user = user;
  req.sessionId = payload.sid || null;
  req.db = db;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || (!req.user.isAdmin && !req.user.isSuperAdmin)) {
    return res.status(403).json({ error: 'Bu işlem için yönetici (Admin) yetkisi gereklidir.' });
  }
  next();
}

function requireSuperAdmin(req, res, next) {
  if (!req.user || !req.user.isSuperAdmin) {
    return res.status(403).json({ error: 'Bu alan sadece Sistem Geliştiricisi (dev-yigit) yetkisine açıktır.' });
  }
  next();
}

// Login Rate Limiter
const loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > windowMs) return { allowed: true };
  if (entry.count >= 15) {
    return { allowed: false, retryMinutes: Math.ceil((windowMs - (now - entry.firstAt)) / 60000) };
  }
  return { allowed: true };
}
function recordFailedLogin(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > windowMs) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}
function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

// --- IMAGE UPLOAD & PROCESSOR ---
const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

async function processPhotosArray(photos) {
  if (!Array.isArray(photos)) return [];
  const results = [];
  for (const p of photos) {
    if (typeof p === 'string' && p.startsWith('data:image/')) {
      try {
        const matches = p.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/i);
        if (matches) {
          const rawExt = matches[1].toLowerCase();
          const ext = rawExt === 'png' ? '.png' : rawExt === 'webp' ? '.webp' : rawExt === 'gif' ? '.gif' : '.jpg';
          const mime = rawExt === 'png' ? 'image/png' : rawExt === 'webp' ? 'image/webp' : rawExt === 'gif' ? 'image/gif' : 'image/jpeg';
          const buffer = Buffer.from(matches[2], 'base64');
          if (buffer.length <= 15 * 1024 * 1024) {
            const fileName = 'aysa_' + Date.now() + '_' + Math.round(Math.random() * 1e5) + ext;
            const savedUrl = await storage.saveUploadFile(fileName, mime, buffer);
            results.push(savedUrl);
          }
        }
      } catch (err) {
        console.error('Base64 photo save error:', err);
      }
    } else if (typeof p === 'string' && (p.startsWith('/uploads/') || p.startsWith('https://') || p.startsWith('http://'))) {
      results.push(p);
    }
  }
  return results;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.has((file.mimetype || '').toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Sadece JPG, PNG, WEBP veya GIF formatında fotoğraf yüklenebilir.'));
    }
  }
});

app.get('/uploads/:filename', async (req, res) => {
  try {
    const file = await storage.getUploadFile(req.params.filename);
    if (!file) return res.status(404).send('Fotoğraf bulunamadı');
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    if (file.localPath) return res.sendFile(file.localPath);
    res.setHeader('Content-Type', file.mime || 'image/jpeg');
    return res.send(file.buffer);
  } catch (err) {
    console.error('Serve upload error:', err);
    return res.status(500).send('Fotoğraf yüklenemedi');
  }
});

// --- BACKUP ENGINE ---
async function createBackupBundle(db) {
  const uploadedFiles = await storage.listAllUploadsForBackup();
  return {
    exportedAt: new Date().toISOString(),
    app: 'AYSA Gayrimenkul Portföy Havuzu',
    version: 3,
    database: {
      meta: db.meta,
      systemConfig: db.systemConfig,
      users: db.users,
      notifications: db.notifications,
      listings: db.listings,
      demands: db.demands
    },
    uploads: uploadedFiles
  };
}

async function pushBackupToGitHub(bundleJsonStr, fileName) {
  const token = process.env.GITHUB_BACKUP_TOKEN;
  const repo = process.env.GITHUB_BACKUP_REPO;
  if (!token || !repo) return { pushed: false, reason: 'not_configured' };

  try {
    const apiPath = `https://api.github.com/repos/${repo}/contents/backups/${fileName}`;
    const contentB64 = Buffer.from(bundleJsonStr, 'utf8').toString('base64');

    let sha = undefined;
    const checkRes = await fetch(apiPath, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'aysa-backup-bot'
      }
    });
    if (checkRes.ok) {
      const existing = await checkRes.json();
      sha = existing.sha;
    }

    const putRes = await fetch(apiPath, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'aysa-backup-bot'
      },
      body: JSON.stringify({
        message: `chore: weekly automated backup (${fileName})`,
        content: contentB64,
        sha
      })
    });

    if (!putRes.ok) return { pushed: false, reason: `http_${putRes.status}` };
    return { pushed: true };
  } catch (err) {
    return { pushed: false, reason: err.message };
  }
}

async function runBackupSnapshot(prefix = 'weekly') {
  const db = readDB();
  const bundle = await createBackupBundle(db);
  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `${prefix}-backup-${dateTag}.json`;

  const { sizeBytes, jsonStr } = await storage.saveBackupSnapshotToStore(fileName, bundle);
  db.meta = db.meta || {};
  db.meta.lastWeeklyBackupAt = new Date().toISOString();
  await writeDB(db);

  const ghResult = await pushBackupToGitHub(jsonStr, fileName);
  return { fileName, sizeBytes, github: ghResult };
}

async function runWeeklyBackupIfDue() {
  try {
    const db = readDB();
    const last = db.meta && db.meta.lastWeeklyBackupAt ? new Date(db.meta.lastWeeklyBackupAt).getTime() : 0;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    if (!last || Date.now() - last >= sevenDaysMs) {
      await runBackupSnapshot('weekly');
    }
  } catch (err) {
    console.error('Weekly backup check error:', err);
  }
}

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(interfaces)) {
    const lowerName = name.toLowerCase();
    const isVirtual = lowerName.includes('vethernet') || lowerName.includes('virtual') || lowerName.includes('wsl');
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        if (net.address.startsWith('169.254.')) continue;
        if (net.address.startsWith('192.168.')) return net.address;
        if (net.address.startsWith('10.')) return net.address;
        if (!isVirtual) candidates.push(net.address);
      }
    }
  }
  return candidates.length > 0 ? candidates[0] : 'localhost';
}

function getPublicBaseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const isCloudHost = host && !host.includes('localhost') && !host.includes('127.0.0.1');
  return process.env.RENDER_EXTERNAL_URL || (isCloudHost ? `${protocol}://${host}` : `http://${getLocalIP()}:${PORT}`);
}

function parseRoomsList(val) {
  let rawList = [];
  if (Array.isArray(val)) {
    rawList = val;
  } else if (typeof val === 'string') {
    rawList = val.split(',');
  }
  const cleaned = rawList
    .map((x) => String(x || '').trim())
    .filter((x) => x && x !== '-' && trNormalize(x) !== 'fark etmez' && trNormalize(x) !== 'belirtilmedi');
  return [...new Set(cleaned)];
}

function calculateMatches(listings, demands) {
  const matches = [];
  demands.forEach((demand) => {
    const dRooms = parseRoomsList(demand.roomsList || demand.rooms);
    const matchedListings = listings.filter((item) => {
      if (demand.type && item.type) {
        const dType = trNormalize(demand.type);
        const iType = trNormalize(item.type);
        if (dType === 'arsa' && (iType === 'arsa' || iType === 'tarla')) {
          // match
        } else if (dType !== iType && !iType.includes(dType)) {
          return false;
        }
      }
      if (demand.status && trNormalize(item.status) !== trNormalize(demand.status)) return false;

      if (dRooms.length > 0) {
        const iRooms = parseRoomsList(item.roomsList || item.rooms);
        if (iRooms.length > 0) {
          const hasRoomMatch = dRooms.some((dr) => iRooms.some((ir) => trNormalize(dr) === trNormalize(ir)));
          if (!hasRoomMatch) return false;
        }
      }

      if (demand.district) {
        const itemLocation = trNormalize(`${item.city || ''} ${item.district || ''} ${item.neighborhood || ''}`);
        const demandLoc = trNormalize(demand.district);
        if (demandLoc && !itemLocation.includes(demandLoc) && !demandLoc.includes(trNormalize(item.district || ''))) {
          return false;
        }
      }
      if (demand.budgetMax && demand.budgetMax > 0 && item.price > demand.budgetMax * 1.2) return false;
      if (demand.budgetMin && demand.budgetMin > 0 && item.price < demand.budgetMin * 0.4) return false;
      return true;
    });

    if (matchedListings.length > 0) {
      matches.push({
        demandId: demand.id,
        demandClient: demand.clientName,
        demandDistrict: demand.district,
        demandConsultant: demand.consultantName,
        demandNotes: demand.notes,
        matchedCount: matchedListings.length,
        matchedListings: matchedListings.map((l) => ({
          id: l.id,
          title: l.title,
          price: l.price,
          consultantName: l.consultantName,
          photo: (l.photos && l.photos[0]) || null,
          district: l.district,
          neighborhood: l.neighborhood,
          m2: l.m2,
          m2Net: l.m2Net || 0,
          m2Brut: l.m2Brut || 0,
          type: l.type
        }))
      });
    }
  });
  return matches;
}

// ===================================================
// PUBLIC ENDPOINTS
// ===================================================

app.get('/ping', (req, res) => {
  res.status(200).send('ok');
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    storage: storage.isPostgresActive() ? 'postgres' : 'local',
    cloudinary: storage.isCloudinaryActive(),
    time: new Date().toISOString()
  });
});

app.get('/api/config/public', (req, res) => {
  const db = readDB();
  const cfg = db.systemConfig || buildDefaultSystemConfig();
  res.json({
    siteTitle: cfg.siteTitle || 'AYSA GAYRİMENKUL',
    siteSubtitle: cfg.siteSubtitle || 'Ofis Portföy Havuzu',
    primaryColor: cfg.primaryColor || '#1b75bb',
    maintenanceMode: !!cfg.maintenanceMode,
    watermarkEnabled: cfg.watermarkEnabled !== false,
    clientShareEnabled: cfg.clientShareEnabled !== false,
    showLiveClock: !!cfg.showLiveClock,
    globalBannerText: cfg.globalBannerText || '',
    customHeaderHtml: cfg.customHeaderHtml || '',
    customCss: cfg.customCss || ''
  });
});

app.get('/api/info', (req, res) => {
  const localIP = getLocalIP();
  const isRender = process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL;
  res.json({
    appName: 'AYSA Gayrimenkul Portföy Havuzu',
    port: PORT,
    localUrl: `http://localhost:${PORT}`,
    networkUrl: getPublicBaseUrl(req),
    isRender,
    localIP
  });
});

app.post('/api/auth/login', async (req, res) => {
  const clientIp = getClientIp(req);
  const device = parseUserAgent(req.headers['user-agent']);
  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `Çok fazla hatalı giriş denemesi. Lütfen ${rate.retryMinutes} dakika sonra tekrar deneyin.`
    });
  }

  const rawUsername = req.body && req.body.username;
  const rawPassword = req.body && req.body.password;
  if (!rawUsername || !rawPassword) {
    return res.status(400).json({ success: false, error: 'Kullanıcı adı ve şifre zorunludur.' });
  }

  const db = readDB();
  const normUser = normalizeUsername(rawUsername);
  const user = (db.users || []).find((u) => normalizeUsername(u.username) === normUser);

  if (!user || !verifyPassword(String(rawPassword), user.passwordHash)) {
    recordFailedLogin(clientIp);
    appendAuditLog(db, {
      user: null,
      username: rawUsername,
      action: 'Hatalı Giriş Denemesi',
      detail: `Kullanıcı adı: ${rawUsername}`,
      ip: clientIp,
      device
    });
    await writeDB(db);
    return res.status(401).json({ success: false, error: 'Kullanıcı adı veya şifre hatalı.' });
  }

  if (user.active === false) {
    return res.status(403).json({
      success: false,
      error: 'Hesabınız yönetici tarafından pasife alınmıştır. Lütfen Murat Özcan ile iletişime geçin.'
    });
  }

  if (db.systemConfig && db.systemConfig.maintenanceMode && !user.isSuperAdmin) {
    return res.status(503).json({
      success: false,
      maintenance: true,
      error: 'Sistem şu anda bakım çalışması nedeniyle geçici olarak kapalıdır.'
    });
  }

  clearLoginFailures(clientIp);

  // Record active session & device
  const sid = 'ses-' + crypto.randomBytes(8).toString('hex');
  const nowIso = new Date().toISOString();
  db.sessions = db.sessions || [];
  db.sessions.unshift({
    sid,
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    isAdmin: !!user.isAdmin,
    isSuperAdmin: !!user.isSuperAdmin,
    ip: clientIp,
    device,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
    loggedInAt: nowIso,
    lastSeenAt: nowIso,
    lastAction: 'Giriş Yaptı'
  });
  if (db.sessions.length > 60) {
    db.sessions = db.sessions.slice(0, 60);
  }
  lastSessionPersistAt.set(sid, Date.now());

  appendAuditLog(db, {
    user,
    action: 'Giriş Yaptı',
    detail: `${device}`,
    ip: clientIp,
    device
  });
  await writeDB(db);

  const token = signToken(user, sid, db);
  res.json({
    success: true,
    token,
    user: sanitizeUser(user, user.isAdmin || user.isSuperAdmin)
  });
});

app.get('/api/public/listing/:id', (req, res) => {
  const db = readDB();
  if (db.systemConfig && db.systemConfig.clientShareEnabled === false) {
    return res.status(403).json({ error: 'Müşteri sunum linkleri geçici olarak devre dışı bırakılmıştır.' });
  }
  const item = (db.listings || []).find((l) => l.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'İlan bulunamadı veya yayından kaldırıldı.' });

  res.json({
    id: item.id,
    title: item.title,
    type: item.type,
    status: item.status,
    price: item.price,
    m2: item.m2,
    m2Net: item.m2Net || 0,
    m2Brut: item.m2Brut || 0,
    rooms: item.rooms || '-',
    roomsList: parseRoomsList(item.roomsList || item.rooms),
    floor: item.floor || '-',
    city: item.city || 'Balıkesir',
    district: item.district || 'Altıeylül',
    neighborhood: item.neighborhood || '',
    ada: item.ada || '',
    parsel: item.parsel || '',
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    parcelPolygon: item.parcelPolygon || null,
    tkgmInfo: item.tkgmInfo || null,
    consultantName: item.consultantName || 'AYSA Danışmanı',
    consultantPhone: item.consultantPhone || '',
    photos: Array.isArray(item.photos) ? item.photos : [],
    createdAt: item.createdAt,
    isClientView: true
  });
});

app.get('/api/cron/backup', async (req, res) => {
  const secret = process.env.BACKUP_SECRET;
  const provided = req.headers['x-backup-secret'] || req.query.secret;
  if (!secret || provided !== secret) {
    return res.status(403).json({ error: 'Yetkisiz erişim' });
  }
  const result = await runBackupSnapshot('cron');
  if (req.query.download === '1') {
    const db = readDB();
    const bundle = await createBackupBundle(db);
    res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    return res.json(bundle);
  }
  res.json({ success: true, ...result });
});

// ===================================================
// AUTHENTICATED ENDPOINTS
// ===================================================

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user, req.user.isAdmin || req.user.isSuperAdmin) });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  const db = req.db;
  if (req.sessionId) {
    db.sessions = (db.sessions || []).filter((s) => s.sid !== req.sessionId);
    appendAuditLog(db, {
      user: req.user,
      action: 'Çıkış Yaptı',
      detail: '',
      ip: getClientIp(req),
      device: parseUserAgent(req.headers['user-agent'])
    });
    await writeDB(db);
  }
  res.json({ success: true });
});

app.get('/api/users', requireAuth, (req, res) => {
  const users = req.db.users || [];
  if (req.user.isSuperAdmin) {
    return res.json(users.map((u) => sanitizeUser(u, true)));
  }
  if (req.user.isAdmin) {
    return res.json(users.filter((u) => !u.isSuperAdmin).map((u) => sanitizeUser(u, true)));
  }
  return res.json(users.filter((u) => u.active !== false && !u.isSuperAdmin).map((u) => sanitizeUser(u, false)));
});

app.post('/api/users', requireAuth, requireAdmin, async (req, res) => {
  const { name, username, password, role, phone, isAdmin } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Ad Soyad zorunludur.' });
  const cleanUsername = normalizeUsername(username);
  if (!cleanUsername) return res.status(400).json({ error: 'Kullanıcı adı (ID) zorunludur.' });
  if (!password || String(password).length < 3) {
    return res.status(400).json({ error: 'Şifre en az 3 karakter olmalıdır.' });
  }

  const db = req.db;
  if ((db.users || []).some((u) => normalizeUsername(u.username) === cleanUsername)) {
    return res.status(400).json({ error: `"${cleanUsername}" kullanıcı adı zaten kullanılıyor.` });
  }

  const newUser = {
    id: 'u' + Date.now(),
    username: cleanUsername,
    passwordHash: hashPassword(String(password)),
    name: name.trim(),
    role: role && role.trim() ? role.trim() : isAdmin ? 'Yönetici (Admin)' : 'Gayrimenkul Danışmanı',
    phone: phone ? phone.trim() : '',
    avatar: getInitials(name.trim()),
    isAdmin: !!isAdmin,
    isSuperAdmin: false,
    active: true,
    tokenVersion: 1,
    createdAt: new Date().toISOString()
  };

  db.users.push(newUser);
  appendAuditLog(db, {
    user: req.user,
    action: 'Kullanıcı Oluşturuldu',
    detail: `${newUser.name} (${newUser.username})`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.status(201).json(sanitizeUser(newUser, true));
});

app.put('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const db = req.db;
  const idx = (db.users || []).findIndex((u) => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });

  const target = db.users[idx];
  if (target.isSuperAdmin && !req.user.isSuperAdmin) {
    return res.status(403).json({ error: 'Sistem Geliştiricisi hesabı düzenlenemez!' });
  }

  const { name, username, password, role, phone, active, isAdmin } = req.body;

  if (username !== undefined) {
    const cleanUsername = normalizeUsername(username);
    if (!cleanUsername) return res.status(400).json({ error: 'Kullanıcı adı boş olamaz.' });
    const conflict = db.users.find((u) => u.id !== target.id && normalizeUsername(u.username) === cleanUsername);
    if (conflict) return res.status(400).json({ error: `"${cleanUsername}" kullanıcı adı başka bir kişide kayıtlı.` });
    target.username = cleanUsername;
  }

  if (name !== undefined && name.trim()) {
    target.name = name.trim();
    target.avatar = getInitials(target.name);
  }
  if (role !== undefined && role.trim()) target.role = role.trim();
  if (phone !== undefined) target.phone = phone.trim();

  if (target.isSuperAdmin || target.id === 'u1' || target.username === 'muratozcan') {
    target.isAdmin = true;
    target.active = true;
  } else {
    if (active !== undefined) target.active = !!active;
    if (isAdmin !== undefined) target.isAdmin = !!isAdmin;
  }

  if (password && String(password).trim().length > 0) {
    if (String(password).trim().length < 3) {
      return res.status(400).json({ error: 'Yeni şifre en az 3 karakter olmalıdır.' });
    }
    target.passwordHash = hashPassword(String(password).trim());
    target.tokenVersion = (target.tokenVersion || 1) + 1;
    db.sessions = (db.sessions || []).filter((s) => s.userId !== target.id);
  }

  if (target.active === false) {
    db.sessions = (db.sessions || []).filter((s) => s.userId !== target.id);
  }

  db.users[idx] = target;
  appendAuditLog(db, {
    user: req.user,
    action: 'Kullanıcı Güncellendi',
    detail: `${target.name} (${target.username})`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json(sanitizeUser(target, true));
});

app.delete('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const db = req.db;
  const user = (db.users || []).find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  if (user.isSuperAdmin || user.id === 'u1' || user.username === 'muratozcan' || user.id === req.user.id) {
    return res.status(400).json({ error: 'Ana yönetici, geliştirici veya aktif hesap silinemez!' });
  }

  db.users = db.users.filter((u) => u.id !== req.params.id);
  db.sessions = (db.sessions || []).filter((s) => s.userId !== req.params.id);
  appendAuditLog(db, {
    user: req.user,
    action: 'Kullanıcı Silindi',
    detail: `${user.name} (${user.username})`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true, message: 'Kullanıcı silindi.' });
});

app.get('/api/notifications', requireAuth, (req, res) => {
  res.json(req.db.notifications || []);
});

app.post('/api/notifications', requireAuth, requireAdmin, async (req, res) => {
  const { title, message } = req.body;
  if (!title || !title.trim() || !message || !message.trim()) {
    return res.status(400).json({ error: 'Başlık ve mesaj zorunludur.' });
  }

  const db = req.db;
  const newNotif = {
    id: 'notif-' + Date.now(),
    sender: `${req.user.name} (Yönetici)`,
    title: title.trim(),
    message: message.trim(),
    createdAt: new Date().toISOString()
  };

  db.notifications = db.notifications || [];
  db.notifications.unshift(newNotif);
  if (db.notifications.length > 30) db.notifications = db.notifications.slice(0, 30);
  await writeDB(db);
  res.status(201).json(newNotif);
});

app.delete('/api/notifications/:id', requireAuth, requireAdmin, async (req, res) => {
  const db = req.db;
  db.notifications = (db.notifications || []).filter((n) => n.id !== req.params.id);
  await writeDB(db);
  res.json({ success: true });
});

app.get('/api/listings', requireAuth, (req, res) => {
  let list = [...(req.db.listings || [])];
  const {
    search,
    type,
    status,
    district,
    neighborhood,
    consultantId,
    minPrice,
    maxPrice,
    minM2,
    maxM2,
    rooms,
    onlyWithPhoto,
    onlyWithMap,
    sort
  } = req.query;

  if (search) {
    const q = trNormalize(search);
    list = list.filter(
      (item) =>
        trNormalize(item.title).includes(q) ||
        trNormalize(item.district).includes(q) ||
        trNormalize(item.neighborhood).includes(q) ||
        String(item.ada || '').includes(search.trim()) ||
        String(item.parsel || '').includes(search.trim()) ||
        trNormalize(item.consultantName).includes(q) ||
        trNormalize(item.createdByName).includes(q) ||
        trNormalize(item.internalNotes).includes(q) ||
        trNormalize(item.type).includes(q)
    );
  }

  if (type && type !== 'all') list = list.filter((item) => trNormalize(item.type) === trNormalize(type));
  if (status && status !== 'all') list = list.filter((item) => trNormalize(item.status) === trNormalize(status));
  if (district && district !== 'all') {
    const dNorm = trNormalize(district);
    list = list.filter((item) => trNormalize(item.district).includes(dNorm));
  }
  if (neighborhood) {
    const nNorm = trNormalize(neighborhood);
    list = list.filter((item) => trNormalize(item.neighborhood).includes(nNorm));
  }
  if (consultantId && consultantId !== 'all') {
    list = list.filter((item) => item.consultantId === consultantId || item.createdByUserId === consultantId);
  }
  if (minPrice) list = list.filter((item) => (Number(item.price) || 0) >= Number(minPrice));
  if (maxPrice) list = list.filter((item) => (Number(item.price) || 0) <= Number(maxPrice));

  if (minM2) {
    list = list.filter((item) => (Number(item.m2Brut || item.m2Net || item.m2) || 0) >= Number(minM2));
  }
  if (maxM2) {
    list = list.filter((item) => (Number(item.m2Net || item.m2Brut || item.m2) || 0) <= Number(maxM2));
  }

  if (rooms && rooms !== 'all') {
    const wantedRooms = parseRoomsList(rooms);
    if (wantedRooms.length > 0) {
      list = list.filter((item) => {
        const itemRooms = parseRoomsList(item.roomsList || item.rooms);
        return wantedRooms.some((wr) => itemRooms.some((ir) => trNormalize(wr) === trNormalize(ir)));
      });
    }
  }

  if (onlyWithPhoto === '1' || onlyWithPhoto === 'true') {
    list = list.filter((item) => Array.isArray(item.photos) && item.photos.length > 0);
  }
  if (onlyWithMap === '1' || onlyWithMap === 'true') {
    list = list.filter(
      (item) =>
        (item.lat !== null && item.lat !== undefined && item.lng !== null && item.lng !== undefined) ||
        (Array.isArray(item.parcelPolygon) && item.parcelPolygon.length > 0)
    );
  }

  if (sort === 'price_asc') list.sort((a, b) => a.price - b.price);
  else if (sort === 'price_desc') list.sort((a, b) => b.price - a.price);
  else if (sort === 'm2_desc') list.sort((a, b) => (b.m2Brut || b.m2Net || b.m2 || 0) - (a.m2Brut || a.m2Net || a.m2 || 0));
  else if (sort === 'm2_asc') list.sort((a, b) => (a.m2Brut || a.m2Net || a.m2 || 0) - (b.m2Brut || b.m2Net || b.m2 || 0));
  else list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  res.json(list);
});

app.get('/api/listings/:id', requireAuth, (req, res) => {
  const item = (req.db.listings || []).find((l) => l.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'İlan bulunamadı' });
  res.json(item);
});

app.get('/api/listings/:id/qr', requireAuth, async (req, res) => {
  const item = (req.db.listings || []).find((l) => l.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'İlan bulunamadı' });
  const clientUrl = `${getPublicBaseUrl(req)}/?listing=${item.id}&client=1`;
  try {
    const qrData = await QRCode.toDataURL(clientUrl, {
      margin: 2,
      width: 320,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    res.json({
      success: true,
      clientUrl,
      qrData,
      title: item.title,
      price: item.price,
      consultantName: item.consultantName,
      consultantPhone: item.consultantPhone
    });
  } catch (err) {
    res.status(500).json({ error: 'QR kod oluşturulamadı' });
  }
});

app.post('/api/listings', requireAuth, async (req, res) => {
  const db = req.db;
  const processedPhotos = await processPhotosArray(req.body.photos);

  let assignedUser = req.user;
  if ((req.user.isAdmin || req.user.isSuperAdmin) && req.body.consultantId) {
    const found = (db.users || []).find((u) => u.id === req.body.consultantId);
    if (found) assignedUser = found;
  }

  const maxSira = (db.listings || []).reduce((max, l) => Math.max(max, Number(l.sira) || 0), 0);
  const roomsList = parseRoomsList(req.body.roomsList !== undefined ? req.body.roomsList : req.body.rooms);
  const m2Net = Number(req.body.m2Net) || 0;
  const m2Brut = Number(req.body.m2Brut) || 0;
  const mainM2 = Number(req.body.m2) || m2Brut || m2Net || 0;
  const lat = req.body.lat !== undefined && req.body.lat !== null && req.body.lat !== '' ? Number(req.body.lat) : null;
  const lng = req.body.lng !== undefined && req.body.lng !== null && req.body.lng !== '' ? Number(req.body.lng) : null;

  const newListing = {
    id: 'lst-' + Date.now(),
    sira: maxSira + 1,
    title: (req.body.title || 'Yeni Portföy').trim(),
    type: req.body.type || 'Konut',
    status: req.body.status || 'Satılık',
    price: Number(req.body.price) || 0,
    m2: mainM2,
    m2Net,
    m2Brut,
    roomsList,
    rooms: roomsList.length > 0 ? roomsList.join(', ') : (req.body.rooms || '-'),
    floor: req.body.floor || '-',
    city: req.body.city || 'Balıkesir',
    district: (req.body.district || 'Altıeylül').trim(),
    neighborhood: (req.body.neighborhood || '').trim(),
    ada: (req.body.ada || '').trim(),
    parsel: (req.body.parsel || '').trim(),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    parcelPolygon: Array.isArray(req.body.parcelPolygon) ? req.body.parcelPolygon : null,
    tkgmInfo: req.body.tkgmInfo && typeof req.body.tkgmInfo === 'object' ? req.body.tkgmInfo : null,
    consultantId: assignedUser.id,
    consultantName: assignedUser.name,
    consultantPhone: assignedUser.phone || '',
    createdByUserId: req.user.id,
    createdByUsername: req.user.username,
    createdByName: req.user.name,
    features: Array.isArray(req.body.features) ? req.body.features : [],
    internalNotes: (req.body.internalNotes || '').trim(),
    photos: processedPhotos,
    createdAt: new Date().toISOString()
  };

  db.listings.unshift(newListing);
  appendAuditLog(db, {
    user: req.user,
    action: 'İlan Eklendi',
    detail: newListing.title,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.status(201).json(newListing);
});

app.put('/api/listings/:id', requireAuth, async (req, res) => {
  const db = req.db;
  const idx = (db.listings || []).findIndex((l) => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'İlan bulunamadı' });

  const existing = db.listings[idx];
  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !req.user.isSuperAdmin && !isOwner) {
    return res.status(403).json({ error: 'Bu ilanı sadece ekleyen danışman veya yönetici düzenleyebilir.' });
  }

  const updateData = { ...req.body };
  delete updateData.id;
  delete updateData.createdAt;
  delete updateData.createdByUserId;
  delete updateData.createdByUsername;
  delete updateData.createdByName;

  if (updateData.photos !== undefined) updateData.photos = await processPhotosArray(updateData.photos);
  if (updateData.price !== undefined) updateData.price = Number(updateData.price) || 0;
  if (updateData.m2Net !== undefined) updateData.m2Net = Number(updateData.m2Net) || 0;
  if (updateData.m2Brut !== undefined) updateData.m2Brut = Number(updateData.m2Brut) || 0;
  if (updateData.m2 !== undefined) {
    updateData.m2 = Number(updateData.m2) || updateData.m2Brut || updateData.m2Net || 0;
  } else if (updateData.m2Brut !== undefined || updateData.m2Net !== undefined) {
    updateData.m2 = updateData.m2Brut || updateData.m2Net || existing.m2 || 0;
  }
  if (updateData.roomsList !== undefined || updateData.rooms !== undefined) {
    const rList = parseRoomsList(updateData.roomsList !== undefined ? updateData.roomsList : updateData.rooms);
    updateData.roomsList = rList;
    updateData.rooms = rList.length > 0 ? rList.join(', ') : '-';
  }
  if (updateData.lat !== undefined) {
    const nLat = updateData.lat === null || updateData.lat === '' ? null : Number(updateData.lat);
    updateData.lat = Number.isFinite(nLat) ? nLat : null;
  }
  if (updateData.lng !== undefined) {
    const nLng = updateData.lng === null || updateData.lng === '' ? null : Number(updateData.lng);
    updateData.lng = Number.isFinite(nLng) ? nLng : null;
  }

  if ((req.user.isAdmin || req.user.isSuperAdmin) && updateData.consultantId) {
    const found = (db.users || []).find((u) => u.id === updateData.consultantId);
    if (found) {
      updateData.consultantName = found.name;
      updateData.consultantPhone = found.phone || '';
    }
  } else {
    delete updateData.consultantId;
    delete updateData.consultantName;
    delete updateData.consultantPhone;
  }

  db.listings[idx] = {
    ...existing,
    ...updateData,
    updatedAt: new Date().toISOString(),
    updatedByName: req.user.name
  };
  appendAuditLog(db, {
    user: req.user,
    action: 'İlan Güncellendi',
    detail: db.listings[idx].title,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json(db.listings[idx]);
});

app.delete('/api/listings/:id', requireAuth, async (req, res) => {
  const db = req.db;
  const existing = (db.listings || []).find((l) => l.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'İlan bulunamadı' });

  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !req.user.isSuperAdmin && !isOwner) {
    return res.status(403).json({ error: 'İlanı sadece ekleyen danışman veya yönetici silebilir.' });
  }

  db.listings = db.listings.filter((l) => l.id !== req.params.id);
  appendAuditLog(db, {
    user: req.user,
    action: 'İlan Silindi',
    detail: existing.title,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true, message: 'İlan silindi.' });
});

app.get('/api/demands', requireAuth, (req, res) => {
  const list = [...(req.db.demands || [])].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  res.json(list);
});

app.post('/api/demands', requireAuth, async (req, res) => {
  const db = req.db;
  let assignedUser = req.user;
  if ((req.user.isAdmin || req.user.isSuperAdmin) && req.body.consultantId) {
    const found = (db.users || []).find((u) => u.id === req.body.consultantId);
    if (found) assignedUser = found;
  }

  const maxSira = (db.demands || []).reduce((max, d) => Math.max(max, Number(d.sira) || 0), 0);
  const dRoomsList = parseRoomsList(req.body.roomsList !== undefined ? req.body.roomsList : req.body.rooms);

  const newDemand = {
    id: 'dmd-' + Date.now(),
    sira: maxSira + 1,
    clientName: (req.body.clientName || 'İsimsiz Müşteri').trim(),
    clientPhone: (req.body.clientPhone || '').trim(),
    type: req.body.type || 'Arsa',
    status: req.body.status || 'Satılık',
    district: (req.body.district || 'Altıeylül').trim(),
    roomsList: dRoomsList,
    rooms: dRoomsList.length > 0 ? dRoomsList.join(', ') : '-',
    budgetMin: Number(req.body.budgetMin) || 0,
    budgetMax: Number(req.body.budgetMax) || 0,
    consultantId: assignedUser.id,
    consultantName: assignedUser.name,
    createdByUserId: req.user.id,
    createdByUsername: req.user.username,
    createdByName: req.user.name,
    notes: (req.body.notes || '').trim(),
    createdAt: new Date().toISOString()
  };

  db.demands.unshift(newDemand);
  await writeDB(db);
  res.status(201).json(newDemand);
});

app.put('/api/demands/:id', requireAuth, async (req, res) => {
  const db = req.db;
  const idx = (db.demands || []).findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Talep bulunamadı' });

  const existing = db.demands[idx];
  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !req.user.isSuperAdmin && !isOwner) {
    return res.status(403).json({ error: 'Bu talebi sadece ekleyen danışman veya yönetici düzenleyebilir.' });
  }

  const updateData = { ...req.body };
  delete updateData.id;
  delete updateData.createdAt;
  delete updateData.createdByUserId;
  delete updateData.createdByUsername;
  delete updateData.createdByName;

  if (updateData.budgetMin !== undefined) updateData.budgetMin = Number(updateData.budgetMin) || 0;
  if (updateData.budgetMax !== undefined) updateData.budgetMax = Number(updateData.budgetMax) || 0;
  if (updateData.roomsList !== undefined || updateData.rooms !== undefined) {
    const rList = parseRoomsList(updateData.roomsList !== undefined ? updateData.roomsList : updateData.rooms);
    updateData.roomsList = rList;
    updateData.rooms = rList.length > 0 ? rList.join(', ') : '-';
  }

  if ((req.user.isAdmin || req.user.isSuperAdmin) && updateData.consultantId) {
    const found = (db.users || []).find((u) => u.id === updateData.consultantId);
    if (found) updateData.consultantName = found.name;
  } else {
    delete updateData.consultantId;
    delete updateData.consultantName;
  }

  db.demands[idx] = { ...existing, ...updateData, updatedAt: new Date().toISOString() };
  await writeDB(db);
  res.json(db.demands[idx]);
});

app.delete('/api/demands/:id', requireAuth, async (req, res) => {
  const db = req.db;
  const existing = (db.demands || []).find((d) => d.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Talep bulunamadı' });

  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !req.user.isSuperAdmin && !isOwner) {
    return res.status(403).json({ error: 'Bu talebi sadece ekleyen danışman veya yönetici silebilir.' });
  }

  db.demands = db.demands.filter((d) => d.id !== req.params.id);
  await writeDB(db);
  res.json({ success: true, message: 'Talep silindi.' });
});

app.get('/api/matches', requireAuth, (req, res) => {
  res.json(calculateMatches(req.db.listings || [], req.db.demands || []));
});

app.get('/api/stats', requireAuth, (req, res) => {
  const db = req.db;
  const listings = db.listings || [];
  const demands = db.demands || [];
  const users = (db.users || []).filter((u) => req.user.isSuperAdmin || !u.isSuperAdmin);

  const totalValue = listings.reduce((sum, item) => sum + (item.price || 0), 0);
  const matches = calculateMatches(listings, demands);

  const consultantBreakdown = users.map((user) => {
    const userListings = listings.filter((l) => l.consultantId === user.id || l.createdByUserId === user.id);
    const userDemands = demands.filter((d) => d.consultantId === user.id || d.createdByUserId === user.id);
    return {
      userId: user.id,
      username: req.user.isAdmin || req.user.isSuperAdmin ? user.username : undefined,
      name: user.name,
      role: user.role,
      phone: user.phone || '',
      isAdmin: !!user.isAdmin,
      isSuperAdmin: !!user.isSuperAdmin,
      active: user.active !== false,
      listingCount: userListings.length,
      demandCount: userDemands.length,
      totalVolume: userListings.reduce((s, l) => s + (l.price || 0), 0)
    };
  });

  res.json({
    totalListings: listings.length,
    totalDemands: demands.length,
    totalMatches: matches.length,
    totalPortfolioValue: totalValue,
    consultantBreakdown
  });
});

app.post('/api/upload', requireAuth, async (req, res) => {
  if (req.body && req.body.images && Array.isArray(req.body.images)) {
    const urls = await processPhotosArray(req.body.images);
    return res.json({ urls });
  }

  upload.array('photos', 25)(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: 'Fotoğraf yüklenemedi: ' + (err.message || 'Dosya hatası') });
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Yüklenecek fotoğraf seçilmedi.' });
    }

    try {
      const fileUrls = [];
      for (const file of req.files) {
        let ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
        if (!ALLOWED_EXT.has(ext)) ext = '.jpg';
        const uniqueName = 'aysa_' + Date.now() + '_' + Math.round(Math.random() * 1e5) + ext;
        const savedUrl = await storage.saveUploadFile(uniqueName, file.mimetype || 'image/jpeg', file.buffer);
        fileUrls.push(savedUrl);
      }
      res.json({ urls: fileUrls });
    } catch (saveErr) {
      res.status(500).json({ error: 'Fotoğraflar kaydedilirken hata oluştu.' });
    }
  });
});

// ===================================================
// ADMIN BACKUP & RESTORE ENDPOINTS
// ===================================================

app.get('/api/admin/backup-status', requireAuth, requireAdmin, async (req, res) => {
  const isRender = process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL;
  const backupFiles = await storage.listBackupsFromStore();
  res.json({
    isRender,
    hasPostgres: storage.isPostgresActive(),
    hasCloudinary: storage.isCloudinaryActive(),
    hasPersistentDisk: !!process.env.DATA_DIR,
    hasGitHubBackup: !!(process.env.GITHUB_BACKUP_TOKEN && process.env.GITHUB_BACKUP_REPO),
    lastWeeklyBackupAt: (req.db.meta && req.db.meta.lastWeeklyBackupAt) || null,
    backupFiles
  });
});

app.get('/api/admin/backup-download', requireAuth, requireAdmin, async (req, res) => {
  const bundle = await createBackupBundle(req.db);
  const dateTag = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="aysa-tam-yedek-${dateTag}.json"`);
  res.send(JSON.stringify(bundle, null, 2));
});

app.post('/api/admin/backup-now', requireAuth, requireAdmin, async (req, res) => {
  const result = await runBackupSnapshot('manual');
  res.json({ success: true, ...result });
});

app.post('/api/admin/backup-restore', requireAuth, requireAdmin, async (req, res) => {
  const bundle = req.body;
  if (!bundle || !bundle.database || !Array.isArray(bundle.database.users) || !Array.isArray(bundle.database.listings)) {
    return res.status(400).json({ error: 'Geçersiz yedek dosyası formatı.' });
  }

  await storage.restoreUploadFiles(bundle.uploads);

  const restored = {
    meta: bundle.database.meta || { version: 3, sessionSecret: getSessionSecret(req.db), lastWeeklyBackupAt: new Date().toISOString() },
    systemConfig: bundle.database.systemConfig || req.db.systemConfig || buildDefaultSystemConfig(),
    users: bundle.database.users,
    sessions: req.db.sessions || [],
    auditLogs: req.db.auditLogs || [],
    devRequests: Array.isArray(bundle.database.devRequests) ? bundle.database.devRequests : (req.db.devRequests || []),
    notifications: Array.isArray(bundle.database.notifications) ? bundle.database.notifications : [],
    listings: bundle.database.listings,
    demands: Array.isArray(bundle.database.demands) ? bundle.database.demands : []
  };
  onNormalizeDB(restored);
  await writeDB(restored);
  res.json({
    success: true,
    listingsCount: restored.listings.length,
    demandsCount: restored.demands.length,
    usersCount: restored.users.length
  });
});

// ===================================================
// SUPER ADMIN / DEVELOPER CONSOLE ENDPOINTS (dev-yigit)
// ===================================================

app.get('/api/dev/overview', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const now = Date.now();
  const mem = process.memoryUsage();
  const dbBytes = Buffer.byteLength(JSON.stringify(db), 'utf8');

  const sessions = (db.sessions || []).map((s) => {
    const lastMs = new Date(s.lastSeenAt || s.loggedInAt).getTime();
    const ageMin = Math.floor((now - lastMs) / 60000);
    return {
      ...s,
      isCurrent: s.sid === req.sessionId,
      isOnline: ageMin <= 5,
      idleMinutes: ageMin
    };
  });

  res.json({
    system: {
      nodeVersion: process.version,
      platform: `${process.platform} (${process.arch})`,
      uptimeSeconds: Math.floor((now - START_TIME) / 1000),
      memoryRssMB: Math.round(mem.rss / 1024 / 1024),
      heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
      storageMode: storage.isPostgresActive() ? 'PostgreSQL (Kalıcı Bulut)' : 'Yerel Dosya Sistemi',
      cloudinaryActive: storage.isCloudinaryActive(),
      isRender: process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL,
      dbSizeKB: Math.round(dbBytes / 1024),
      counts: {
        users: (db.users || []).length,
        listings: (db.listings || []).length,
        demands: (db.demands || []).length,
        notifications: (db.notifications || []).length,
        activeSessions: sessions.length
      }
    },
    systemConfig: db.systemConfig || buildDefaultSystemConfig(),
    sessions,
    auditLogs: (db.auditLogs || []).slice(0, 80),
    devRequests: db.devRequests || [],
    hasGeminiKey: !!(process.env.GEMINI_API_KEY || (db.meta && db.meta.geminiApiKey)),
    geminiSource: process.env.GEMINI_API_KEY ? 'env' : ((db.meta && db.meta.geminiApiKey) ? 'panel' : 'none')
  });
});

app.post('/api/dev/sessions/:sid/revoke', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  if (req.params.sid === req.sessionId) {
    return res.status(400).json({ error: 'Kendi aktif geliştirici oturumunuzu buradan kapatamazsınız.' });
  }
  const target = (db.sessions || []).find((s) => s.sid === req.params.sid);
  db.sessions = (db.sessions || []).filter((s) => s.sid !== req.params.sid);
  appendAuditLog(db, {
    user: req.user,
    action: 'Oturum Sonlandırıldı',
    detail: target ? `${target.name} (${target.device})` : req.params.sid,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true });
});

app.post('/api/dev/sessions/revoke-all', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const before = (db.sessions || []).length;
  db.sessions = (db.sessions || []).filter((s) => s.sid === req.sessionId);
  appendAuditLog(db, {
    user: req.user,
    action: 'Tüm Oturumlar Kapatıldı',
    detail: `${Math.max(0, before - db.sessions.length)} cihaz çıkarıldı`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true, revokedCount: Math.max(0, before - db.sessions.length) });
});

app.put('/api/dev/config', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const cur = db.systemConfig || buildDefaultSystemConfig();
  const nextCfg = {
    siteTitle: req.body.siteTitle !== undefined ? String(req.body.siteTitle).trim() : cur.siteTitle,
    siteSubtitle: req.body.siteSubtitle !== undefined ? String(req.body.siteSubtitle).trim() : cur.siteSubtitle,
    primaryColor: req.body.primaryColor !== undefined ? String(req.body.primaryColor).trim() : cur.primaryColor,
    maintenanceMode: req.body.maintenanceMode !== undefined ? !!req.body.maintenanceMode : cur.maintenanceMode,
    watermarkEnabled: req.body.watermarkEnabled !== undefined ? !!req.body.watermarkEnabled : cur.watermarkEnabled,
    clientShareEnabled: req.body.clientShareEnabled !== undefined ? !!req.body.clientShareEnabled : cur.clientShareEnabled,
    showLiveClock: req.body.showLiveClock !== undefined ? !!req.body.showLiveClock : !!cur.showLiveClock,
    globalBannerText: req.body.globalBannerText !== undefined ? String(req.body.globalBannerText).trim() : cur.globalBannerText,
    customHeaderHtml: req.body.customHeaderHtml !== undefined ? String(req.body.customHeaderHtml) : (cur.customHeaderHtml || ''),
    customCss: req.body.customCss !== undefined ? String(req.body.customCss) : cur.customCss
  };
  db.systemConfig = nextCfg;
  appendAuditLog(db, {
    user: req.user,
    action: 'Canlı Sistem Ayarı Değişti',
    detail: `Bakım: ${nextCfg.maintenanceMode ? 'Açık' : 'Kapalı'}, Filigran: ${nextCfg.watermarkEnabled ? 'Açık' : 'Kapalı'}`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true, systemConfig: nextCfg });
});

app.get('/api/dev/raw-db', requireAuth, requireSuperAdmin, (req, res) => {
  const section = req.query.section || 'listings';
  const db = req.db;
  if (!['listings', 'demands', 'notifications', 'systemConfig'].includes(section)) {
    return res.status(400).json({ error: 'Geçersiz bölüm seçimi.' });
  }
  res.json({ section, data: db[section] });
});

app.put('/api/dev/raw-db', requireAuth, requireSuperAdmin, async (req, res) => {
  const { section, data } = req.body;
  const db = req.db;
  if (section === 'systemConfig') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: 'systemConfig geçerli bir JSON nesnesi olmalıdır.' });
    }
    db.systemConfig = { ...buildDefaultSystemConfig(), ...data };
  } else if (['listings', 'demands', 'notifications'].includes(section)) {
    if (!Array.isArray(data)) {
      return res.status(400).json({ error: `${section} geçerli bir JSON dizisi ([...]) olmalıdır.` });
    }
    db[section] = data;
  } else {
    return res.status(400).json({ error: 'Düzenlenemez bölüm.' });
  }

  appendAuditLog(db, {
    user: req.user,
    action: 'Ham Veritabanı Düzenlendi',
    detail: `Bölüm: ${section}`,
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({ success: true, section });
});

app.delete('/api/dev/audit', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  db.auditLogs = [];
  await writeDB(db);
  res.json({ success: true });
});

// Save / Clear Gemini API Key from Panel (fallback when not set via Render ENV)
app.put('/api/dev/gemini-key', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const apiKey = req.body && req.body.apiKey ? String(req.body.apiKey).trim() : '';
  db.meta = db.meta || {};
  if (!apiKey) {
    delete db.meta.geminiApiKey;
  } else {
    db.meta.geminiApiKey = apiKey;
  }
  appendAuditLog(db, {
    user: req.user,
    action: apiKey ? 'Gemini API Key Kaydedildi' : 'Gemini API Key Silindi',
    detail: '',
    ip: getClientIp(req),
    device: parseUserAgent(req.headers['user-agent'])
  });
  await writeDB(db);
  res.json({
    success: true,
    hasGeminiKey: !!(process.env.GEMINI_API_KEY || (db.meta && db.meta.geminiApiKey)),
    geminiSource: process.env.GEMINI_API_KEY ? 'env' : ((db.meta && db.meta.geminiApiKey) ? 'panel' : 'none')
  });
});

// Dev Requests Queue CRUD
app.post('/api/dev/requests', requireAuth, requireSuperAdmin, async (req, res) => {
  const text = req.body && req.body.text ? String(req.body.text).trim() : '';
  if (!text) return res.status(400).json({ error: 'Talep metni boş olamaz.' });

  const db = req.db;
  db.devRequests = db.devRequests || [];
  const item = {
    id: 'req-' + Date.now(),
    text,
    category: req.body.category || 'code',
    status: 'pending',
    aiSummary: req.body.aiSummary || '',
    createdBy: req.user.name,
    createdAt: new Date().toISOString()
  };
  db.devRequests.unshift(item);
  await writeDB(db);
  res.status(201).json({ success: true, item, devRequests: db.devRequests });
});

app.put('/api/dev/requests/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  db.devRequests = db.devRequests || [];
  const idx = db.devRequests.findIndex((r) => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Talep bulunamadı.' });

  if (req.body.status && ['pending', 'done'].includes(req.body.status)) {
    db.devRequests[idx].status = req.body.status;
  }
  if (req.body.text && String(req.body.text).trim()) {
    db.devRequests[idx].text = String(req.body.text).trim();
  }
  db.devRequests[idx].updatedAt = new Date().toISOString();
  await writeDB(db);
  res.json({ success: true, devRequests: db.devRequests });
});

app.delete('/api/dev/requests/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const db = req.db;
  db.devRequests = (db.devRequests || []).filter((r) => r.id !== req.params.id);
  await writeDB(db);
  res.json({ success: true, devRequests: db.devRequests });
});

// Live AI Assistant Endpoint (Gemini API)
app.post('/api/dev/ai-assist', requireAuth, requireSuperAdmin, async (req, res) => {
  const promptText = req.body && req.body.prompt ? String(req.body.prompt).trim() : '';
  if (!promptText) return res.status(400).json({ error: 'Lütfen yapmak istediğiniz değişikliği yazın.' });

  const db = req.db;
  const apiKey = process.env.GEMINI_API_KEY || (db.meta && db.meta.geminiApiKey) || '';

  if (!apiKey) {
    // Graceful fallback without Gemini API key: queue as request
    db.devRequests = db.devRequests || [];
    const queued = {
      id: 'req-' + Date.now(),
      text: promptText,
      category: 'code',
      status: 'pending',
      aiSummary: 'Gemini API Key tanımlı olmadığı için geliştirme kuyruğuna kaydedildi.',
      createdBy: req.user.name,
      createdAt: new Date().toISOString()
    };
    db.devRequests.unshift(queued);
    await writeDB(db);
    return res.json({
      success: true,
      mode: 'queued_no_key',
      reply: 'Gemini API Key henüz bağlı değil. İsteğiniz "Geliştirme Talep Kuyruğu"na kaydedildi! Anlık AI uygulaması için yukarıdan Gemini API Key bağlayabilirsiniz.',
      appliedChanges: [],
      devRequests: db.devRequests
    });
  }

  const curCfg = db.systemConfig || buildDefaultSystemConfig();
  const sysInstruction = `Sen AYSA Gayrimenkul uygulamasının canlı yönetim asistanısın. Yönetici (Yiğit Yüksel) müşterinin yanında senden anlık değişiklikler isteyecek.

Mevcut systemConfig:
${JSON.stringify({
    siteTitle: curCfg.siteTitle,
    siteSubtitle: curCfg.siteSubtitle,
    primaryColor: curCfg.primaryColor,
    maintenanceMode: curCfg.maintenanceMode,
    watermarkEnabled: curCfg.watermarkEnabled,
    clientShareEnabled: curCfg.clientShareEnabled,
    showLiveClock: !!curCfg.showLiveClock,
    globalBannerText: curCfg.globalBannerText,
    customHeaderHtml: curCfg.customHeaderHtml || ''
  }, null, 2)}

Mevcut özel CSS:
${curCfg.customCss || '(boş)'}

Sayfadaki ana CSS seçicileri:
body, .top-header, .brand-logo, .nav-tabs-wrapper, .tab-btn, .property-card, .card-price, .card-title, .card-location, .badge-tag, .btn-primary, .fab-btn, .demand-card, .murat-abi-banner

Görevin:
1) İstek renk, yazı, başlık, üst duyuru banner'ı, canlı saat (sadece "showLiveClock": true/false kullan, saat için customHeaderHtml veya customCss YAZMA!), üst bar küçük rozeti ("customHeaderHtml"), tema, kart görünümü/CSS, bakım modu, filigran, müşteri paylaşım ayarı veya örnek/test ilanı ekleme gibi canlı yapılabilecek bir şeyse "mode": "apply_live" seç ve değişiklikleri üret.
2) İstek yeni sayfa, harita entegrasyonu, Excel import, yeni backend özelliği gibi kaynak kod dosyası değişikliği gerektiriyorsa "mode": "queue_code_task" seç, nedenini kısaca açıkla ve "codeTaskTitle" doldur (kuyruğa kaydedilecek).

Yalnızca geçerli JSON döndür:
{
  "mode": "apply_live" | "queue_code_task" | "answer_only",
  "reply": "Türkçe kısa ve net özet",
  "configPatch": { "siteTitle"?: string, "siteSubtitle"?: string, "primaryColor"?: "#hex", "maintenanceMode"?: boolean, "watermarkEnabled"?: boolean, "clientShareEnabled"?: boolean, "showLiveClock"?: boolean, "globalBannerText"?: string, "customHeaderHtml"?: string },
  "appendCustomCss"?: string,
  "replaceCustomCss"?: string,
  "addListings"?: [{ "title": string, "type": "Konut"|"Arsa"|"Tarla"|"Ticari", "status": "Satılık"|"Kiralık", "price": number, "m2": number, "rooms"?: string, "floor"?: string, "district": string, "neighborhood": string, "ada"?: string, "parsel"?: string }],
  "codeTaskTitle"?: string
}`;

  try {
    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3-flash', 'gemini-2.5-flash-lite'];
    let geminiRes = null;
    let geminiJson = null;
    let usedModel = candidateModels[0];

    for (const modelName of candidateModels) {
      usedModel = modelName;
      geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysInstruction }] },
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.3
            }
          })
        }
      );
      geminiJson = await geminiRes.json();
      if (geminiRes.ok) break;
      const msg = (geminiJson && geminiJson.error && geminiJson.error.message) || '';
      if (!/no longer available|not found|deprecated|not supported/i.test(msg)) {
        break;
      }
    }

    if (!geminiRes || !geminiRes.ok) {
      const errMsg = (geminiJson && geminiJson.error && geminiJson.error.message) || `HTTP ${geminiRes ? geminiRes.status : 'ERR'}`;
      return res.status(400).json({ error: `Gemini API hatası (${usedModel}): ${errMsg}` });
    }

    const rawText =
      geminiJson &&
      geminiJson.candidates &&
      geminiJson.candidates[0] &&
      geminiJson.candidates[0].content &&
      geminiJson.candidates[0].content.parts &&
      geminiJson.candidates[0].content.parts[0] &&
      geminiJson.candidates[0].content.parts[0].text;

    if (!rawText) {
      return res.status(500).json({ error: 'Gemini boş yanıt döndürdü.' });
    }

    const parsed = JSON.parse(rawText);
    const appliedChanges = [];

    if (parsed.configPatch && typeof parsed.configPatch === 'object') {
      const allowed = ['siteTitle', 'siteSubtitle', 'primaryColor', 'maintenanceMode', 'watermarkEnabled', 'clientShareEnabled', 'showLiveClock', 'globalBannerText', 'customHeaderHtml'];
      for (const k of allowed) {
        if (parsed.configPatch[k] !== undefined) {
          curCfg[k] = parsed.configPatch[k];
          appliedChanges.push(k);
        }
      }
    }

    if (typeof parsed.replaceCustomCss === 'string') {
      curCfg.customCss = parsed.replaceCustomCss;
      appliedChanges.push('customCss');
    } else if (typeof parsed.appendCustomCss === 'string' && parsed.appendCustomCss.trim()) {
      curCfg.customCss = [curCfg.customCss || '', parsed.appendCustomCss.trim()].filter(Boolean).join('\n');
      appliedChanges.push('customCss');
    }

    db.systemConfig = curCfg;

    if (Array.isArray(parsed.addListings) && parsed.addListings.length > 0) {
      db.listings = db.listings || [];
      let maxSira = db.listings.reduce((m, l) => Math.max(m, Number(l.sira) || 0), 0);
      for (const item of parsed.addListings.slice(0, 5)) {
        maxSira += 1;
        db.listings.unshift({
          id: 'lst-' + Date.now() + '-' + Math.round(Math.random() * 1e3),
          sira: maxSira,
          title: String(item.title || 'Örnek Portföy').trim(),
          type: item.type || 'Konut',
          status: item.status || 'Satılık',
          price: Number(item.price) || 1000000,
          m2: Number(item.m2) || 100,
          rooms: item.rooms || '-',
          floor: item.floor || '-',
          city: 'Balıkesir',
          district: item.district || 'Altıeylül',
          neighborhood: item.neighborhood || 'Merkez',
          ada: item.ada || '',
          parsel: item.parsel || '',
          consultantId: req.user.id,
          consultantName: req.user.name,
          consultantPhone: req.user.phone || '',
          createdByUserId: req.user.id,
          createdByUsername: req.user.username,
          createdByName: req.user.name,
          features: [],
          internalNotes: 'AI Asistanı ile eklendi',
          photos: [],
          createdAt: new Date().toISOString()
        });
      }
      appliedChanges.push(`${parsed.addListings.length} İlan Eklendi`);
    }

    db.devRequests = db.devRequests || [];
    if (parsed.mode === 'queue_code_task') {
      db.devRequests.unshift({
        id: 'req-' + Date.now(),
        text: parsed.codeTaskTitle || promptText,
        category: 'code',
        status: 'pending',
        aiSummary: parsed.reply || '',
        createdBy: req.user.name,
        createdAt: new Date().toISOString()
      });
      appliedChanges.push('Talep Kuyruğuna Eklendi');
    }

    appendAuditLog(db, {
      user: req.user,
      action: 'AI Asistan Kullanıldı',
      detail: `${promptText.slice(0, 60)} (${parsed.mode})`,
      ip: getClientIp(req),
      device: parseUserAgent(req.headers['user-agent'])
    });
    await writeDB(db);

    res.json({
      success: true,
      mode: parsed.mode || 'answer_only',
      reply: parsed.reply || 'İşlem tamamlandı.',
      appliedChanges,
      systemConfig: db.systemConfig,
      devRequests: db.devRequests
    });
  } catch (err) {
    console.error('AI assist error:', err);
    res.status(500).json({ error: 'AI isteği işlenirken hata oluştu: ' + err.message });
  }
});

// ===================================================
// TKGM PARSEL SORGU PROXY & KOORDİNAT EŞLEŞTİRME
// ===================================================
const TKGM_BASE = 'https://cbsapi.tkgm.gov.tr/megsiswebapi.v3.1/api';
const TKGM_HEADERS = {
  Referer: 'https://parselsorgu.tkgm.gov.tr/',
  Origin: 'https://parselsorgu.tkgm.gov.tr',
  'User-Agent': 'Mozilla/5.0 AYSA-Portfoy/1.0'
};
const tkgmCache = {
  iller: null,
  ilceler: new Map(),
  mahalleler: new Map()
};

function normalizeTkgmPlace(str) {
  let s = trNormalize(str)
    .replace(/\bmahallesi\b/g, '')
    .replace(/\bmah\b\.?/g, '')
    .replace(/\bmh\b\.?/g, '')
    .replace(/\bkoyu\b/g, '')
    .replace(/\bilcesi\b/g, '')
    .replace(/[.,/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s === 'gop' || s === 'g o p') s = 'gaziosmanpasa';
  return s;
}

function findTkgmMatch(features, queryStr) {
  if (!Array.isArray(features) || !queryStr) return null;
  const q = normalizeTkgmPlace(queryStr);
  if (!q) return null;
  // Exact normalized match first
  let found = features.find((f) => normalizeTkgmPlace(f.properties && f.properties.text) === q);
  if (found) return found;
  // StartsWith or includes match
  found = features.find((f) => {
    const t = normalizeTkgmPlace(f.properties && f.properties.text);
    return t && (t.startsWith(q) || q.startsWith(t) || t.includes(q));
  });
  return found || null;
}

async function fetchTkgmJson(url) {
  const res = await fetch(url, {
    headers: TKGM_HEADERS,
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) {
    const err = new Error(`TKGM HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function getTkgmIller() {
  if (tkgmCache.iller) return tkgmCache.iller;
  const data = await fetchTkgmJson(`${TKGM_BASE}/idariYapi/ilListe`);
  tkgmCache.iller = data.features || [];
  return tkgmCache.iller;
}

async function getTkgmIlceler(ilId) {
  if (tkgmCache.ilceler.has(ilId)) return tkgmCache.ilceler.get(ilId);
  const data = await fetchTkgmJson(`${TKGM_BASE}/idariYapi/ilceListe/${ilId}`);
  const list = data.features || [];
  tkgmCache.ilceler.set(ilId, list);
  return list;
}

async function getTkgmMahalleler(ilceId) {
  if (tkgmCache.mahalleler.has(ilceId)) return tkgmCache.mahalleler.get(ilceId);
  const data = await fetchTkgmJson(`${TKGM_BASE}/idariYapi/mahalleListe/${ilceId}`);
  const list = data.features || [];
  tkgmCache.mahalleler.set(ilceId, list);
  return list;
}

function extractTkgmFeatureData(feature) {
  if (!feature || !feature.geometry) return null;
  const geom = feature.geometry;
  let ring = [];
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    ring = geom.coordinates[0];
  } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0]) && Array.isArray(geom.coordinates[0][0])) {
    ring = geom.coordinates[0][0];
  }

  const polygonLatLng = ring
    .filter((pt) => Array.isArray(pt) && pt.length >= 2)
    .map((pt) => [Number(pt[1]), Number(pt[0])]);

  let lat = null;
  let lng = null;
  if (polygonLatLng.length > 0) {
    // Exclude closing duplicate vertex if present
    const pts =
      polygonLatLng.length > 1 &&
      polygonLatLng[0][0] === polygonLatLng[polygonLatLng.length - 1][0] &&
      polygonLatLng[0][1] === polygonLatLng[polygonLatLng.length - 1][1]
        ? polygonLatLng.slice(0, -1)
        : polygonLatLng;
    const sum = pts.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
    lat = Number((sum[0] / pts.length).toFixed(6));
    lng = Number((sum[1] / pts.length).toFixed(6));
  }

  const props = feature.properties || {};
  const alanRaw = String(props.alan || '').replace(/\./g, '').replace(',', '.');
  const alanNum = Number(alanRaw) ? Math.round(Number(alanRaw)) : 0;

  return {
    lat,
    lng,
    parcelPolygon: polygonLatLng,
    tkgmInfo: {
      ilAd: props.ilAd || '',
      ilceAd: props.ilceAd || '',
      mahalleAd: props.mahalleAd || '',
      adaNo: String(props.adaNo || ''),
      parselNo: String(props.parselNo || ''),
      alan: props.alan || '',
      alanNum,
      nitelik: props.nitelik || '',
      mevkii: props.mevkii || '',
      pafta: props.pafta || '',
      zeminKmdurum: props.zeminKmdurum || '',
      mahalleId: props.mahalleId || null
    }
  };
}

app.get('/api/tkgm/mahalleler', requireAuth, async (req, res) => {
  const city = (req.query.city || 'Balıkesir').trim();
  const district = (req.query.district || 'Altıeylül').trim();
  try {
    const iller = await getTkgmIller();
    const il = findTkgmMatch(iller, city);
    if (!il) return res.json({ mahalleler: [] });
    const ilceler = await getTkgmIlceler(il.properties.id);
    const ilce = findTkgmMatch(ilceler, district);
    if (!ilce) return res.json({ mahalleler: [] });
    const mahalleler = await getTkgmMahalleler(ilce.properties.id);
    res.json({
      il: il.properties.text,
      ilce: ilce.properties.text,
      mahalleler: mahalleler.map((m) => ({ id: m.properties.id, text: m.properties.text }))
    });
  } catch {
    res.json({ mahalleler: [] });
  }
});

async function scanTkgmNeighborhoodsForParcel(mahalleler, ada, parsel) {
  if (!Array.isArray(mahalleler) || mahalleler.length === 0) return null;
  const batchSize = 24;
  for (let i = 0; i < mahalleler.length; i += batchSize) {
    const batch = mahalleler.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (m) => {
        try {
          const feat = await fetchTkgmJson(
            `${TKGM_BASE}/parsel/${m.properties.id}/${encodeURIComponent(ada)}/${encodeURIComponent(parsel)}`
          );
          const ext = extractTkgmFeatureData(feat);
          return ext && ext.lat !== null ? ext : null;
        } catch {
          return null;
        }
      })
    );
    const hit = results.find(Boolean);
    if (hit) return hit;
  }
  return null;
}

app.get('/api/tkgm/parsel', requireAuth, async (req, res) => {
  const city = (req.query.city || 'Balıkesir').trim();
  const district = (req.query.district || 'Altıeylül').trim();
  const neighborhood = (req.query.neighborhood || '').trim();
  const ada = String(req.query.ada || '').trim();
  const parsel = String(req.query.parsel || '').trim();

  if (!ada || !parsel) {
    return res.status(400).json({ error: 'TKGM eşleştirmesi için Ada No ve Parsel No zorunludur.' });
  }

  try {
    const iller = await getTkgmIller();
    const il = findTkgmMatch(iller, city);
    if (!il) return res.status(404).json({ error: `"${city}" ili TKGM sisteminde bulunamadı.` });

    const ilceler = await getTkgmIlceler(il.properties.id);
    const primaryIlce = findTkgmMatch(ilceler, district) || ilceler[0];
    if (!primaryIlce) return res.status(404).json({ error: `"${district}" ilçesi TKGM sisteminde bulunamadı.` });

    const mahalleler = await getTkgmMahalleler(primaryIlce.properties.id);

    // 1. Direct lookup if neighborhood matches
    if (neighborhood) {
      const directMah = findTkgmMatch(mahalleler, neighborhood);
      if (directMah) {
        try {
          const parselFeature = await fetchTkgmJson(
            `${TKGM_BASE}/parsel/${directMah.properties.id}/${encodeURIComponent(ada)}/${encodeURIComponent(parsel)}`
          );
          const extracted = extractTkgmFeatureData(parselFeature);
          if (extracted && extracted.lat !== null) {
            return res.json({ success: true, autoMatched: false, ...extracted });
          }
        } catch (err) {
          if (err.status !== 404) throw err;
        }
      }
    }

    // 2. Smart fallback: scan all neighborhoods in the district
    const scannedPrimary = await scanTkgmNeighborhoodsForParcel(mahalleler, ada, parsel);
    if (scannedPrimary) {
      return res.json({ success: true, autoMatched: true, ...scannedPrimary });
    }

    // 3. For Balikesir central districts (Altieylul <-> Karesi), also check the sibling district
    const normDist = normalizeTkgmPlace(primaryIlce.properties.text);
    if (normDist === 'altieylul' || normDist === 'karesi') {
      const siblingName = normDist === 'altieylul' ? 'karesi' : 'altieylul';
      const siblingIlce = findTkgmMatch(ilceler, siblingName);
      if (siblingIlce) {
        const siblingMahs = await getTkgmMahalleler(siblingIlce.properties.id);
        const scannedSibling = await scanTkgmNeighborhoodsForParcel(siblingMahs, ada, parsel);
        if (scannedSibling) {
          return res.json({ success: true, autoMatched: true, ...scannedSibling });
        }
      }
    }

    return res.status(404).json({
      error: `Ada: ${ada} / Parsel: ${parsel} (${il.properties.text}) TKGM kayıtlarında bulunamadı. Konumu haritadan manuel işaretleyebilirsiniz.`
    });
  } catch (err) {
    console.error('TKGM lookup error:', err.message);
    res.status(502).json({
      error: 'TKGM servisine şu anda ulaşılamıyor. Konumu haritadan manuel işaretleyebilirsiniz.'
    });
  }
});

app.get('/api/tkgm/by-coord', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Geçersiz koordinat.' });
  }
  try {
    const feature = await fetchTkgmJson(`${TKGM_BASE}/parsel/${lat}/${lng}/`);
    const extracted = extractTkgmFeatureData(feature);
    if (!extracted) return res.status(404).json({ error: 'Bu koordinatta parsel bulunamadı.' });
    res.json({ success: true, ...extracted });
  } catch (err) {
    res.status(502).json({ error: 'TKGM koordinat sorgusu yanıt vermedi.' });
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint bulunamadı' });
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  storage
    .initStorage()
    .then(async () => {
      await runWeeklyBackupIfDue();
      setInterval(runWeeklyBackupIfDue, 6 * 60 * 60 * 1000);

      app.listen(PORT, '0.0.0.0', () => {
        const localIP = getLocalIP();
        console.log('====================================================');
        console.log('  🏢 AYSA GAYRİMENKUL PORTFÖY SİSTEMİ');
        console.log(`  💾 Depolama: ${storage.isPostgresActive() ? 'PostgreSQL (Kalıcı Bulut)' : 'Yerel Dosya'}`);
        console.log('====================================================');
        console.log(`  🖥️  Yerel:  http://localhost:${PORT}`);
        console.log(`  📱 Ağ:     http://${localIP}:${PORT}`);
        console.log('====================================================');
      });
    })
    .catch((err) => {
      console.error('Başlatma hatası:', err);
      process.exit(1);
    });
}

module.exports = { app, storage, initStorage: () => storage.initStorage(), readDB, writeDB, hashPassword, verifyPassword, calculateMatches, parseRoomsList, extractTkgmFeatureData, normalizeTkgmPlace };
