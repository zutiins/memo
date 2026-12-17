import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import multer from 'multer';
import { ZipArchive } from 'archiver';
import { fileURLToPath } from 'node:url';
import { db, entriesForMemoIds, getSetting, parseMemo, setSetting, shanghaiNow } from './db.js';
import { changePassword, clearSession, issueSession, requireAuth, verifyPassword } from './auth.js';
import { chatCompletion, DEFAULT_SYSTEM_PROMPT, getAiConfig, polishDraft } from './ai.js';
import { getReminderConfig, sendReminder, startReminderLoop } from './reminder.js';
import { getBackupConfig, runBackup, startBackupLoop } from './backup.js';
import { buildExternalMemo, getExternalToken, requireExternalToken, rotateExternalToken } from './external.js';
import { createFailureLimiter } from './rate-limit.js';
import { buildAiSearchContext, pickAiSearchResults } from './ai-search.js';
import { isValidIsoDateTime, normalizeShanghaiMinute } from './datetime.js';

if (!process.env.APP_PASSWORD || !process.env.SESSION_SECRET) throw new Error('APP_PASSWORD 和 SESSION_SECRET 必须在 .env 中配置');

const app = express();
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_IMPORT_BYTES = 90 * 1024 * 1024;
// B3：默认 90MB；仅允许通过环境变量下调，便于测试且不意外放宽生产上限。
const configuredImportBytes = Number(process.env.IMPORT_MAX_BYTES);
const MAX_IMPORT_BYTES = Number.isFinite(configuredImportBytes) && configuredImportBytes > 0
  ? Math.min(configuredImportBytes, DEFAULT_MAX_IMPORT_BYTES)
  : DEFAULT_MAX_IMPORT_BYTES;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES } });
const dirname = path.dirname(fileURLToPath(import.meta.url));
const jsonDefault = express.json({ limit: '100kb' });
const jsonLarge = express.json({ limit: '15mb' });
const loginLimiter = createFailureLimiter();
const passwordLimiter = createFailureLimiter();
const externalLimiter = createFailureLimiter({ max: 30 });
app.disable('x-powered-by');
// S1：备忘正文可渲染 Markdown 图片；只允许本站、上传预览 data URL 与本地 Blob，
// 让外部图片链接无法被浏览器请求。
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
// The app is reached through Cloudflare Tunnel, which connects locally. Trust only
// the local hop so req.ip may use the forwarded client address safely.
app.set('trust proxy', (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip));
app.use(cookieParser());
app.use((req, res, next) => {
  const needsLargeBody = (req.method === 'POST' && req.path === '/api/ai/polish')
    || ((req.method === 'POST' || req.method === 'PUT') && /^\/api\/memos(?:\/[^/]+)?$/.test(req.path));
  return needsLargeBody ? next() : jsonDefault(req, res, next);
});

function attachEntries(memos) {
  const entries = entriesForMemoIds(memos.map((memo) => memo.id));
  return memos.map((memo) => ({ ...memo, entries: entries.get(memo.id) || [] }));
}

/** List responses must not carry potentially multi-megabyte image base64 data. */
function toMemoListItem(memo) {
  const { image_data, ...rest } = memo;
  return { ...rest, has_image: Boolean(image_data) };
}

function normalizeReminder(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) throw Object.assign(new Error('提醒时间格式应为 YYYY-MM-DD HH:mm'), { status: 400 });
  const normalized = normalizeShanghaiMinute(text);
  if (!normalized) throw Object.assign(new Error('提醒时间无效：该日期或时间不存在'), { status: 400 });
  return normalized;
}

function normalizeImage(imageData) {
  if (!imageData) return null;
  const text = String(imageData);
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(text)) {
    throw Object.assign(new Error('图片格式无效，仅支持 PNG、JPEG、WebP 或 GIF'), { status: 400 });
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_IMAGE_BYTES) throw Object.assign(new Error('图片不能超过 10MB'), { status: 413 });
  return text;
}

function isValidImageData(value) {
  return typeof value === 'string'
    && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value)
    && Buffer.byteLength(value, 'utf8') <= MAX_IMAGE_BYTES;
}

function isValidBackupTime(value) {
  return isValidIsoDateTime(value);
}

/** B5：导入前整批校验；只校验已存在的字段，缺少可选字段不算错误，未知字段忽略。 */
function validateBackup(backup) {
  if (typeof backup !== 'object' || backup === null || Array.isArray(backup)) return ['备份顶层必须是 JSON 对象'];
  if (!Array.isArray(backup.memos)) return ['备份文件无效：memos 必须是数组'];
  const errors = [];
  const timeFields = ['remind_at', 'reminded_at', 'created_at', 'createdAt', 'updated_at', 'updatedAt'];
  const stringFields = ['title', 'content', 'raw_draft', 'rawDraft', 'category'];
  const flagFields = ['is_pinned', 'is_archived', 'no_ai'];
  backup.memos.forEach((item, index) => {
    const label = `第 ${index + 1} 条备忘`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${label}必须是对象`);
      return;
    }
    if (item.id !== undefined && (typeof item.id !== 'string' || !item.id.trim())) errors.push(`${label}的 id 必须是非空字符串`);
    for (const field of stringFields) {
      if (item[field] !== undefined && typeof item[field] !== 'string') errors.push(`${label}的 ${field} 必须是字符串`);
    }
    if (typeof item.title === 'string' && item.title.length > 300) errors.push(`${label}的标题超过 300 字符`);
    for (const field of timeFields) {
      const value = item[field];
      if (value === undefined || value === null) continue;
      if (field === 'remind_at') {
        if (normalizeShanghaiMinute(value) === null) errors.push(`${label}的 remind_at 不是有效的 YYYY-MM-DD HH:mm 时间`);
        continue;
      }
      if (!isValidBackupTime(value)) errors.push(`${label}的 ${field} 不是有效时间`);
    }
    if (item.tags !== undefined) {
      if (!Array.isArray(item.tags)) errors.push(`${label}的 tags 必须是数组`);
      else item.tags.forEach((tag, tagIndex) => {
        if (typeof tag !== 'string') errors.push(`${label}的 tags[${tagIndex}] 必须是字符串`);
        else if (tag.length > 100) errors.push(`${label}的 tags[${tagIndex}] 超过 100 字符`);
      });
    }
    for (const field of flagFields) {
      const value = item[field];
      if (value === undefined) continue;
      if (typeof value !== 'boolean' && value !== 0 && value !== 1) errors.push(`${label}的 ${field} 必须是布尔值或 0/1`);
    }
    if (item.image_data !== undefined && item.image_data !== null && !isValidImageData(item.image_data)) {
      errors.push(`${label}的图片无效（仅支持 PNG、JPEG、WebP、GIF 且不超过 10MB）`);
    }
    if (item.entries !== undefined) {
      if (!Array.isArray(item.entries)) {
        errors.push(`${label}的 entries 必须是数组`);
      } else {
        item.entries.forEach((entry, entryIndex) => {
          const entryLabel = `${label}的追加记录 #${entryIndex + 1}`;
          if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
            errors.push(`${entryLabel}必须是对象`);
            return;
          }
          if (entry.id !== undefined && (typeof entry.id !== 'string' || !entry.id.trim())) errors.push(`${entryLabel}的 id 必须是非空字符串`);
          if (entry.content !== undefined && typeof entry.content !== 'string') errors.push(`${entryLabel}的 content 必须是字符串`);
          if (typeof entry.content === 'string' && entry.content.length > 10000) errors.push(`${entryLabel}的内容超过 10000 字符`);
          if (entry.created_at !== undefined && entry.created_at !== null && !isValidBackupTime(entry.created_at)) errors.push(`${entryLabel}的 created_at 不是有效时间`);
        });
      }
    }
  });
  return errors;
}

function createMemo(payload, { external = false } = {}) {
  const now = new Date().toISOString();
  const memo = {
    id: payload.id || crypto.randomUUID(),
    title: String(payload.title || '未命名备忘').trim().slice(0, 300),
    content: String(payload.content || '').trim(),
    raw_draft: String(payload.raw_draft || ''),
    category: payload.category === '账号上下文' ? '账号上下文' : '日常杂事',
    tags: [...new Set((Array.isArray(payload.tags) ? payload.tags : []).map(String).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12),
    remind_at: normalizeReminder(payload.remind_at),
    reminded_at: null,
    is_pinned: payload.is_pinned ? 1 : 0,
    is_archived: payload.is_archived ? 1 : 0,
    no_ai: payload.no_ai ? 1 : 0,
    image_data: normalizeImage(payload.image_data),
    created_at: payload.created_at || now,
    updated_at: now,
  };
  db.prepare(`INSERT INTO memos
    (id,title,content,raw_draft,category,tags,remind_at,reminded_at,is_pinned,is_archived,no_ai,image_data,created_at,updated_at)
    VALUES (@id,@title,@content,@raw_draft,@category,@tags,@remind_at,@reminded_at,@is_pinned,@is_archived,@no_ai,@image_data,@created_at,@updated_at)`)
    .run({ ...memo, tags: JSON.stringify(memo.tags) });
  return { ...memo, entries: [], polished: external ? payload.polished : undefined, warning: external ? payload.warning : undefined };
}

function getMemo(id) {
  const memo = parseMemo(db.prepare('SELECT * FROM memos WHERE id = ?').get(id));
  return memo ? attachEntries([memo])[0] : null;
}

// External API is independent from browser cookie authentication.
app.post('/api/external/memos', requireExternalToken, async (req, res, next) => {
  if (externalLimiter.blocked(req)) return res.status(429).json({ error: '外部录入请求过多，请 15 分钟后再试' });
  try {
    const result = await buildExternalMemo(req.body?.text, Boolean(req.body?.auto_polish));
    const memo = createMemo(result, { external: true });
    externalLimiter.clear(req);
    res.status(201).json({ memo });
  } catch (error) {
    externalLimiter.failed(req);
    next(error);
  }
});

app.post('/api/auth/login', (req, res) => {
  if (loginLimiter.blocked(req)) return res.status(429).json({ error: '尝试次数过多，请 15 分钟后再试' });
  if (!verifyPassword(req.body?.password)) {
    loginLimiter.failed(req);
    return res.status(401).json({ error: '密码错误' });
  }
  loginLimiter.clear(req);
  issueSession(res, Boolean(req.body?.remember));
  res.json({ ok: true });
});
app.post('/api/auth/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });
app.get('/api/auth/session', requireAuth, (_req, res) => res.json({ authenticated: true }));
app.use('/api', requireAuth);
app.use((req, res, next) => {
  const needsLargeBody = (req.method === 'POST' && req.path === '/api/ai/polish')
    || ((req.method === 'POST' || req.method === 'PUT') && /^\/api\/memos(?:\/[^/]+)?$/.test(req.path));
  return needsLargeBody ? jsonLarge(req, res, next) : next();
});

app.put('/api/auth/password', (req, res) => {
  if (passwordLimiter.blocked(req)) return res.status(429).json({ error: '尝试次数过多，请 15 分钟后再试' });
  const { currentPassword, newPassword } = req.body || {};
  if (!verifyPassword(currentPassword || '')) {
    passwordLimiter.failed(req);
    return res.status(401).json({ error: '当前密码不正确' });
  }
  passwordLimiter.clear(req);
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 200) return res.status(400).json({ error: '新密码长度需为 12–200 个字符' });
  changePassword(newPassword); issueSession(res, Boolean(req.body?.remember)); res.json({ ok: true });
});

/** LIKE 模式里把通配符当字面量：\ % _，中文和英文原样保留。 */
function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (char) => `\\${char}`);
}

app.get('/api/memos', (req, res) => {
  const { category = '', tag = '', q = '', archived = '' } = req.query;
  const requestedLimit = Number(req.query.limit);
  const requestedOffset = Number(req.query.offset);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 30;
  const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
  let sql = 'SELECT * FROM memos WHERE 1=1'; const params = [];
  if (category && category !== '全部备忘' && category !== '已归档') { sql += ' AND category = ?'; params.push(category); }
  if (tag) { sql += " AND tags LIKE ? ESCAPE '\\'"; params.push(`%${escapeLike(JSON.stringify(String(tag)))}%`); }
  if (category === '已归档' || archived === 'only') sql += ' AND is_archived = 1';
  else if (!q && archived !== 'all') sql += ' AND is_archived = 0';
  if (q) {
    sql += ` AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR raw_draft LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR EXISTS (
      SELECT 1 FROM memo_entries e WHERE e.memo_id=memos.id AND e.content LIKE ? ESCAPE '\\'
    ))`;
    const term = `%${escapeLike(q)}%`; params.push(term, term, term, term, term);
  }
  sql += ' ORDER BY is_pinned DESC, updated_at DESC, id DESC LIMIT ? OFFSET ?';
  const rows = db.prepare(sql).all(...params, limit + 1, offset).map(parseMemo);
  const hasMore = rows.length > limit;
  const memos = attachEntries(rows.slice(0, limit)).map(toMemoListItem);
  res.json({ memos, hasMore, nextOffset: offset + memos.length });
});

app.get('/api/memos/:id/image', (req, res) => {
  const row = db.prepare('SELECT image_data FROM memos WHERE id = ?').get(req.params.id);
  if (!row?.image_data) return res.status(404).json({ error: '备忘图片不存在' });
  const match = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(row.image_data);
  if (!match) return res.status(404).json({ error: '备忘图片无效' });
  const body = Buffer.from(match[2], 'base64');
  const etag = `"${crypto.createHash('sha256').update(body).digest('hex')}"`;
  res.set({ ETag: etag, 'Cache-Control': 'no-cache', 'Content-Type': match[1] });
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  res.send(body);
});

app.get('/api/memos/:id', (req, res) => {
  const memo = getMemo(req.params.id);
  if (!memo) return res.status(404).json({ error: '备忘不存在' });
  res.json({ memo });
});

app.post('/api/settings/backup-test', async (_req, res, next) => {
  try {
    const result = await runBackup();
    if (result.error) return res.status(502).json({ error: `本机备份已生成，但 WebDAV 备份失败：${result.error}`, result });
    res.json({ ok: true, result });
  } catch (error) { next(error); }
});

app.post('/api/tags/rename', (req, res, next) => {
  try {
    const source = String(req.body?.source || '').trim();
    const target = String(req.body?.target || '').trim();
    if (!source || !target) return res.status(400).json({ error: '原标签和新标签不能为空' });
    if (source === target) return res.status(400).json({ error: '新旧标签不能相同' });
    const rows = db.prepare("SELECT id,tags FROM memos WHERE tags LIKE ? ESCAPE '\\'").all(`%${escapeLike(JSON.stringify(source))}%`);
    const changed = [];
    const tx = db.transaction(() => {
      for (const row of rows) {
        let tags = []; try { tags = JSON.parse(row.tags || '[]'); } catch {}
        if (!tags.includes(source)) continue;
        const next = [...new Set(tags.map((tag) => tag === source ? target : tag))].slice(0, 12);
        db.prepare('UPDATE memos SET tags=?,updated_at=? WHERE id=?').run(JSON.stringify(next), new Date().toISOString(), row.id);
        changed.push(row.id);
      }
    });
    tx();
    res.json({ ok: true, source, target, updated: changed.length });
  } catch (error) { next(error); }
});

app.get('/api/tags', (_req, res) => {
  const counts = new Map();
  for (const row of db.prepare('SELECT tags FROM memos WHERE is_archived=0').all()) {
    let tags = []; try { tags = JSON.parse(row.tags || '[]'); } catch {}
    for (const tag of tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  res.json({ tags: [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) });
});

app.post('/api/memos', (req, res, next) => {
  try { res.status(201).json({ memo: createMemo(req.body || {}) }); } catch (error) { next(error); }
});

app.put('/api/memos/:id', (req, res, next) => {
  try {
    const existing = parseMemo(db.prepare('SELECT * FROM memos WHERE id = ?').get(req.params.id));
    if (!existing) return res.status(404).json({ error: '备忘不存在' });
    const body = req.body || {};
    const memo = {
      ...existing,
      title: body.title === undefined ? existing.title : String(body.title).trim().slice(0, 300),
      content: body.content === undefined ? existing.content : String(body.content),
      raw_draft: body.raw_draft === undefined ? existing.raw_draft : String(body.raw_draft),
      category: body.category === '账号上下文' || body.category === '日常杂事' ? body.category : existing.category,
      tags: Array.isArray(body.tags) ? [...new Set(body.tags.map(String).map((tag) => tag.trim()).filter(Boolean))].slice(0, 12) : existing.tags,
      remind_at: body.remind_at === undefined ? existing.remind_at : normalizeReminder(body.remind_at),
      is_pinned: body.is_pinned === undefined ? existing.is_pinned : (body.is_pinned ? 1 : 0),
      is_archived: body.is_archived === undefined ? existing.is_archived : (body.is_archived ? 1 : 0),
      no_ai: body.no_ai === undefined ? existing.no_ai : (body.no_ai ? 1 : 0),
      image_data: body.image_data === undefined ? existing.image_data : normalizeImage(body.image_data),
      updated_at: new Date().toISOString(),
    };
    const reminderChanged = memo.remind_at !== existing.remind_at;
    db.prepare(`UPDATE memos SET title=@title,content=@content,raw_draft=@raw_draft,category=@category,tags=@tags,
      remind_at=@remind_at, reminded_at=CASE WHEN ? THEN NULL ELSE reminded_at END,
      is_pinned=@is_pinned,is_archived=@is_archived,no_ai=@no_ai,image_data=@image_data,updated_at=@updated_at WHERE id=@id`)
      .run({ ...memo, tags: JSON.stringify(memo.tags) }, reminderChanged ? 1 : 0);
    res.json({ memo: getMemo(memo.id) });
  } catch (error) { next(error); }
});

app.delete('/api/memos/:id', (req, res) => {
  db.prepare('DELETE FROM memo_entries WHERE memo_id = ?').run(req.params.id);
  db.prepare('DELETE FROM memos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/memos/:id/entries', (req, res, next) => {
  try {
    const memo = db.prepare('SELECT id FROM memos WHERE id=?').get(req.params.id);
    if (!memo) return res.status(404).json({ error: '备忘不存在' });
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: '追加内容不能为空' });
    const entry = { id: crypto.randomUUID(), memo_id: memo.id, content: content.slice(0, 10000), created_at: new Date().toISOString() };
    db.prepare('INSERT INTO memo_entries(id,memo_id,content,created_at) VALUES(@id,@memo_id,@content,@created_at)').run(entry);
    db.prepare('UPDATE memos SET updated_at=? WHERE id=?').run(entry.created_at, memo.id);
    res.status(201).json({ entry });
  } catch (error) { next(error); }
});

app.delete('/api/memos/:id/entries/:entryId', (req, res) => {
  const result = db.prepare('DELETE FROM memo_entries WHERE id=? AND memo_id=?').run(req.params.entryId, req.params.id);
  res.json({ ok: true, deleted: result.changes > 0 });
});

app.post('/api/ai/polish', async (req, res, next) => {
  try {
    const rawDraft = String(req.body?.rawDraft || '');
    const imageData = normalizeImage(req.body?.imageData);
    if (!rawDraft.trim() && !imageData) return res.status(400).json({ error: '请先输入文字或粘贴图片' });
    res.json(await polishDraft(rawDraft, String(req.body?.instruction || ''), imageData || ''));
  } catch (error) { next(error); }
});

app.post('/api/ai/search', async (req, res, next) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.json({ ids: [], memos: [] });
    const memos = attachEntries(db.prepare('SELECT * FROM memos WHERE no_ai = 0 ORDER BY is_pinned DESC,updated_at DESC LIMIT 200').all().map(parseMemo));
    if (!memos.length) return res.json({ ids: [], memos: [] });
    const context = buildAiSearchContext(memos);
    if (!context.length) return res.json({ ids: [], memos: [] });
    const result = await chatCompletion([
      { role: 'system', content: '你是备忘录语义检索助手。根据查询返回最相关的记录 ID，严格输出 JSON：{"ids":["id1"]}，最多 10 条，不得返回输入中不存在的 ID。追加记录是时间线内容，也需要检索。' },
      { role: 'user', content: `查询：${query}\n\n备忘：\n${JSON.stringify(context)}` },
    ], { json: true });
    const parsed = JSON.parse(String(result).replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
    const hits = pickAiSearchResults(memos, parsed.ids);
    res.json({ ids: hits.map((memo) => memo.id), memos: hits.map(toMemoListItem) });
  } catch (error) { next(error); }
});

app.get('/api/settings', (_req, res) => {
  const config = getAiConfig(); const reminder = getReminderConfig();
  const token = getExternalToken();
  res.json({
    baseUrl: config.baseUrl, model: config.model, hasApiKey: Boolean(config.apiKey),
    apiKeyMasked: config.apiKey ? `${config.apiKey.slice(0, 4)}••••${config.apiKey.slice(-4)}` : '',
    systemPrompt: config.systemPrompt,
    reminderWebhookUrl: reminder.webhookUrl,
    reminderTelegramEnabled: reminder.telegramEnabled,
    reminderTelegramChatId: reminder.telegramChatId,
    externalApiEnabled: Boolean(token.hash),
    externalApiTokenMasked: token.hash ? `${token.prefix}••••` : '',
    backup: { enabled: getBackupConfig().enabled, webdavConfigured: Boolean(getBackupConfig().webdavUrl), keep: getBackupConfig().keep, intervalHours: getBackupConfig().intervalHours },
  });
});

app.put('/api/settings', (req, res) => {
  // S3：更换 AI 服务地址时，必须同时提供新 API Key，防止旧密钥发送给新服务。
  // 先验证再写入，确保拒绝请求时不会部分更新配置。
  const currentBaseUrl = String(getAiConfig().baseUrl || '').trim();
  const nextBaseUrl = 'baseUrl' in req.body ? String(req.body.baseUrl ?? '').trim() : currentBaseUrl;
  const baseUrlChanged = nextBaseUrl !== currentBaseUrl;
  const newApiKey = typeof req.body.apiKey === 'string' ? req.body.apiKey.trim() : '';
  if (baseUrlChanged && nextBaseUrl && (!newApiKey || req.body.clearApiKey)) {
    return res.status(400).json({ error: '修改 AI Base URL 时必须同时填写新的 API Key' });
  }
  if ('baseUrl' in req.body) setSetting('ai_base_url', nextBaseUrl);
  if ('model' in req.body) setSetting('ai_model', req.body.model);
  if (newApiKey) setSetting('ai_api_key', newApiKey);
  if (req.body.clearApiKey) setSetting('ai_api_key', '');
  if ('systemPrompt' in req.body) setSetting('ai_system_prompt', req.body.systemPrompt || DEFAULT_SYSTEM_PROMPT);
  if ('reminderWebhookUrl' in req.body) setSetting('reminder_webhook_url', String(req.body.reminderWebhookUrl || '').trim());
  if ('reminderTelegramEnabled' in req.body) setSetting('reminder_telegram_enabled', req.body.reminderTelegramEnabled ? 'true' : 'false');
  if ('reminderTelegramChatId' in req.body) setSetting('reminder_telegram_chat_id', String(req.body.reminderTelegramChatId || '').trim());
  if ('backupEnabled' in req.body) setSetting('backup_enabled', req.body.backupEnabled ? 'true' : 'false');
  if ('backupKeep' in req.body) setSetting('backup_keep', String(Math.min(2, Math.max(1, Number(req.body.backupKeep) || 2))));
  res.json({ ok: true });
});

app.post('/api/settings/test', async (_req, res, next) => {
  try { const response = await chatCompletion([{ role: 'user', content: '只回复 OK' }], { timeout: 20000 }); res.json({ ok: true, message: response.slice(0, 100) }); }
  catch (error) { next(error); }
});

app.post('/api/settings/reminder-test', async (_req, res, next) => {
  try { await sendReminder('AI 备忘录提醒测试', '- 推送连接正常'); res.json({ ok: true }); } catch (error) { next(error); }
});

app.post('/api/settings/external-token', (_req, res) => {
  const token = rotateExternalToken();
  res.json({ token, endpoint: '/api/external/memos' });
});

function exportMemos() {
  const memos = db.prepare('SELECT * FROM memos ORDER BY created_at').all().map(parseMemo);
  return attachEntries(memos);
}

app.get('/api/backup/json', (_req, res) => {
  const memos = exportMemos();
  const filename = `ai-memo-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.type('application/json').send(JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), memos }, null, 2));
});

app.get('/api/backup/markdown', (_req, res) => {
  const memos = exportMemos();
  res.attachment(`ai-memo-markdown-${new Date().toISOString().slice(0, 10)}.zip`);
  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.on('error', (error) => res.destroy(error)); archive.pipe(res);
  for (const memo of memos) {
    const safeTitle = memo.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || memo.id;
    const reminder = memo.remind_at ? `- 提醒：${memo.remind_at}（${memo.reminded_at ? '已推送' : '待推送'}）\n` : '';
    const markdown = `# ${memo.title}\n\n- 分类：${memo.category}\n- 标签：${memo.tags.join('、')}\n- 创建：${memo.created_at}\n- 更新：${memo.updated_at}\n${reminder}- 置顶：${memo.is_pinned ? '是' : '否'}\n- 归档：${memo.is_archived ? '是' : '否'}\n\n${memo.content}\n\n${memo.entries.length ? `## 追加记录\n\n${memo.entries.map((entry) => `- ${entry.created_at}：${entry.content}`).join('\n')}\n\n` : ''}<details><summary>原始草稿</summary>\n\n${memo.raw_draft}\n\n</details>\n`;
    archive.append(markdown, { name: `${safeTitle}-${memo.id.slice(0, 8)}.md` });
  }
  archive.finalize();
});

app.post('/api/backup/import', (req, res, next) => {
  const tooLarge = (message) => res.status(413).json({ error: message || '备份文件超过 90MB 上限，请拆分备份后再导入' });
  upload.single('file')(req, res, (uploadError) => {
    if (uploadError) {
      if (uploadError.code === 'LIMIT_FILE_SIZE') return tooLarge();
      return next(uploadError);
    }
    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > MAX_IMPORT_BYTES * 1.02) return tooLarge();
    try {
      if (!req.file) return res.status(400).json({ error: '请选择 JSON 备份文件' });
      if (req.file.size === 0) return res.status(400).json({ error: '备份文件为空' });
      const backup = JSON.parse(req.file.buffer.toString('utf8'));
      const errors = validateBackup(backup);
      if (errors.length) {
        const detail = errors.slice(0, 5).join('；') + (errors.length > 5 ? `（另有 ${errors.length - 5} 个问题）` : '');
        return res.status(400).json({ error: `导入校验失败，整批已拒绝：${detail}` });
      }
      const findMemo = db.prepare('SELECT updated_at FROM memos WHERE id = ?');
      const insertMemo = db.prepare(`INSERT INTO memos (id,title,content,raw_draft,category,tags,remind_at,reminded_at,is_pinned,is_archived,no_ai,image_data,created_at,updated_at)
        VALUES (@id,@title,@content,@raw_draft,@category,@tags,@remind_at,@reminded_at,@is_pinned,@is_archived,@no_ai,@image_data,@created_at,@updated_at)`);
      const updateMemo = db.prepare(`UPDATE memos SET title=@title,content=@content,raw_draft=@raw_draft,category=@category,tags=@tags,
        remind_at=@remind_at,reminded_at=@reminded_at,is_pinned=@is_pinned,is_archived=@is_archived,
        no_ai=CASE WHEN @has_no_ai = 1 THEN @no_ai ELSE no_ai END,image_data=@image_data,updated_at=@updated_at WHERE id=@id`);
      const insertEntry = db.prepare(`INSERT OR IGNORE INTO memo_entries(id,memo_id,content,created_at) VALUES(@id,@memo_id,@content,@created_at)`);
      const restore = db.transaction((items) => {
        const counts = { added: 0, updated: 0, skipped: 0 };
        for (const item of items) {
          const now = new Date().toISOString(); const id = item.id || crypto.randomUUID();
          const values = {
            id, title: String(item.title || '未命名备忘'), content: String(item.content || ''), raw_draft: String(item.raw_draft || item.rawDraft || ''),
            category: item.category === '账号上下文' ? '账号上下文' : '日常杂事', tags: JSON.stringify(Array.isArray(item.tags) ? item.tags : []),
            remind_at: item.remind_at || null, reminded_at: item.reminded_at || null, is_pinned: item.is_pinned ? 1 : 0,
            is_archived: item.is_archived ? 1 : 0, no_ai: item.no_ai ? 1 : 0,
            has_no_ai: Object.hasOwn(item, 'no_ai') ? 1 : 0, image_data: item.image_data || null,
            created_at: item.created_at || item.createdAt || now, updated_at: item.updated_at || item.updatedAt || now,
          };
          const existing = findMemo.get(id);
          if (!existing) {
            insertMemo.run(values);
            counts.added += 1;
          } else if (values.updated_at > existing.updated_at) {
            updateMemo.run(values);
            counts.updated += 1;
          } else {
            counts.skipped += 1;
          }
          for (const entry of Array.isArray(item.entries) ? item.entries : []) {
            insertEntry.run({ id: entry.id || crypto.randomUUID(), memo_id: id, content: String(entry.content || ''), created_at: entry.created_at || now });
          }
        }
        return counts;
      });
      const counts = restore(backup.memos);
      res.json({ ok: true, count: backup.memos.length, ...counts });
    } catch (error) { next(error); }
  });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(dirname, '../dist');
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.sendFile(path.join(dist, 'index.html'));
    next();
  });
}

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || '服务器内部错误' });
});

const port = Number(process.env.PORT || 39100); const host = process.env.HOST || '127.0.0.1';
if (process.env.NODE_ENV !== 'test') {
  app.listen(port, host, () => console.log(`AI Memo listening on http://${host}:${port}`));
  startReminderLoop();
  startBackupLoop();
}

export default app;
