import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-memo-reminder-test-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test.sqlite');
process.env.APP_PASSWORD = 'TestPassword_2026!';
process.env.SESSION_SECRET = 'test-secret-not-used';

const { db } = await import('../server/db.js');
const { startReminderLoop } = await import('../server/reminder.js');

let timer;

before(() => {
  db.prepare(`INSERT INTO memos
    (id, title, content, raw_draft, category, tags, remind_at, created_at, updated_at)
    VALUES ('rem-1', '测试提醒', '内容', '', '日常杂事', '[]', '2026-12-16 09:00', ?, ?)`)
    .run(new Date().toISOString(), new Date().toISOString());
});

after(() => {
  if (timer) clearInterval(timer);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('B7 慢推送期间重复 tick 只发送一次', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  timer = startReminderLoop({
    send: async () => { calls += 1; await gate; },
    now: () => '2026-12-17 08:45',
  });

  const first = timer.tick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = timer.tick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1, '第一轮推送尚未完成时第二轮不应再次发送');

  release();
  await Promise.all([first, second]);

  assert.equal(calls, 1);
  const row = db.prepare('SELECT reminded_at FROM memos WHERE id = ?').get('rem-1');
  assert.ok(row.reminded_at, '推送成功后应标记 reminded_at');
});

