/** 外部快捷录入：Bearer Token 鉴权，可选 AI 自动润色。 */
import crypto from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { polishDraft } from './ai.js';

function tokenHash(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

// 兼容旧版明文 Token：首次访问时原子迁移，原 Token 不变且继续有效。
// 不重建数据库，也不把明文 Token 返回给设置接口。
export function getExternalToken() {
  const legacy = getSetting('external_api_token', '');
  if (legacy) {
    db.transaction(() => {
      setSetting('external_api_token_hash', tokenHash(legacy));
      setSetting('external_api_token_prefix', legacy.slice(0, 8));
      db.prepare('DELETE FROM settings WHERE key = ?').run('external_api_token');
    })();
  }
  return {
    hash: getSetting('external_api_token_hash', ''),
    prefix: getSetting('external_api_token_prefix', ''),
  };
}

export function rotateExternalToken() {
  const token = `amk_${crypto.randomBytes(24).toString('hex')}`;
  db.transaction(() => {
    setSetting('external_api_token_hash', tokenHash(token));
    setSetting('external_api_token_prefix', token.slice(0, 8));
    db.prepare('DELETE FROM settings WHERE key = ?').run('external_api_token');
  })();
  return token;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function requireExternalToken(req, res, next) {
  const expected = getExternalToken().hash;
  if (!expected) return res.status(403).json({ error: '外部 API 尚未启用，请先在设置中生成 Token' });
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !safeEqual(tokenHash(token), expected)) return res.status(401).json({ error: 'Token 无效' });
  next();
}

/** auto_polish 为 true 时走 AI 润色，失败则回退原文入库，避免外部快捷指令丢数据。 */
export async function buildExternalMemo(text, autoPolish) {
  const raw = String(text || '').trim();
  if (!raw) throw Object.assign(new Error('text 不能为空'), { status: 400 });
  if (!autoPolish) {
    return {
      title: raw.split('\n')[0].slice(0, 40) || '未命名备忘',
      content: raw,
      raw_draft: raw,
      category: '日常杂事',
      tags: [],
      remind_at: null,
      polished: false,
      warning: '',
    };
  }
  try {
    const result = await polishDraft(raw, '');
    return { ...result, raw_draft: raw, polished: true, warning: '' };
  } catch (error) {
    return {
      title: raw.split('\n')[0].slice(0, 40) || '未命名备忘',
      content: raw,
      raw_draft: raw,
      category: '日常杂事',
      tags: [],
      remind_at: null,
      polished: false,
      warning: `AI 润色失败，已按原文保存：${error.message}`,
    };
  }
}
