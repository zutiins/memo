import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-memo-backup-test-'));
process.env.NODE_ENV = 'test';
process.env.APP_PASSWORD = 'TestPa…026!';
process.env.SESSION_SECRET = 'test-s…7890';
process.env.DATABASE_PATH = path.join(tmpDir, 'test.sqlite');
process.env.BACKUP_DIR = path.join(tmpDir, 'backups');
process.env.BACKUP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

const { db, setSetting } = await import('../server/db.js');
const { runBackup, decryptBackup, encryptBackup } = await import('../server/backup.js');

const KEY_SECRET = 'Key-Should-Never-Leave-The-Snapshot';
const TOKEN_SECRET = 'amk_should_be_deleted_from_snapshots';
const PASSWORD_HASH = '$2a$12$dummyhashthatmustnotbe_exported_either';
const WEBHOOK_SECRET = 'https://internal-webhook.example/webhook-secret';
const MEMO_CONTENT = '待开会资料：季度报告终稿';
const ENTRY_CONTENT = '后续：确认 Q1 数字';

function readDecrypted(file) {
  const dbFile = path.join(tmpDir, `decrypted-${crypto.randomUUID()}.sqlite`);
  fs.writeFileSync(dbFile, decryptBackup(fs.readFileSync(file), process.env.BACKUP_ENCRYPTION_KEY));
  try {
    const database = new Database(dbFile, { readonly: true });
    try {
      return {
        settings: Object.fromEntries(database.prepare('SELECT key, value FROM settings').all().map((row) => [row.key, row.value])),
        memos: database.prepare('SELECT title, content FROM memos').all(),
        entries: database.prepare('SELECT content FROM memo_entries').all(),
        settingsRowCount: database.prepare('SELECT COUNT(*) AS count FROM settings').get().count,
      };
    } finally {
      database.close();
    }
  } finally {
    fs.rmSync(dbFile, { force: true });
  }
}

before(() => {
  setSetting('ai_api_key', KEY_SECRET);
  setSetting('external_api_token', TOKEN_SECRET);
  setSetting('app_password_hash', PASSWORD_HASH);
  setSetting('backup_webdav_password', 'webdav-should-be-deleted');
  setSetting('reminder_webhook_url', WEBHOOK_SECRET);
  setSetting('keep_visible_setting', 'still-present');
  db.prepare(`INSERT INTO memos (id,title,content,raw_draft,category,tags,created_at,updated_at) VALUES
    ('memo-1','会议',?,'', '日常杂事','[]','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`).run(MEMO_CONTENT);
  db.prepare(`INSERT INTO memo_entries (id,memo_id,content,created_at) VALUES ('entry-1','memo-1',?,'2026-01-02T00:00:00.000Z')`).run(ENTRY_CONTENT);
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('备份产物加密且不含账号、Token、密码哈希和 Webhook', async () => {
  setSetting('backup_keep', '1');
  const result = await runBackup();
  assert.match(result.file, /^ai-memo-\d{8}-\d{6}\.sqlite\.enc$/);
  assert.equal(result.size > 0, true);

  const encrypted = fs.readFileSync(path.join(process.env.BACKUP_DIR, result.file));
  assert.equal(encrypted.subarray(0, 5).toString('utf8'), 'AIMB1');
  for (const marker of [KEY_SECRET, TOKEN_SECRET, PASSWORD_HASH, WEBHOOK_SECRET, 'webdav-should-be-deleted']) {
    assert.equal(encrypted.includes(Buffer.from(marker)), false, `密文文件泄漏了 ${marker}`);
  }

  const decrypted = readDecrypted(path.join(process.env.BACKUP_DIR, result.file));
  for (const key of ['ai_api_key', 'external_api_token', 'app_password_hash', 'backup_webdav_password', 'reminder_webhook_url']) {
    assert.equal(decrypted.settings[key], undefined, `快照中仍有 ${key}`);
  }
  assert.equal(decrypted.settings.keep_visible_setting, 'still-present');
  assert.equal(decrypted.memos.length, 1);
  assert.equal(decrypted.memos[0].content, MEMO_CONTENT);
  assert.deepEqual(decrypted.entries, [{ content: ENTRY_CONTENT }]);
});

test('VACUUM 后敏感内容字节已从磁盘删除', async () => {
  const result = await runBackup();
  const decryptedPath = path.join(tmpDir, `raw-${crypto.randomUUID()}.sqlite`);
  fs.writeFileSync(decryptedPath, decryptBackup(fs.readFileSync(path.join(process.env.BACKUP_DIR, result.file)), process.env.BACKUP_ENCRYPTION_KEY));
  const raw = fs.readFileSync(decryptedPath);
  for (const marker of [KEY_SECRET, TOKEN_SECRET, PASSWORD_HASH, WEBHOOK_SECRET]) {
    assert.equal(raw.includes(Buffer.from(marker)), false, `明文快照残留字节：${marker}`);
  }
  fs.rmSync(decryptedPath, { force: true });
});

test('错误密钥与损坏密文都会被拒绝', () => {
  const plain = encryptBackup(Buffer.from('hello'), process.env.BACKUP_ENCRYPTION_KEY);
  assert.throws(() => decryptBackup(plain, 'a'.repeat(64)), /不能解密|解密|密钥/);
  const tampered = Buffer.from(plain);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBackup(tampered, process.env.BACKUP_ENCRYPTION_KEY), /解密|损坏|认证|auth/i);
  assert.throws(() => decryptBackup(Buffer.from('not-a-backup')), /不是 AI Memo|损坏/);
});

test('本地快照按保留数清理旧文件', async () => {
  const dir = process.env.BACKUP_DIR;
  fs.writeFileSync(path.join(dir, 'ai-memo-20250101T000000.sqlite.enc'), Buffer.from('legacy-one'));
  fs.writeFileSync(path.join(dir, 'ai-memo-20250102T000000.sqlite.enc'), Buffer.from('legacy-two'));
  const before = fs.readdirSync(dir).filter((name) => name.endsWith('.sqlite.enc')).length;
  const result = await runBackup();
  const left = fs.readdirSync(dir).filter((name) => name.endsWith('.sqlite.enc')).sort();
  assert.equal(left.length, 1, `keep=1 后目录应只剩一个文件，实际 ${left.length}`);
  assert.equal(left[0], result.file);
  assert.equal(before, 3);
});

test('加密产物权限为 0600', async () => {
  const result = await runBackup();
  const mode = fs.statSync(path.join(process.env.BACKUP_DIR, result.file)).mode & 0o777;
  assert.equal(mode, 0o600);
});
