import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-memo-test-'));
process.env.NODE_ENV = 'test';
process.env.APP_PASSWORD = 'TestPassword_2026!';
process.env.SESSION_SECRET = 'test-session-secret-value-1234567890';
process.env.DATABASE_PATH = path.join(tmpDir, 'test.sqlite');
// 保持高于旧 10MB 限制，且用较小值验证 B3 的超限 413 分支；生产默认仍为 90MB。
process.env.IMPORT_MAX_BYTES = String(13 * 1024 * 1024);

const { default: app } = await import('../server/index.js');
const { resetFailureCounters } = await import('../server/rate-limit.js');
const request = (await import('supertest')).default;

let agent;

before(() => {
  agent = request.agent(app);
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('未登录时拒绝访问备忘列表', async () => {
  const res = await request(app).get('/api/memos');
  assert.equal(res.status, 401);
});

test('S1 响应包含安全头，CSP 只允许本站、data 和 blob 图片', async () => {
  const res = await request(app).get('/api/memos');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
  const csp = res.headers['content-security-policy'];
  assert.ok(csp);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.doesNotMatch(csp, /img-src[^;]*https:/);
});

test('错误密码无法登录', async () => {
  const res = await request(app).post('/api/auth/login').send({ password: 'wrong-password' });
  assert.equal(res.status, 401);
});

test('正确密码可以登录并保持会话', async () => {
  const login = await agent.post('/api/auth/login').send({ password: process.env.APP_PASSWORD, remember: true });
  assert.equal(login.status, 200);
  assert.match(login.headers['set-cookie'][0], /HttpOnly/i);
  const session = await agent.get('/api/auth/session');
  assert.equal(session.status, 200);
});

test('S2 旧 Token 自动迁移为哈希且保持外部录入可用', async () => {
  const { getSetting, setSetting } = await import('../server/db.js');
  const legacyToken = 'amk_legacy_token_for_migration_test_1234567890';
  setSetting('external_api_token', legacyToken);
  const settings = await agent.get('/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.body.externalApiEnabled, true);
  assert.equal(settings.body.externalApiTokenMasked, `${legacyToken.slice(0, 8)}••••`);
  assert.equal(JSON.stringify(settings.body).includes(legacyToken), false);
  assert.equal(getSetting('external_api_token', ''), '');
  assert.match(getSetting('external_api_token_hash', ''), /^[a-f0-9]{64}$/);
  const created = await request(app).post('/api/external/memos')
    .set('Authorization', `Bearer ${legacyToken}`)
    .send({ text: 'S2 迁移兼容性测试' });
  assert.equal(created.status, 201);
  await agent.delete(`/api/memos/${created.body.memo.id}`);
  assert.equal((await request(app).post('/api/external/memos')
    .set('Authorization', 'Bearer invalid-token').send({ text: '不得创建' })).status, 401);
});

test('S2 新 Token 只在生成时显示一次，轮换后旧 Token 失效', async () => {
  const { getSetting } = await import('../server/db.js');
  const first = await agent.post('/api/settings/external-token');
  assert.equal(first.status, 200);
  assert.match(first.body.token, /^amk_[a-f0-9]{48}$/);
  assert.equal(getSetting('external_api_token', ''), '');
  assert.equal(getSetting('external_api_token_hash', '').length, 64);
  const settings = await agent.get('/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(JSON.stringify(settings.body).includes(first.body.token), false);
  assert.equal(settings.body.externalApiTokenMasked, `${first.body.token.slice(0, 8)}••••`);
  const second = await agent.post('/api/settings/external-token');
  assert.equal(second.status, 200);
  assert.notEqual(second.body.token, first.body.token);
  const rejected = await request(app).post('/api/external/memos')
    .set('Authorization', `Bearer ${first.body.token}`)
    .send({ text: '旧 Token 不得写入' });
  assert.equal(rejected.status, 401);
  const accepted = await request(app).post('/api/external/memos')
    .set('Authorization', `Bearer ${second.body.token}`)
    .send({ text: 'S2 新 Token 录入测试' });
  assert.equal(accepted.status, 201);
  await agent.delete(`/api/memos/${accepted.body.memo.id}`);
});

test('S3 修改 AI Base URL 必须同时提供新 API Key，拒绝时配置保持不变', async () => {
  const { getSetting } = await import('../server/db.js');
  const originalUrl = 'http://ai-original.invalid/v1';
  const replacementUrl = 'http://ai-replacement.invalid/v1';
  const initial = await agent.put('/api/settings').send({ baseUrl: originalUrl, apiKey: 'original-test-key', model: 'original-model' });
  assert.equal(initial.status, 200);
  const rejected = await agent.put('/api/settings').send({ baseUrl: replacementUrl, model: 'should-not-save' });
  assert.equal(rejected.status, 400);
  assert.equal(getSetting('ai_base_url'), originalUrl);
  assert.equal(getSetting('ai_api_key'), 'original-test-key');
  assert.equal(getSetting('ai_model'), 'original-model');
  const unchanged = await agent.put('/api/settings').send({ baseUrl: originalUrl, model: 'updated-model' });
  assert.equal(unchanged.status, 200);
  assert.equal(getSetting('ai_api_key'), 'original-test-key');
  const changed = await agent.put('/api/settings').send({ baseUrl: replacementUrl, apiKey: 'replacement-test-key' });
  assert.equal(changed.status, 200);
  assert.equal(getSetting('ai_base_url'), replacementUrl);
  assert.equal(getSetting('ai_api_key'), 'replacement-test-key');
  const rejectedClear = await agent.put('/api/settings').send({ baseUrl: originalUrl, apiKey: 'another-test-key', clearApiKey: true });
  assert.equal(rejectedClear.status, 400);
  assert.equal(getSetting('ai_base_url'), replacementUrl);
  assert.equal(getSetting('ai_api_key'), 'replacement-test-key');
  const reset = await agent.put('/api/settings').send({ baseUrl: '', clearApiKey: true, model: '' });
  assert.equal(reset.status, 200);
});

test('创建、检索、更新与删除备忘', async () => {
  const created = await agent.post('/api/memos').send({
    title: '设计插件试用',
    content: '- 绑定工作邮箱\n- 月底取消续费',
    raw_draft: '上周注册了一个设计插件，月底记得取消',
    category: '账号上下文',
    tags: ['订阅', '续费'],
  });
  assert.equal(created.status, 201);
  const id = created.body.memo.id;

  const byKeyword = await agent.get('/api/memos').query({ q: '取消续费' });
  assert.equal(byKeyword.body.memos.length, 1);

  const byRawDraft = await agent.get('/api/memos').query({ q: '上周注册' });
  assert.equal(byRawDraft.body.memos.length, 1);

  const byTag = await agent.get('/api/memos').query({ tag: '续费' });
  assert.equal(byTag.body.memos.length, 1);

  const updated = await agent.put(`/api/memos/${id}`).send({ title: '设计插件试用（已取消）' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.memo.title, '设计插件试用（已取消）');

  const tags = await agent.get('/api/tags');
  assert.deepEqual(tags.body.tags.map((item) => item.name).sort(), ['续费', '订阅'].sort());

  const removed = await agent.delete(`/api/memos/${id}`);
  assert.equal(removed.status, 200);
  const empty = await agent.get('/api/memos');
  assert.equal(empty.body.memos.length, 0);
});

test('B8 LIKE 搜索将百分号、下划线和反斜杠视为普通字符', async () => {
  const fixtures = [
    { title: 'B8 100% 完成', content: '百分号内容', tags: ['折扣50%'] },
    { title: 'B8 a_b 标识', content: '下划线内容', tags: ['分类_a'] },
    { title: 'B8 中文 English 示例', content: '普通文字', tags: ['常规标签'] },
    { title: 'B8 路径', content: '路径 C:\\memo', tags: ['路径\\备份'] },
  ];
  const ids = [];
  try {
    for (const fixture of fixtures) {
      const created = await agent.post('/api/memos').send(fixture);
      assert.equal(created.status, 201);
      ids.push(created.body.memo.id);
    }
    async function search(q) {
      const res = await agent.get('/api/memos').query({ q });
      assert.equal(res.status, 200);
      return res.body.memos.filter((memo) => ids.includes(memo.id)).map((memo) => memo.id);
    }
    assert.deepEqual(await search('%'), [ids[0]]);
    assert.deepEqual(await search('_'), [ids[1]]);
    assert.deepEqual(await search('\\'), [ids[3]]);
    assert.deepEqual(await search('中文'), [ids[2]]);
    assert.deepEqual(await search('English'), [ids[2]]);

    const byTag = await agent.get('/api/memos').query({ tag: '折扣50%' });
    assert.deepEqual(byTag.body.memos.map((memo) => memo.id), [ids[0]]);
    const byUnderscoreTag = await agent.get('/api/memos').query({ tag: '分类_a' });
    assert.deepEqual(byUnderscoreTag.body.memos.map((memo) => memo.id), [ids[1]]);
    const bySlashTag = await agent.get('/api/memos').query({ tag: '路径\\备份' });
    assert.deepEqual(bySlashTag.body.memos.map((memo) => memo.id), [ids[3]]);

    const renamed = await agent.post('/api/tags/rename').send({ source: '折扣50%', target: '折扣已改名' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.updated, 1);
    const detail = await agent.get(`/api/memos/${ids[0]}`);
    assert.deepEqual(detail.body.memo.tags, ['折扣已改名']);
    const renameUnderscore = await agent.post('/api/tags/rename').send({ source: '分类_a', target: '分类已改名' });
    assert.equal(renameUnderscore.status, 200);
    assert.equal(renameUnderscore.body.updated, 1);
    const renameSlash = await agent.post('/api/tags/rename').send({ source: '路径\\备份', target: '路径已改名' });
    assert.equal(renameSlash.status, 200);
    assert.equal(renameSlash.body.updated, 1);
  } finally {
    for (const id of ids) await agent.delete(`/api/memos/${id}`);
  }
});

test('B11 单条详情和图片接口均要求登录，不存在的详情返回 404', async () => {
  assert.equal((await request(app).get('/api/memos/missing-detail')).status, 401);
  assert.equal((await request(app).get('/api/memos/missing-detail/image')).status, 401);
  assert.equal((await agent.get('/api/memos/missing-detail')).status, 404);
});

test('JSON 备份包含原文且不包含密钥', async () => {
  await agent.post('/api/memos').send({
    title: '备份测试',
    content: '- 正文',
    raw_draft: '原始草稿内容',
    category: '日常杂事',
    tags: ['备份'],
  });
  const res = await agent.get('/api/backup/json');
  assert.equal(res.status, 200);
  assert.match(res.text, /原始草稿内容/);
  assert.doesNotMatch(res.text, /TestPassword_2026/);
  assert.doesNotMatch(res.text, /apiKey/i);
});

test('自动备份开关可以保存并重新读取', async () => {
  const enabled = await agent.put('/api/settings').send({ backupEnabled: true });
  assert.equal(enabled.status, 200);
  const enabledSettings = await agent.get('/api/settings');
  assert.equal(enabledSettings.status, 200);
  assert.equal(enabledSettings.body.backup.enabled, true);

  const disabled = await agent.put('/api/settings').send({ backupEnabled: false });
  assert.equal(disabled.status, 200);
  const disabledSettings = await agent.get('/api/settings');
  assert.equal(disabledSettings.status, 200);
  assert.equal(disabledSettings.body.backup.enabled, false);
});

test('Markdown 备份返回可解压的 zip', async () => {
  const res = await agent.get('/api/backup/markdown').buffer(true).parse((response, callback) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('end', () => callback(null, Buffer.concat(chunks)));
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.subarray(0, 2).toString(), 'PK');
});

test('B4 导入仅用较新的同 ID 备忘覆盖，并只补缺失的追加记录', async () => {
  const payload = {
    version: 1,
    memos: [
      {
        id: 'fixed-id-1', title: '导入一', content: '- a', raw_draft: '原文一', category: '日常杂事', tags: ['导入'],
        no_ai: true, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z',
        entries: [{ id: 'fixed-entry-1', content: '原追加记录', created_at: '2026-01-01T01:00:00.000Z' }],
      },
      {
        id: 'fixed-id-1', title: '较旧内容', content: '- old', raw_draft: '旧原文', category: '日常杂事', tags: ['旧'],
        created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
        entries: [
          { id: 'fixed-entry-1', content: '不应覆盖', created_at: '2026-01-01T02:00:00.000Z' },
          { id: 'fixed-entry-2', content: '新追加记录', created_at: '2026-01-01T03:00:00.000Z' },
        ],
      },
      {
        id: 'fixed-id-1', title: '导入一（更新）', content: '- b', raw_draft: '原文一', category: '日常杂事', tags: ['导入'],
        created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-03T00:00:00.000Z',
      },
    ],
  };
  const res = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(payload)), 'backup.json');
  assert.equal(res.status, 200);
  assert.deepEqual(
    { added: res.body.added, updated: res.body.updated, skipped: res.body.skipped },
    { added: 1, updated: 1, skipped: 1 },
  );
  const list = await agent.get('/api/memos').query({ q: '导入一' });
  assert.equal(list.body.memos.length, 1);
  assert.equal(list.body.memos[0].title, '导入一（更新）');
  assert.equal(list.body.memos[0].no_ai, 1);
  assert.deepEqual(
    list.body.memos[0].entries.map(({ id, content }) => ({ id, content })),
    [
      { id: 'fixed-entry-1', content: '原追加记录' },
      { id: 'fixed-entry-2', content: '新追加记录' },
    ],
  );
});

const tinyPng = 'data:image/png;base64,iVBORw0KGgo=';

test('B5 现有版本导出的文件可以完整导回', async () => {
  const created = await agent.post('/api/memos').send({
    title: '现有版本导出', content: '- 正文', raw_draft: '原文', category: '日常杂事',
    tags: ['导出'], remind_at: '2026-06-01 09:00', image_data: tinyPng,
  });
  assert.equal(created.status, 201);
  const exported = await agent.get('/api/backup/json');
  assert.equal(exported.status, 200);
  const backup = JSON.parse(exported.text);
  await agent.delete(`/api/memos/${created.body.memo.id}`);
  const restored = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(backup)), 'backup.json');
  assert.equal(restored.status, 200);
  const list = await agent.get('/api/memos').query({ q: '现有版本导出' });
  assert.equal(list.body.memos.length, 1);
  assert.equal(list.body.memos[0].has_image, true);
  assert.equal(list.body.memos[0].remind_at, '2026-06-01 09:00');
  const detail = await agent.get(`/api/memos/${created.body.memo.id}`);
  assert.equal(detail.body.memo.image_data, tinyPng);
});

test('B5 旧版本导出和缺少可选字段的文件都能导入', async () => {
  const payload = {
    memos: [
      { id: 'legacy-1', title: '旧版备忘', content: '- 旧内容', rawDraft: '旧原文', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'legacy-2', title: '最小备忘' },
    ],
  };
  const res = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(payload)), 'backup.json');
  assert.equal(res.status, 200);
  const list = await agent.get('/api/memos').query({ q: '旧版备忘' });
  assert.equal(list.body.memos.length, 1);
  assert.equal(list.body.memos[0].raw_draft, '旧原文');
  const minimal = await agent.get('/api/memos').query({ q: '最小备忘' });
  assert.equal(minimal.body.memos.length, 1);
});

test('B5 任一条不合法时整批回滚并说明原因', async () => {
  const before = await agent.get('/api/memos').query({ q: 'B5 回滚' });
  const payload = {
    memos: [
      { id: 'b5-rollback', title: 'B5 回滚', content: '- 不应写入', updated_at: '2026-01-01T00:00:00.000Z' },
      { id: 'b5-bad', title: '坏数据', tags: '不是数组' },
    ],
  };
  const res = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(payload)), 'backup.json');
  assert.equal(res.status, 400);
  assert.match(res.body.error, /第 2 条备忘的 tags 必须是数组/);
  const after = await agent.get('/api/memos').query({ q: 'B5 回滚' });
  assert.equal(after.body.memos.length, before.body.memos.length);
});

test('B6 无效提醒日期被接口拒绝，数据库中已有无效时间只报告数量', async () => {
  const invalidDate = await agent.post('/api/memos').send({ title: '无效提醒', content: '测试', remind_at: '2026-02-31 09:00' });
  assert.equal(invalidDate.status, 400);
  const invalidTime = await agent.post('/api/memos').send({ title: '无效时间', content: '测试', remind_at: '2026-06-01 24:00' });
  assert.equal(invalidTime.status, 400);
  const { db } = await import('../server/db.js');
  const { normalizeShanghaiMinute } = await import('../server/datetime.js');
  db.prepare("INSERT INTO memos (id,title,content,raw_draft,category,remind_at,created_at,updated_at) VALUES ('invalid-existing','已有无效时间','测试','','日常杂事','2026-02-31 09:00','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  const invalidCount = db.prepare('SELECT remind_at FROM memos WHERE remind_at IS NOT NULL').all()
    .filter(({ remind_at }) => normalizeShanghaiMinute(remind_at) === null).length;
  assert.equal(invalidCount, 1);
  const untouched = db.prepare('SELECT remind_at FROM memos WHERE id = ?').get('invalid-existing');
  assert.equal(untouched.remind_at, '2026-02-31 09:00');
});

test('B6 AI 返回无效提醒日期时置空，有效时间保留', async () => {
  await agent.put('/api/settings').send({ baseUrl: 'http://ai-test.invalid/v1', apiKey: 'test-key', model: 'test-model' });
  const realFetch = globalThis.fetch;
  const fakeAiJson = (remindAt) => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ title: 'AI 整理', content: '- 内容', category: '日常杂事', tags: ['测试'], remind_at: remindAt }) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    globalThis.fetch = async () => fakeAiJson('2026-02-31 09:00');
    const invalid = await agent.post('/api/ai/polish').send({ rawDraft: '草稿', instruction: '' });
    assert.equal(invalid.status, 200);
    assert.equal(invalid.body.remind_at, null);
    assert.equal(invalid.body.title, 'AI 整理');
    globalThis.fetch = async () => fakeAiJson('2026-03-01 09:00');
    const valid = await agent.post('/api/ai/polish').send({ rawDraft: '草稿', instruction: '' });
    assert.equal(valid.status, 200);
    assert.equal(valid.body.remind_at, '2026-03-01 09:00');
  } finally {
    globalThis.fetch = realFetch;
    await agent.put('/api/settings').send({ baseUrl: '', apiKey: '', model: '', clearApiKey: true });
  }
});

test('B3 超过旧 10MB 限制的图片备份可以导入', async () => {
  const imageData = `data:image/png;base64,${'A'.repeat(6 * 1024 * 1024)}`;
  const payload = {
    version: 2,
    memos: [
      { id: 'b3-large-1', title: '大图一', content: 'a', image_data: imageData, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
      { id: 'b3-large-2', title: '大图二', content: 'b', image_data: imageData, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
    ],
  };
  const res = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(payload)), 'large-backup.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.added, 2);
  const restored = await agent.get('/api/memos').query({ q: '大图' });
  assert.equal(restored.body.memos.length, 2);
  assert.ok(restored.body.memos.every((memo) => memo.has_image === true));
  assert.ok(restored.body.memos.every((memo) => !Object.hasOwn(memo, 'image_data')));
  await agent.delete('/api/memos/b3-large-1');
  await agent.delete('/api/memos/b3-large-2');
});

test('B3 可配置导入上限超限时返回 413 且不写入数据', async () => {
  const before = (await agent.get('/api/memos').query({ archived: 'all' })).body.memos.length;
  const imageData = `data:image/png;base64,${'A'.repeat(14 * 1024 * 1024)}`;
  const payload = { version: 2, memos: [{
    id: 'b3-over-limit', title: '不应导入', content: 'x', image_data: imageData,
    created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  }] };
  const res = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(payload)), 'over-limit.json');
  assert.equal(res.status, 413);
  assert.match(res.body.error, /上限/);
  const after = (await agent.get('/api/memos').query({ archived: 'all' })).body.memos.length;
  assert.equal(after, before);
});

test('B3 导出后清空临时库再导入，可完整还原图片和追加记录', async () => {
  const created = await agent.post('/api/memos').send({
    title: 'B3 空库还原', content: '- 正文', raw_draft: '原始草稿', category: '账号上下文',
    tags: ['导入还原'], image_data: 'data:image/png;base64,iVBORw0KGgo=',
  });
  assert.equal(created.status, 201);
  const memoId = created.body.memo.id;
  const entry = await agent.post(`/api/memos/${memoId}/entries`).send({ content: '追加记录内容' });
  assert.equal(entry.status, 201);
  const exported = await agent.get('/api/backup/json');
  assert.equal(exported.status, 200);
  const fullBackup = JSON.parse(exported.text);
  // Earlier B6 deliberately inserts one legacy-invalid reminder to verify it is only
  // reported, not mutated. Isolate this B3 round-trip fixture from that unrelated row.
  const expected = fullBackup.memos.find((memo) => memo.id === memoId);
  assert.ok(expected);
  const backup = { version: fullBackup.version, exportedAt: fullBackup.exportedAt, memos: [expected] };

  await agent.delete(`/api/memos/${memoId}`);
  assert.equal((await agent.get('/api/memos').query({ q: 'B3 空库还原' })).body.memos.length, 0);

  const restored = await agent.post('/api/backup/import').attach('file', Buffer.from(JSON.stringify(backup)), 'roundtrip.json');
  assert.equal(restored.status, 200);
  assert.equal(restored.body.added, 1);
  const result = await agent.get('/api/memos').query({ q: 'B3 空库还原' });
  assert.equal(result.body.memos.length, 1);
  assert.equal(result.body.memos[0].has_image, true);
  const detail = await agent.get(`/api/memos/${memoId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.memo.image_data, expected.image_data);
  assert.deepEqual(result.body.memos[0].entries.map((item) => item.content), expected.entries.map((item) => item.content));
  assert.equal(result.body.memos[0].raw_draft, '原始草稿');
});

test('B11 列表分页不返回图片 base64，图片接口提供二进制、ETag 和 no-cache', async () => {
  const created = await agent.post('/api/memos').send({
    title: 'B11 图片接口', content: '测试', image_data: tinyPng,
  });
  assert.equal(created.status, 201);
  const id = created.body.memo.id;
  const list = await agent.get('/api/memos').query({ q: 'B11 图片接口', limit: 1 });
  assert.equal(list.status, 200);
  assert.equal(list.body.memos[0].has_image, true);
  assert.equal(Object.hasOwn(list.body.memos[0], 'image_data'), false);
  assert.equal(typeof list.body.nextOffset, 'number');

  const image = await agent.get(`/api/memos/${id}/image`).buffer(true);
  assert.equal(image.status, 200);
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal(image.headers['cache-control'], 'no-cache');
  assert.ok(image.headers.etag);
  assert.deepEqual(image.body, Buffer.from('iVBORw0KGgo=', 'base64'));
  const cached = await agent.get(`/api/memos/${id}/image`).set('If-None-Match', image.headers.etag);
  assert.equal(cached.status, 304);

  const missing = await agent.get('/api/memos/no-such-memo/image');
  assert.equal(missing.status, 404);
  await agent.delete(`/api/memos/${id}`);
});

test('B11 列表支持稳定顺序、分页和筛选；单条详情不存在时为 404', async () => {
  const ids = [];
  for (const id of ['b11-page-a', 'b11-page-b', 'b11-page-c']) {
    const response = await agent.post('/api/memos').send({ id, title: 'B11 分页项', content: '页', created_at: '2026-01-01T00:00:00.000Z' });
    assert.equal(response.status, 201);
    ids.push(id);
  }
  const first = await agent.get('/api/memos').query({ q: 'B11 分页项', limit: 2, offset: 0 });
  assert.equal(first.body.memos.length, 2);
  assert.equal(first.body.hasMore, true);
  assert.deepEqual(first.body.memos.map((memo) => memo.id), ['b11-page-c', 'b11-page-b']);
  const second = await agent.get('/api/memos').query({ q: 'B11 分页项', limit: 2, offset: first.body.nextOffset });
  assert.deepEqual(second.body.memos.map((memo) => memo.id), ['b11-page-a']);
  assert.equal(second.body.hasMore, false);
  assert.equal((await agent.get('/api/memos/missing-b11')).status, 404);
  for (const id of ids) await agent.delete(`/api/memos/${id}`);
});

test('修改密码后其他旧会话失效，当前会话和新密码可用', async () => {
  const otherSession = request.agent(app);
  const otherLogin = await otherSession.post('/api/auth/login').send({ password: process.env.APP_PASSWORD });
  assert.equal(otherLogin.status, 200);

  const changed = await agent.put('/api/auth/password').send({
    currentPassword: process.env.APP_PASSWORD,
    newPassword: 'BrandNewPassword_2026!',
  });
  assert.equal(changed.status, 200);

  const currentSession = await agent.get('/api/memos');
  assert.equal(currentSession.status, 200);

  const invalidatedSession = await otherSession.get('/api/memos');
  assert.equal(invalidatedSession.status, 401);

  const oldLogin = await request(app).post('/api/auth/login').send({ password: process.env.APP_PASSWORD });
  assert.equal(oldLogin.status, 401);

  const newLogin = await request(app).post('/api/auth/login').send({ password: 'BrandNewPassword_2026!' });
  assert.equal(newLogin.status, 200);
});

test('登出后会话失效', async () => {
  await agent.post('/api/auth/logout');
  const res = await agent.get('/api/memos');
  assert.equal(res.status, 401);
});

test('登录失败达到阈值后被限速', async () => {
  resetFailureCounters();
  const isolated = request(app);
  for (let i = 0; i < 10; i += 1) {
    const failed = await isolated.post('/api/auth/login').send({ password: `obviously-fake-${i}` });
    assert.equal(failed.status, 401);
  }
  const blocked = await isolated.post('/api/auth/login').send({ password: 'obviously-fake-final' });
  assert.equal(blocked.status, 429);
});

test('未登录的大 JSON 请求在鉴权前被限制', async () => {
  const response = await request(app).post('/api/memos').send({ content: 'x'.repeat(101 * 1024) });
  assert.equal([401, 413].includes(response.status), true);
});
