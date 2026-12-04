const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const multer = require('multer');
const QRCode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 3000;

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

// Directories (Supports persistent disk via DATA_DIR env var)
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const uploadsDir = path.join(dataDir, 'uploads');
const backupsDir = path.join(dataDir, 'backups');

[dataDir, uploadsDir, backupsDir].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Static files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

// Turkish Character Normalization for Search & Filters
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

// --- DATABASE HELPERS ---
const dbPath = path.join(dataDir, 'database.json');

function buildDefaultUsers() {
  const users = [
    {
      id: 'u1',
      username: 'muratozcan',
      passwordHash: hashPassword('1919'),
      name: 'Murat Özcan',
      role: 'Yönetici (Admin)',
      phone: '',
      avatar: 'MÖ',
      isAdmin: true,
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
      version: 2,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      lastWeeklyBackupAt: null
    },
    users: buildDefaultUsers(),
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

function readDB() {
  try {
    if (!fs.existsSync(dbPath)) {
      const fresh = buildDefaultDB();
      writeDB(fresh);
      return fresh;
    }
    const raw = fs.readFileSync(dbPath, 'utf8');
    const parsed = JSON.parse(raw);

    let changed = false;
    if (!parsed.meta) {
      parsed.meta = {
        version: 2,
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        lastWeeklyBackupAt: null
      };
      changed = true;
    }
    if (!parsed.meta.sessionSecret) {
      parsed.meta.sessionSecret = crypto.randomBytes(32).toString('hex');
      changed = true;
    }
    if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
      parsed.users = buildDefaultUsers();
      changed = true;
    }
    if (!Array.isArray(parsed.listings)) {
      parsed.listings = [];
      changed = true;
    }
    if (!Array.isArray(parsed.demands)) {
      parsed.demands = [];
      changed = true;
    }
    if (!Array.isArray(parsed.notifications)) {
      parsed.notifications = [];
      changed = true;
    }
    // Remove legacy plaintext adminCredentials if still present
    if (parsed.adminCredentials) {
      delete parsed.adminCredentials;
      changed = true;
    }

    if (changed) writeDB(parsed);
    return parsed;
  } catch (err) {
    console.error('Database read error:', err);
    return buildDefaultDB();
  }
}

function writeDB(data) {
  try {
    const tmpPath = dbPath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, dbPath);
    return true;
  } catch (err) {
    console.error('Database write error:', err);
    return false;
  }
}

function getSessionSecret(db) {
  return process.env.SESSION_SECRET || (db && db.meta && db.meta.sessionSecret) || 'aysa-fallback-secret-change-in-env';
}

function signToken(user, db) {
  const secret = getSessionSecret(db);
  const payloadObj = {
    uid: user.id,
    ver: user.tokenVersion || 1,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000 // 30 days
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
    active: u.active !== false
  };
  if (includeAdminFields) {
    base.username = u.username;
    base.createdAt = u.createdAt || null;
  }
  return base;
}

// Auth Middlewares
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
  req.user = user;
  req.db = db;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ error: 'Bu işlem için yönetici (Admin) yetkisi gereklidir.' });
  }
  next();
}

// Simple Login Rate Limiter (Brute-force protection)
const loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > windowMs) {
    return { allowed: true };
  }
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

// --- IMAGE UPLOAD & BASE64 PROCESSOR ---
const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function processPhotosArray(photos) {
  if (!Array.isArray(photos)) return [];
  return photos
    .map((p) => {
      if (typeof p === 'string' && p.startsWith('data:image/')) {
        try {
          const matches = p.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/i);
          if (matches) {
            const rawExt = matches[1].toLowerCase();
            const ext = rawExt === 'png' ? '.png' : rawExt === 'webp' ? '.webp' : rawExt === 'gif' ? '.gif' : '.jpg';
            const buffer = Buffer.from(matches[2], 'base64');
            if (buffer.length > 15 * 1024 * 1024) return null;
            const fileName = 'aysa_' + Date.now() + '_' + Math.round(Math.random() * 1e5) + ext;
            fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
            return `/uploads/${fileName}`;
          }
        } catch (err) {
          console.error('Base64 photo save error:', err);
        }
        return null;
      }
      if (typeof p === 'string' && (p.startsWith('/uploads/') || p.startsWith('https://') || p.startsWith('http://'))) {
        return p;
      }
      return null;
    })
    .filter(Boolean);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    let ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) ext = '.jpg';
    const uniqueName = 'aysa_' + Date.now() + '_' + Math.round(Math.random() * 1e5) + ext;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.has((file.mimetype || '').toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Sadece JPG, PNG, WEBP veya GIF formatında fotoğraf yüklenebilir.'));
    }
  }
});

// --- BACKUP ENGINE (LOCAL SNAPSHOT + PORTABLE JSON + OPTIONAL GITHUB SYNC) ---
function createBackupBundle(db) {
  const uploadedFiles = {};
  try {
    const files = fs.readdirSync(uploadsDir);
    for (const f of files) {
      if (f === '.gitkeep') continue;
      const fullPath = path.join(uploadsDir, f);
      if (fs.statSync(fullPath).isFile()) {
        uploadedFiles[f] = fs.readFileSync(fullPath).toString('base64');
      }
    }
  } catch (err) {
    console.error('Backup uploads scan error:', err);
  }

  return {
    exportedAt: new Date().toISOString(),
    app: 'AYSA Gayrimenkul Portföy Havuzu',
    version: 2,
    database: {
      meta: db.meta,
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
  const repo = process.env.GITHUB_BACKUP_REPO; // format: owner/private-backup-repo
  if (!token || !repo) return { pushed: false, reason: 'not_configured' };

  try {
    const apiPath = `https://api.github.com/repos/${repo}/contents/backups/${fileName}`;
    const contentB64 = Buffer.from(bundleJsonStr, 'utf8').toString('base64');

    // Check if file exists to get sha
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

    if (!putRes.ok) {
      const txt = await putRes.text();
      console.error('GitHub backup failed:', putRes.status, txt);
      return { pushed: false, reason: `http_${putRes.status}` };
    }
    return { pushed: true };
  } catch (err) {
    console.error('GitHub backup exception:', err);
    return { pushed: false, reason: err.message };
  }
}

async function runBackupSnapshot(prefix = 'weekly') {
  const db = readDB();
  const bundle = createBackupBundle(db);
  const jsonStr = JSON.stringify(bundle);
  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `${prefix}-backup-${dateTag}.json`;
  const targetPath = path.join(backupsDir, fileName);

  fs.writeFileSync(targetPath, jsonStr, 'utf8');

  // Keep only latest 12 backups
  try {
    const allBackups = fs
      .readdirSync(backupsDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();
    allBackups.slice(12).forEach((old) => {
      try {
        fs.unlinkSync(path.join(backupsDir, old));
      } catch {}
    });
  } catch {}

  db.meta = db.meta || {};
  db.meta.lastWeeklyBackupAt = new Date().toISOString();
  writeDB(db);

  const ghResult = await pushBackupToGitHub(jsonStr, fileName);
  return { fileName, sizeBytes: Buffer.byteLength(jsonStr, 'utf8'), github: ghResult };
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

// Local Wi-Fi / LAN IP helper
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

// Smart Matching Engine
function calculateMatches(listings, demands) {
  const matches = [];

  demands.forEach((demand) => {
    const matchedListings = listings.filter((item) => {
      if (demand.type && item.type) {
        const dType = trNormalize(demand.type);
        const iType = trNormalize(item.type);
        if (dType === 'arsa' && (iType === 'arsa' || iType === 'tarla')) {
          // Arsa seekers can also evaluate tarla
        } else if (dType !== iType && !iType.includes(dType)) {
          return false;
        }
      }

      if (demand.status && trNormalize(item.status) !== trNormalize(demand.status)) {
        return false;
      }

      if (demand.rooms && demand.rooms !== '-' && item.rooms && item.rooms !== '-') {
        if (trNormalize(demand.rooms) !== trNormalize(item.rooms)) {
          return false;
        }
      }

      if (demand.district) {
        const itemLocation = trNormalize(`${item.city || ''} ${item.district || ''} ${item.neighborhood || ''}`);
        const demandLoc = trNormalize(demand.district);
        if (demandLoc && !itemLocation.includes(demandLoc) && !demandLoc.includes(trNormalize(item.district || ''))) {
          return false;
        }
      }

      if (demand.budgetMax && demand.budgetMax > 0 && item.price > demand.budgetMax * 1.2) {
        return false;
      }
      if (demand.budgetMin && demand.budgetMin > 0 && item.price < demand.budgetMin * 0.4) {
        return false;
      }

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
          type: l.type
        }))
      });
    }
  });

  return matches;
}

// ===================================================
// PUBLIC ENDPOINTS (Health, Login, Client Presentation)
// ===================================================

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/info', async (req, res) => {
  const localIP = getLocalIP();
  const isRender = process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL;
  const networkUrl = getPublicBaseUrl(req);
  res.json({
    appName: 'AYSA Gayrimenkul Portföy Havuzu',
    port: PORT,
    localUrl: `http://localhost:${PORT}`,
    networkUrl,
    isRender,
    localIP
  });
});

// Login Endpoint (For All Users: muratozcan + 1..8 + Admin-created users)
app.post('/api/auth/login', (req, res) => {
  const clientIp = req.headers['x-forwarded-for'] || req.ip || 'unknown';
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
    return res.status(401).json({ success: false, error: 'Kullanıcı adı veya şifre hatalı.' });
  }

  if (user.active === false) {
    return res.status(403).json({
      success: false,
      error: 'Hesabınız yönetici tarafından pasife alınmıştır. Lütfen Murat Özcan ile iletişime geçin.'
    });
  }

  clearLoginFailures(clientIp);
  const token = signToken(user, db);
  res.json({
    success: true,
    token,
    user: sanitizeUser(user, user.isAdmin)
  });
});

// Public Client Presentation Single Listing (Strictly strips internal office notes & private info)
app.get('/api/public/listing/:id', (req, res) => {
  const db = readDB();
  const item = (db.listings || []).find((l) => l.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'İlan bulunamadı veya yayından kaldırıldı.' });

  res.json({
    id: item.id,
    title: item.title,
    type: item.type,
    status: item.status,
    price: item.price,
    m2: item.m2,
    rooms: item.rooms || '-',
    floor: item.floor || '-',
    city: item.city || 'Balıkesir',
    district: item.district || 'Altıeylül',
    neighborhood: item.neighborhood || '',
    ada: item.ada || '',
    parsel: item.parsel || '',
    consultantName: item.consultantName || 'AYSA Danışmanı',
    consultantPhone: item.consultantPhone || '',
    photos: Array.isArray(item.photos) ? item.photos : [],
    createdAt: item.createdAt,
    isClientView: true
  });
});

// Optional external cron backup trigger (only active if BACKUP_SECRET env is configured)
app.get('/api/cron/backup', async (req, res) => {
  const secret = process.env.BACKUP_SECRET;
  const provided = req.headers['x-backup-secret'] || req.query.secret;
  if (!secret || provided !== secret) {
    return res.status(403).json({ error: 'Yetkisiz erişim' });
  }
  const result = await runBackupSnapshot('cron');
  if (req.query.download === '1') {
    const db = readDB();
    const bundle = createBackupBundle(db);
    res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    return res.json(bundle);
  }
  res.json({ success: true, ...result });
});

// ===================================================
// AUTHENTICATED ENDPOINTS
// ===================================================

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user, req.user.isAdmin) });
});

// Users List
app.get('/api/users', requireAuth, (req, res) => {
  const users = req.db.users || [];
  if (req.user.isAdmin) {
    return res.json(users.map((u) => sanitizeUser(u, true)));
  }
  // Regular consultants only see active team members without usernames/private admin fields
  return res.json(users.filter((u) => u.active !== false).map((u) => sanitizeUser(u, false)));
});

// Admin: Create New User / Consultant (with custom username & password)
app.post('/api/users', requireAuth, requireAdmin, (req, res) => {
  const { name, username, password, role, phone, isAdmin } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Ad Soyad zorunludur.' });
  }
  const cleanUsername = normalizeUsername(username);
  if (!cleanUsername || cleanUsername.length < 1) {
    return res.status(400).json({ error: 'Kullanıcı adı (ID) zorunludur.' });
  }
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
    active: true,
    tokenVersion: 1,
    createdAt: new Date().toISOString()
  };

  db.users.push(newUser);
  writeDB(db);
  res.status(201).json(sanitizeUser(newUser, true));
});

// Admin: Edit Existing User (Update name, username, password, phone, role, active, isAdmin)
app.put('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
  const db = req.db;
  const idx = (db.users || []).findIndex((u) => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });

  const target = db.users[idx];
  const { name, username, password, role, phone, active, isAdmin } = req.body;

  if (username !== undefined) {
    const cleanUsername = normalizeUsername(username);
    if (!cleanUsername) return res.status(400).json({ error: 'Kullanıcı adı boş olamaz.' });
    const conflict = db.users.find((u) => u.id !== target.id && normalizeUsername(u.username) === cleanUsername);
    if (conflict) {
      return res.status(400).json({ error: `"${cleanUsername}" kullanıcı adı başka bir kişide kayıtlı.` });
    }
    target.username = cleanUsername;
  }

  if (name !== undefined && name.trim()) {
    target.name = name.trim();
    target.avatar = getInitials(target.name);
  }
  if (role !== undefined && role.trim()) {
    target.role = role.trim();
  }
  if (phone !== undefined) {
    target.phone = phone.trim();
  }

  // Protect main admin from being deactivated or demoted
  if (target.id === 'u1' || target.username === 'muratozcan') {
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
    target.tokenVersion = (target.tokenVersion || 1) + 1; // Revoke old sessions
  }

  db.users[idx] = target;
  writeDB(db);
  res.json(sanitizeUser(target, true));
});

// Admin: Delete User
app.delete('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
  const db = req.db;
  const user = (db.users || []).find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  if (user.id === 'u1' || user.username === 'muratozcan' || user.id === req.user.id) {
    return res.status(400).json({ error: 'Ana yönetici veya aktif hesap silinemez!' });
  }

  db.users = db.users.filter((u) => u.id !== req.params.id);
  writeDB(db);
  res.json({ success: true, message: 'Kullanıcı silindi.' });
});

// Notifications
app.get('/api/notifications', requireAuth, (req, res) => {
  res.json(req.db.notifications || []);
});

app.post('/api/notifications', requireAuth, requireAdmin, (req, res) => {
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
  writeDB(db);

  res.status(201).json(newNotif);
});

app.delete('/api/notifications/:id', requireAuth, requireAdmin, (req, res) => {
  const db = req.db;
  db.notifications = (db.notifications || []).filter((n) => n.id !== req.params.id);
  writeDB(db);
  res.json({ success: true });
});

// Listings (İlan Havuzu)
app.get('/api/listings', requireAuth, (req, res) => {
  let list = [...(req.db.listings || [])];
  const { search, type, status, consultantId, minPrice, maxPrice, sort } = req.query;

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
        trNormalize(item.type).includes(q)
    );
  }

  if (type && type !== 'all') {
    list = list.filter((item) => trNormalize(item.type) === trNormalize(type));
  }

  if (status && status !== 'all') {
    list = list.filter((item) => trNormalize(item.status) === trNormalize(status));
  }

  if (consultantId && consultantId !== 'all') {
    list = list.filter((item) => item.consultantId === consultantId || item.createdByUserId === consultantId);
  }

  if (minPrice) {
    list = list.filter((item) => item.price >= Number(minPrice));
  }
  if (maxPrice) {
    list = list.filter((item) => item.price <= Number(maxPrice));
  }

  if (sort === 'price_asc') {
    list.sort((a, b) => a.price - b.price);
  } else if (sort === 'price_desc') {
    list.sort((a, b) => b.price - a.price);
  } else if (sort === 'm2_desc') {
    list.sort((a, b) => (b.m2 || 0) - (a.m2 || 0));
  } else {
    list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }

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
    console.error('Listing QR error:', err);
    res.status(500).json({ error: 'QR kod oluşturulamadı' });
  }
});

// Create Listing (Automatically stamps creator!)
app.post('/api/listings', requireAuth, (req, res) => {
  const db = req.db;
  const processedPhotos = processPhotosArray(req.body.photos);

  // Admin can assign to any user; normal users post as themselves (or selected active consultant if provided)
  let assignedUser = req.user;
  if (req.user.isAdmin && req.body.consultantId) {
    const found = (db.users || []).find((u) => u.id === req.body.consultantId);
    if (found) assignedUser = found;
  }

  const maxSira = (db.listings || []).reduce((max, l) => Math.max(max, Number(l.sira) || 0), 0);

  const newListing = {
    id: 'lst-' + Date.now(),
    sira: maxSira + 1,
    title: (req.body.title || 'Yeni Portföy').trim(),
    type: req.body.type || 'Konut',
    status: req.body.status || 'Satılık',
    price: Number(req.body.price) || 0,
    m2: Number(req.body.m2) || 0,
    rooms: req.body.rooms || '-',
    floor: req.body.floor || '-',
    city: req.body.city || 'Balıkesir',
    district: (req.body.district || 'Altıeylül').trim(),
    neighborhood: (req.body.neighborhood || '').trim(),
    ada: (req.body.ada || '').trim(),
    parsel: (req.body.parsel || '').trim(),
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
  writeDB(db);
  res.status(201).json(newListing);
});

// Update Listing (Owner or Admin)
app.put('/api/listings/:id', requireAuth, (req, res) => {
  const db = req.db;
  const idx = (db.listings || []).findIndex((l) => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'İlan bulunamadı' });

  const existing = db.listings[idx];
  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !isOwner) {
    return res.status(403).json({ error: 'Bu ilanı sadece ekleyen danışman veya yönetici düzenleyebilir.' });
  }

  const updateData = { ...req.body };
  delete updateData.id;
  delete updateData.createdAt;
  delete updateData.createdByUserId;
  delete updateData.createdByUsername;
  delete updateData.createdByName;

  if (updateData.photos !== undefined) {
    updateData.photos = processPhotosArray(updateData.photos);
  }
  if (updateData.price !== undefined) updateData.price = Number(updateData.price) || 0;
  if (updateData.m2 !== undefined) updateData.m2 = Number(updateData.m2) || 0;

  if (req.user.isAdmin && updateData.consultantId) {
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
  writeDB(db);
  res.json(db.listings[idx]);
});

// Delete Listing (Owner or Admin)
app.delete('/api/listings/:id', requireAuth, (req, res) => {
  const db = req.db;
  const existing = (db.listings || []).find((l) => l.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'İlan bulunamadı' });

  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !isOwner) {
    return res.status(403).json({ error: 'İlanı sadece ekleyen danışman veya yönetici silebilir.' });
  }

  db.listings = db.listings.filter((l) => l.id !== req.params.id);
  writeDB(db);
  res.json({ success: true, message: 'İlan silindi.' });
});

// Demands (Müşteri Talepleri)
app.get('/api/demands', requireAuth, (req, res) => {
  const list = [...(req.db.demands || [])].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  res.json(list);
});

app.post('/api/demands', requireAuth, (req, res) => {
  const db = req.db;
  let assignedUser = req.user;
  if (req.user.isAdmin && req.body.consultantId) {
    const found = (db.users || []).find((u) => u.id === req.body.consultantId);
    if (found) assignedUser = found;
  }

  const maxSira = (db.demands || []).reduce((max, d) => Math.max(max, Number(d.sira) || 0), 0);

  const newDemand = {
    id: 'dmd-' + Date.now(),
    sira: maxSira + 1,
    clientName: (req.body.clientName || 'İsimsiz Müşteri').trim(),
    clientPhone: (req.body.clientPhone || '').trim(),
    type: req.body.type || 'Arsa',
    status: req.body.status || 'Satılık',
    district: (req.body.district || 'Altıeylül').trim(),
    rooms: req.body.rooms || '-',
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
  writeDB(db);
  res.status(201).json(newDemand);
});

app.put('/api/demands/:id', requireAuth, (req, res) => {
  const db = req.db;
  const idx = (db.demands || []).findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Talep bulunamadı' });

  const existing = db.demands[idx];
  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !isOwner) {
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

  if (req.user.isAdmin && updateData.consultantId) {
    const found = (db.users || []).find((u) => u.id === updateData.consultantId);
    if (found) updateData.consultantName = found.name;
  } else {
    delete updateData.consultantId;
    delete updateData.consultantName;
  }

  db.demands[idx] = {
    ...existing,
    ...updateData,
    updatedAt: new Date().toISOString()
  };
  writeDB(db);
  res.json(db.demands[idx]);
});

app.delete('/api/demands/:id', requireAuth, (req, res) => {
  const db = req.db;
  const existing = (db.demands || []).find((d) => d.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Talep bulunamadı' });

  const isOwner = existing.createdByUserId === req.user.id || existing.consultantId === req.user.id;
  if (!req.user.isAdmin && !isOwner) {
    return res.status(403).json({ error: 'Bu talebi sadece ekleyen danışman veya yönetici silebilir.' });
  }

  db.demands = db.demands.filter((d) => d.id !== req.params.id);
  writeDB(db);
  res.json({ success: true, message: 'Talep silindi.' });
});

// Matches API
app.get('/api/matches', requireAuth, (req, res) => {
  const matches = calculateMatches(req.db.listings || [], req.db.demands || []);
  res.json(matches);
});

// Stats API
app.get('/api/stats', requireAuth, (req, res) => {
  const db = req.db;
  const listings = db.listings || [];
  const demands = db.demands || [];
  const users = db.users || [];

  const totalValue = listings.reduce((sum, item) => sum + (item.price || 0), 0);
  const matches = calculateMatches(listings, demands);

  const consultantBreakdown = users.map((user) => {
    const userListings = listings.filter((l) => l.consultantId === user.id || l.createdByUserId === user.id);
    const userDemands = demands.filter((d) => d.consultantId === user.id || d.createdByUserId === user.id);
    return {
      userId: user.id,
      username: req.user.isAdmin ? user.username : undefined,
      name: user.name,
      role: user.role,
      phone: user.phone || '',
      isAdmin: !!user.isAdmin,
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

// Image Upload Endpoint
app.post('/api/upload', requireAuth, (req, res) => {
  if (req.body && req.body.images && Array.isArray(req.body.images)) {
    const urls = processPhotosArray(req.body.images);
    return res.json({ urls });
  }

  upload.array('photos', 25)(req, res, (err) => {
    if (err) {
      console.error('Multer upload error:', err);
      return res.status(400).json({ error: 'Fotoğraf yüklenemedi: ' + (err.message || 'Dosya hatası') });
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Yüklenecek fotoğraf seçilmedi.' });
    }
    const fileUrls = req.files.map((file) => `/uploads/${file.filename}`);
    res.json({ urls: fileUrls });
  });
});

// ===================================================
// ADMIN BACKUP & RESTORE ENDPOINTS
// ===================================================

app.get('/api/admin/backup-status', requireAuth, requireAdmin, (req, res) => {
  const isRender = process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL;
  const hasPersistentDisk = !!process.env.DATA_DIR;
  let backupFiles = [];
  try {
    backupFiles = fs
      .readdirSync(backupsDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .map((f) => {
        const st = fs.statSync(path.join(backupsDir, f));
        return { name: f, sizeBytes: st.size, createdAt: st.mtime.toISOString() };
      });
  } catch {}

  res.json({
    isRender,
    hasPersistentDisk,
    hasGitHubBackup: !!(process.env.GITHUB_BACKUP_TOKEN && process.env.GITHUB_BACKUP_REPO),
    lastWeeklyBackupAt: (req.db.meta && req.db.meta.lastWeeklyBackupAt) || null,
    backupFiles
  });
});

app.get('/api/admin/backup-download', requireAuth, requireAdmin, (req, res) => {
  const bundle = createBackupBundle(req.db);
  const dateTag = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="aysa-tam-yedek-${dateTag}.json"`);
  res.send(JSON.stringify(bundle, null, 2));
});

app.post('/api/admin/backup-now', requireAuth, requireAdmin, async (req, res) => {
  const result = await runBackupSnapshot('manual');
  res.json({ success: true, ...result });
});

app.post('/api/admin/backup-restore', requireAuth, requireAdmin, (req, res) => {
  const bundle = req.body;
  if (!bundle || !bundle.database || !Array.isArray(bundle.database.users) || !Array.isArray(bundle.database.listings)) {
    return res.status(400).json({ error: 'Geçersiz yedek dosyası formatı.' });
  }

  // Restore uploaded images safely
  if (bundle.uploads && typeof bundle.uploads === 'object') {
    for (const [fileName, b64] of Object.entries(bundle.uploads)) {
      const safeName = path.basename(fileName);
      if (!ALLOWED_EXT.has(path.extname(safeName).toLowerCase())) continue;
      try {
        fs.writeFileSync(path.join(uploadsDir, safeName), Buffer.from(b64, 'base64'));
      } catch (err) {
        console.error('Restore upload error:', safeName, err);
      }
    }
  }

  const restored = {
    meta: bundle.database.meta || { version: 2, sessionSecret: getSessionSecret(req.db), lastWeeklyBackupAt: new Date().toISOString() },
    users: bundle.database.users,
    notifications: Array.isArray(bundle.database.notifications) ? bundle.database.notifications : [],
    listings: bundle.database.listings,
    demands: Array.isArray(bundle.database.demands) ? bundle.database.demands : []
  };
  writeDB(restored);
  res.json({
    success: true,
    listingsCount: restored.listings.length,
    demandsCount: restored.demands.length,
    usersCount: restored.users.length
  });
});

// Explicit 404s
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint bulunamadı' });
});

app.use('/uploads', (req, res) => {
  res.status(404).send('Fotoğraf bulunamadı');
});

// SPA Fallback
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Boot & Weekly Backup Scheduler
if (require.main === module) {
  readDB();
  runWeeklyBackupIfDue();
  setInterval(runWeeklyBackupIfDue, 6 * 60 * 60 * 1000);

  app.listen(PORT, '0.0.0.0', () => {
    const localIP = getLocalIP();
    console.log('====================================================');
    console.log('  🏢 AYSA GAYRİMENKUL PORTFÖY SİSTEMİ');
    console.log('====================================================');
    console.log(`  🖥️  Yerel:  http://localhost:${PORT}`);
    console.log(`  📱 Ağ:     http://${localIP}:${PORT}`);
    console.log('====================================================');
  });
}

module.exports = { app, readDB, writeDB, hashPassword, verifyPassword, calculateMatches };
