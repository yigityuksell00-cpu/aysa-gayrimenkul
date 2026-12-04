const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function createStorage({ dataDir, buildDefaultDB, onNormalizeDB }) {
  const uploadsDir = path.join(dataDir, 'uploads');
  const backupsDir = path.join(dataDir, 'backups');
  const dbPath = path.join(dataDir, 'database.json');

  [dataDir, uploadsDir, backupsDir].forEach((dir) => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });

  const databaseUrl = process.env.DATABASE_URL ? process.env.DATABASE_URL.trim() : '';
  let pool = null;
  let pgReady = false;
  let memoryDB = null;

  function isPostgresActive() {
    return pgReady && !!pool;
  }

  function isCloudinaryActive() {
    return !!(
      process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
    );
  }

  function normalizeDBShape(parsed) {
    let changed = false;
    if (!parsed || typeof parsed !== 'object') {
      return { db: buildDefaultDB(), changed: true };
    }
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
      const def = buildDefaultDB();
      parsed.users = def.users;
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
    if (parsed.adminCredentials) {
      delete parsed.adminCredentials;
      changed = true;
    }
    if (typeof onNormalizeDB === 'function') {
      if (onNormalizeDB(parsed)) changed = true;
    }
    return { db: parsed, changed };
  }

  function readLocalDBSync() {
    try {
      if (!fs.existsSync(dbPath)) {
        const fresh = buildDefaultDB();
        writeLocalDBSync(fresh);
        return fresh;
      }
      const raw = fs.readFileSync(dbPath, 'utf8');
      const { db, changed } = normalizeDBShape(JSON.parse(raw));
      if (changed) writeLocalDBSync(db);
      return db;
    } catch (err) {
      console.error('Local database read error:', err);
      return buildDefaultDB();
    }
  }

  function writeLocalDBSync(data) {
    try {
      const tmpPath = dbPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmpPath, dbPath);
      return true;
    } catch (err) {
      console.error('Local database write error:', err);
      return false;
    }
  }

  async function initStorage() {
    if (!databaseUrl) {
      memoryDB = readLocalDBSync();
      return { mode: 'local' };
    }

    const isLocalPg = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
    pool = new Pool({
      connectionString: databaseUrl,
      ssl: isLocalPg ? false : { rejectUnauthorized: false }
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS aysa_kv (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS aysa_uploads (
        filename TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS aysa_backups (
        name TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    const res = await pool.query('SELECT value FROM aysa_kv WHERE key = $1', ['main_db']);
    if (res.rows.length > 0) {
      const { db, changed } = normalizeDBShape(res.rows[0].value);
      memoryDB = db;
      if (changed) {
        await pool.query(
          'UPDATE aysa_kv SET value = $1::jsonb, updated_at = NOW() WHERE key = $2',
          [JSON.stringify(db), 'main_db']
        );
      }
    } else {
      // Seed Postgres from local database.json if present, else fresh defaults
      const seed = readLocalDBSync();
      memoryDB = seed;
      await pool.query(
        'INSERT INTO aysa_kv (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()',
        ['main_db', JSON.stringify(seed)]
      );
    }

    pgReady = true;
    console.log('✅ PostgreSQL kalıcı veritabanı bağlantısı aktif.');
    return { mode: 'postgres' };
  }

  function readDB() {
    if (isPostgresActive() && memoryDB) {
      return memoryDB;
    }
    return readLocalDBSync();
  }

  async function writeDB(data) {
    memoryDB = data;
    if (isPostgresActive()) {
      await pool.query(
        'INSERT INTO aysa_kv (key, value, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()',
        ['main_db', JSON.stringify(data)]
      );
      return true;
    }
    return writeLocalDBSync(data);
  }

  async function uploadToCloudinary(buffer, mime, filename) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'aysa-portfoy';
    const publicId = filename.replace(/\.[^/.]+$/, '');

    const signStr = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(signStr).digest('hex');

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime }), filename);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: form
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Cloudinary upload failed: ${res.status} ${txt}`);
    }
    const json = await res.json();
    return json.secure_url;
  }

  async function saveUploadFile(filename, mime, buffer) {
    if (isCloudinaryActive()) {
      try {
        return await uploadToCloudinary(buffer, mime, filename);
      } catch (err) {
        console.error('Cloudinary error, falling back:', err);
      }
    }

    if (isPostgresActive()) {
      await pool.query(
        'INSERT INTO aysa_uploads (filename, mime, data) VALUES ($1, $2, $3) ON CONFLICT (filename) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data',
        [filename, mime || 'image/jpeg', buffer]
      );
      return `/uploads/${filename}`;
    }

    fs.writeFileSync(path.join(uploadsDir, filename), buffer);
    return `/uploads/${filename}`;
  }

  async function getUploadFile(filename) {
    const safeName = path.basename(filename);
    const localPath = path.join(uploadsDir, safeName);
    if (fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
      return { localPath };
    }
    if (isPostgresActive()) {
      const res = await pool.query('SELECT mime, data FROM aysa_uploads WHERE filename = $1', [safeName]);
      if (res.rows.length > 0) {
        return { mime: res.rows[0].mime, buffer: res.rows[0].data };
      }
    }
    return null;
  }

  async function listAllUploadsForBackup() {
    const uploadedFiles = {};
    if (isPostgresActive()) {
      const res = await pool.query('SELECT filename, data FROM aysa_uploads');
      for (const row of res.rows) {
        uploadedFiles[row.filename] = Buffer.from(row.data).toString('base64');
      }
    }
    try {
      const files = fs.readdirSync(uploadsDir);
      for (const f of files) {
        if (f === '.gitkeep' || uploadedFiles[f]) continue;
        const fullPath = path.join(uploadsDir, f);
        if (fs.statSync(fullPath).isFile()) {
          uploadedFiles[f] = fs.readFileSync(fullPath).toString('base64');
        }
      }
    } catch (err) {
      console.error('Backup uploads scan error:', err);
    }
    return uploadedFiles;
  }

  async function restoreUploadFiles(uploadsMap) {
    if (!uploadsMap || typeof uploadsMap !== 'object') return;
    for (const [fileName, b64] of Object.entries(uploadsMap)) {
      const safeName = path.basename(fileName);
      const ext = path.extname(safeName).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) continue;
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
      try {
        const buffer = Buffer.from(b64, 'base64');
        if (isPostgresActive()) {
          await pool.query(
            'INSERT INTO aysa_uploads (filename, mime, data) VALUES ($1, $2, $3) ON CONFLICT (filename) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data',
            [safeName, mime, buffer]
          );
        } else {
          fs.writeFileSync(path.join(uploadsDir, safeName), buffer);
        }
      } catch (err) {
        console.error('Restore upload error:', safeName, err);
      }
    }
  }

  async function saveBackupSnapshotToStore(fileName, bundle) {
    const jsonStr = JSON.stringify(bundle);
    const sizeBytes = Buffer.byteLength(jsonStr, 'utf8');

    if (isPostgresActive()) {
      await pool.query(
        'INSERT INTO aysa_backups (name, data, size_bytes) VALUES ($1, $2::jsonb, $3) ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes, created_at = NOW()',
        [fileName, jsonStr, sizeBytes]
      );
      await pool.query(`
        DELETE FROM aysa_backups
        WHERE name NOT IN (
          SELECT name FROM aysa_backups ORDER BY created_at DESC LIMIT 12
        )
      `);
      return { sizeBytes, jsonStr };
    }

    const targetPath = path.join(backupsDir, fileName);
    fs.writeFileSync(targetPath, jsonStr, 'utf8');
    try {
      const allBackups = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json')).sort().reverse();
      allBackups.slice(12).forEach((old) => {
        try { fs.unlinkSync(path.join(backupsDir, old)); } catch {}
      });
    } catch {}
    return { sizeBytes, jsonStr };
  }

  async function listBackupsFromStore() {
    if (isPostgresActive()) {
      const res = await pool.query('SELECT name, size_bytes, created_at FROM aysa_backups ORDER BY created_at DESC LIMIT 20');
      return res.rows.map((r) => ({
        name: r.name,
        sizeBytes: r.size_bytes,
        createdAt: new Date(r.created_at).toISOString()
      }));
    }
    try {
      return fs
        .readdirSync(backupsDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .reverse()
        .map((f) => {
          const st = fs.statSync(path.join(backupsDir, f));
          return { name: f, sizeBytes: st.size, createdAt: st.mtime.toISOString() };
        });
    } catch {
      return [];
    }
  }

  return {
    uploadsDir,
    backupsDir,
    dbPath,
    initStorage,
    readDB,
    writeDB,
    saveUploadFile,
    getUploadFile,
    listAllUploadsForBackup,
    restoreUploadFiles,
    saveBackupSnapshotToStore,
    listBackupsFromStore,
    isPostgresActive,
    isCloudinaryActive
  };
}

module.exports = { createStorage };
