/** 外部快捷录入：Bearer Token 鉴权，可选 AI 自动润色。 */
import crypto from 'node:crypto';
import { getSetting, setSetting } from './db.js';
import { polishDraft } from './ai.js';

export function getExternalToken() {
  return getSetting('external_api_token', '');
}

export function rotateExternalToken() {
  const token = `amk_${crypto.randomBytes(24).toString('hex')}`;
  setSetting('external_api_token', token);
  return token;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function requireExternalToken(req, res, next) {
  const expected = getExternalToken();
  if (!expected) return res.status(403).json({ error: '外部 API 尚未启用，请先在设置中生成 Token' });
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !safeEqual(token, expected)) return res.status(401).json({ error: 'Token 无效' });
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