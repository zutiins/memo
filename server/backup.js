/** 自动备份：本机快照 + WebDAV 上传 + 独立调度，保留最近两个版本。 */
import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting, shanghaiNow } from './db.js';

const STAMP = () => {
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
};

export function getBackupConfig() {
  return {
    enabled: getSetting('backup_enabled', process.env.BACKUP_ENABLED || 'false') === 'true',
    webdavUrl: getSetting('backup_webdav_url', process.env.BACKUP_WEBDAV_URL || ''),
    webdavUser: getSetting('backup_webdav_username', process.env.BACKUP_WEBDAV_USERNAME || ''),
    webdavPassword: getSetting('backup_webdav_password', process.env.BACKUP_WEBDAV_PASSWORD || ''),
    webdavDir: getSetting('backup_webdav_dir', process.env.BACKUP_WEBDAV_DIR || 'AI-Memo-Backups'),
    keep: Math.max(1, Number(getSetting('backup_keep', process.env.BACKUP_KEEP || '2')) || 2),
    intervalHours: Math.max(1, Number(getSetting('backup_interval_hours', process.env.BACKUP_INTERVAL_HOURS || '168')) || 168),
  };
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
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: basicAuth(config.webdavUser, config.webdavPassword), ...(options.headers || {}) },
    signal: AbortSignal.timeout(60000),
  });
  return response;
}

function backupDir() {
  const dir = path.resolve(process.cwd(), 'backups', 'auto');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function listLocal(dir) {
  return fs.readdirSync(dir)
    .filter((name) => name.startsWith('ai-memo-') && name.endsWith('.sqlite'))
    .map((name) => ({ name, mtime: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

async function listRemote(config) {
  const response = await davRequest(config, `${davUrl(config)}/`, {
    method: 'PROPFIND',
    headers: { Depth: '1', 'Content-Type': 'application/xml' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/></d:prop></d:propfind>',
  });
  if (!response.ok) throw new Error(`列目录失败：HTTP ${response.status}`);
  const xml = await response.text();
  const names = [...xml.matchAll(/<[^>]*href>([^<]+)</g)]
    .map((match) => decodeURIComponent(match[1]))
    .map((href) => href.split('/').filter(Boolean).pop() || '')
    .filter((name) => name.startsWith('ai-memo-') && name.endsWith('.sqlite'));
  return [...new Set(names)];
}

async function ensureRemoteDir(config) {
  const response = await davRequest(config, `${davUrl(config)}/`, { method: 'MKCOL' });
  // 201 创建成功、405 已存在，其他视为失败
  if (![201, 405, 301].includes(response.status)) throw new Error(`创建备份目录失败：HTTP ${response.status}`);
}

function pruneLocal(dir, keep) {
  const extra = listLocal(dir).slice(keep);
  for (const item of extra) fs.rmSync(path.join(dir, item.name), { force: true });
  return extra.map((item) => item.name);
}

async function pruneRemote(config, keep) {
  const names = await listRemote(config);
  // 文件名含时间戳，字典序即时间序
  const extra = names.sort().reverse().slice(keep);
  for (const name of extra) await davRequest(config, davUrl(config, name), { method: 'DELETE' });
  return extra;
}

export async function runBackup() {
  const config = getBackupConfig();
  const dir = backupDir();
  const stamp = STAMP();
  const dbFile = path.join(dir, `ai-memo-${stamp}.sqlite`);

  // better-sqlite3 的 backup 是 WAL 安全的一致性快照
  await db.backup(dbFile);

  const result = { stamp, file: path.basename(dbFile), size: fs.statSync(dbFile).size, uploaded: false, removedLocal: [], removedRemote: [], error: '' };

  if (config.webdavUrl && config.webdavUser && config.webdavPassword) {
    try {
      await ensureRemoteDir(config);
      const upload = await davRequest(config, davUrl(config, path.basename(dbFile)), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: fs.readFileSync(dbFile),
      });
      if (!upload.ok) throw new Error(`上传失败：HTTP ${upload.status}`);
      result.uploaded = true;
      result.removedRemote = await pruneRemote(config, config.keep);
    } catch (error) {
      result.error = error.message;
    }
  } else {
    result.error = '未配置 WebDAV，仅保留本机备份';
  }

  result.removedLocal = pruneLocal(dir, config.keep);
  console.log(`[backup] ${congrats(result)}`);
  return result;
}

function congrats(result) {
  const parts = [`快照 ${result.file}`, `${(result.size / 1024).toFixed(0)}KB`];
  if (result.uploaded) parts.push('已上传坚果云');
  if (result.removedLocal.length) parts.push(`清理本机 ${result.removedLocal.length} 个旧版本`);
  if (result.removedRemote.length) parts.push(`清理云盘 ${result.removedRemote.length} 个旧版本`);
  if (result.error) parts.push(`警告：${result.error}`);
  return parts.join('；');
}

/** 每小时检查一次是否到达备份间隔，避免重启后漏跑或重复跑。 */
export function startBackupLoop() {
  const stateFile = path.join(process.cwd(), 'backups', 'auto', '.last-run');
  async function tick() {
    const config = getBackupConfig();
    if (!config.enabled) return;
    try {
      const last = fs.existsSync(stateFile) ? new Date(fs.readFileSync(stateFile, 'utf8').trim()).getTime() : 0;
      if (Date.now() - last < config.intervalHours * 3600_000) return;
      await runBackup();
      fs.writeFileSync(stateFile, new Date().toISOString());
    } catch (error) {
      console.error('[backup] 失败：', error.message);
    }
  }
  const timer = setInterval(tick, 3600_000);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
  return timer;
}
