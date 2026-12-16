import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const databasePath = process.env.DATABASE_PATH || './data/ai-memo.sqlite';
fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS memos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    raw_draft TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL CHECK(category IN ('账号上下文', '日常杂事')),
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_memos_category ON memos(category);
  CREATE INDEX IF NOT EXISTS idx_memos_updated_at ON memos(updated_at DESC);
`);

/**
 * 安全迁移：只做增量 ADD COLUMN / CREATE TABLE IF NOT EXISTS，
 * 绝不重建表、绝不删除已有数据。
 */
function hasColumn(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);
}

function addColumnIfMissing(table, column, definition) {
  if (!hasColumn(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// v2：提醒时间、置顶、归档、已推送标记、待发图片
addColumnIfMissing('memos', 'remind_at', 'TEXT');
addColumnIfMissing('memos', 'reminded_at', 'TEXT');
addColumnIfMissing('memos', 'is_pinned', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('memos', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('memos', 'image_data', 'TEXT');
// v3：允许单条备忘退出 AI 搜索与后续 AI 问答。
addColumnIfMissing('memos', 'no_ai', 'INTEGER NOT NULL DEFAULT 0');

db.exec(`
  CREATE TABLE IF NOT EXISTS memo_entries (
    id TEXT PRIMARY KEY,
    memo_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_memo_entries_memo_id ON memo_entries(memo_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_memos_remind_at ON memos(remind_at);
  CREATE INDEX IF NOT EXISTS idx_memos_pinned ON memos(is_pinned DESC, is_archived, updated_at DESC);
`);

export function parseEntry(row) {
  if (!row) return null;
  return { id: row.id, memo_id: row.memo_id, content: row.content, created_at: row.created_at };
}

export function entriesForMemoIds(ids) {
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT * FROM memo_entries WHERE memo_id IN (${placeholders}) ORDER BY created_at ASC`).all(...ids);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.memo_id)) map.set(row.memo_id, []);
    map.get(row.memo_id).push(parseEntry(row));
  }
  return map;
}

/** 当前 Asia/Shanghai 时间，格式 YYYY-MM-DD HH:mm，用于 remind_at 比较。 */
export function shanghaiNow() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date());
}

export function parseMemo(row) {
  if (!row) return null;
  let tags = [];
  try { tags = JSON.parse(row.tags || '[]'); } catch { tags = []; }
  return {
    ...row,
    tags: Array.isArray(tags) ? tags : [],
    is_pinned: Number(row.is_pinned) ? 1 : 0,
    is_archived: Number(row.is_archived) ? 1 : 0,
    no_ai: Number(row.no_ai) ? 1 : 0,
    remind_at: row.remind_at || null,
    reminded_at: row.reminded_at || null,
  };
}

export function getSetting(key, fallback = '') {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? fallback;
}

export function setSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value ?? ''), new Date().toISOString());
}
