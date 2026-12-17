/** 自动备份：脱敏 SQLite 快照 + AES-256-GCM 加密 + WebDAV 上传。 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { db, getSetting } from './db.js';

const SENSITIVE_SETTINGS = [
  'ai_api_key', 'external_api_token', 'external_api_token_hash', 'external_api_token_prefix', 'app_password_hash', 'backup_webdav_password', 'reminder_webhook_url',
];
const ENCRYPTED_EXTENSION = '.sqlite.enc';
const ENCRYPTION_HEADER = Buffer.from('AIMB1');

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '').replace('T', '-');

export function getBackupConfig() {
  return {
    enabled: getSetting('backup_enabled', process.env.BACKUP_ENABLED || 'false') === 'true',
    webdavUrl: getSetting('backup_webdav_url', process.env.BACKUP_WEBDAV_URL || ''),
    webdavUser: getSetting('backup_webdav_username', process.env.BACKUP_WEBDAV_USERNAME || ''),
    webdavPassword: getSetting('backup_webdav_password', process.env.BACKUP_WEBDAV_PASSWORD || ''),
    webdavDir: getSetting('backup_webdav_dir', process.env.BACKUP_WEBDAV_DIR || 'AI-Memo-Backups'),
    encryptionKey: process.env.BACKUP_ENCRYPTION_KEY || '',
    keep: Math.max(1, Number(getSetting('backup_keep', process.env.BACKUP_KEEP || '2')) || 2),
    intervalHours: Math.max(1, Number(getSetting('backup_interval_hours', process.env.BACKUP_INTERVAL_HOURS || '168')) || 168),
  };
}

function encryptionKey(value) {
  const text = String(value || '').trim();
  if (!/^[a-fA-F0-9]{64}$/.test(text)) {
    throw new Error('BACKUP_ENCRYPTION_KEY 必须是 64 位十六进制随机密钥');
  }
  return Buffer.from(text, 'hex');
}

export function encryptBackup(plain, keyValue) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(keyValue), iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([ENCRYPTION_HEADER, iv, cipher.getAuthTag(), encrypted]);
}

export function decryptBackup(encrypted, keyValue) {
  const source = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
  if (source.length < ENCRYPTION_HEADER.length + 28 || !source.subarray(0, ENCRYPTION_HEADER.length).equals(ENCRYPTION_HEADER)) {
    throw new Error('不是 AI Memo 加密备份文件或文件已损坏');
  }
  const offset = ENCRYPTION_HEADER.length;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(keyValue), source.subarray(offset, offset + 12));
    decipher.setAuthTag(source.subarray(offset + 12, offset + 28));
    return Buffer.concat([decipher.update(source.subarray(offset + 28)), decipher.final()]);
  } catch {
    throw new Error('备份解密失败：密钥错误或文件已损坏');
  }
}

function basicAuth(user, password) {
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
}

function davUrl(config, name = '') {
  const base = config.webdavUrl.trim().replace(/\/+$/, '');
  const dir = config.webdavDir.trim().replace(/^\/+|\/+$/g, '');
  return `${base}/${[dir, name].filter(Boolean).join('/')}`;
}

async function davRequest(config, url, options = {}) {
  return fetch(url, {
    ...options,
    headers: { Authorization: basicAuth(config.webdavUser, config.webdavPassword), ...(options.headers || {}) },
    signal: AbortSignal.timeout(60000),
  });
}

function backupDir() {
  const dir = process.env.BACKUP_DIR || path.resolve(process.cwd(), 'backups', 'auto');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function listLocal(dir) {
  return fs.readdirSync(dir)
    .filter((name) => name.startsWith('ai-memo-') && name.endsWith(ENCRYPTED_EXTENSION))
    .map((name) => ({ name, mtime: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

async function listRemote(config) {
  const response = await davRequest(config, `${davUrl(config)}/`, {
    method: 'PROPFIND', headers: { Depth: '1', 'Content-Type': 'application/xml' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/></d:prop></d:propfind>',
  });
  if (!response.ok) throw new Error(`列目录失败：HTTP ${response.status}`);
  const xml = await response.text();
  return [...new Set([...xml.matchAll(/<[^>]*href>([^<]+)</g)]
    .map((match) => decodeURIComponent(match[1]).split('/').filter(Boolean).pop() || '')
    .filter((name) => name.startsWith('ai-memo-') && name.endsWith(ENCRYPTED_EXTENSION)))];
}

async function ensureRemoteDir(config) {
  const response = await davRequest(config, `${davUrl(config)}/`, { method: 'MKCOL' });
  if (![201, 301, 405].includes(response.status)) throw new Error(`创建备份目录失败：HTTP ${response.status}`);
}

function pruneLocal(dir, keep) {
  const extra = listLocal(dir).slice(keep);
  for (const item of extra) fs.rmSync(path.join(dir, item.name), { force: true });
  return extra.map((item) => item.name);
}

async function pruneRemote(config, keep) {
  const extra = (await listRemote(config)).sort().reverse().slice(keep);
  for (const name of extra) await davRequest(config, davUrl(config, name), { method: 'DELETE' });
  return extra;
}

function sanitizeSnapshot(snapshotPath) {
  const snapshot = new Database(snapshotPath);
  try {
    const deleteSettings = snapshot.prepare(`DELETE FROM settings WHERE key IN (${SENSITIVE_SETTINGS.map(() => '?').join(',')})`);
    deleteSettings.run(...SENSITIVE_SETTINGS);
    snapshot.exec('VACUUM');
  } finally {
    snapshot.close();
  }
}

export async function runBackup() {
  const config = getBackupConfig();
  const dir = backupDir();
  const filename = `ai-memo-${stamp()}${ENCRYPTED_EXTENSION}`;
  const destination = path.join(dir, filename);
  const temporary = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-memo-backup-')), 'snapshot.sqlite');

  try {
    // better-sqlite3 backup produces a WAL-consistent snapshot before it is scrubbed.
    await db.backup(temporary);
    sanitizeSnapshot(temporary);
    fs.writeFileSync(destination, encryptBackup(fs.readFileSync(temporary), config.encryptionKey), { mode: 0o600 });

    const result = { stamp: filename.slice(8, 23), file: filename, size: fs.statSync(destination).size, uploaded: false, removedLocal: [], removedRemote: [], error: '' };
    if (config.webdavUrl && config.webdavUser && config.webdavPassword) {
      try {
        await ensureRemoteDir(config);
        const upload = await davRequest(config, davUrl(config, filename), {
          method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: fs.readFileSync(destination),
        });
        if (!upload.ok) throw new Error(`上传失败：HTTP ${upload.status}`);
        result.uploaded = true;
        result.removedRemote = await pruneRemote(config, config.keep);
      } catch (error) {
        result.error = error.message;
      }
    } else {
      result.error = '未配置 WebDAV，仅保留本机加密备份';
    }
    result.removedLocal = pruneLocal(dir, config.keep);
    console.log(`[backup] 快照 ${result.file}；${(result.size / 1024).toFixed(0)}KB${result.uploaded ? '；已上传坚果云' : ''}${result.error ? `；警告：${result.error}` : ''}`);
    return result;
  } finally {
    fs.rmSync(path.dirname(temporary), { recursive: true, force: true });
  }
}

/** 每小时检查一次是否到达备份间隔，避免重启后漏跑或重复跑。 */
export function startBackupLoop() {
  const stateFile = path.join(backupDir(), '.last-run');
  async function tick() {
    const config = getBackupConfig();
    if (!config.enabled) return;
    try {
      const last = fs.existsSync(stateFile) ? new Date(fs.readFileSync(stateFile, 'utf8').trim()).getTime() : 0;
      if (Date.now() - last < config.intervalHours * 3600_000) return;
      await runBackup();
      fs.writeFileSync(stateFile, new Date().toISOString(), { mode: 0o600 });
    } catch (error) { console.error('[backup] 失败：', error.message); }
  }
  const timer = setInterval(tick, 3600_000);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
  return timer;
}
