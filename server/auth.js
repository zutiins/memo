import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { getSetting, setSetting } from './db.js';

const COOKIE_NAME = 'ai_memo_session';

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyPassword(password) {
  const storedHash = getSetting('app_password_hash', '');
  if (storedHash) return bcrypt.compareSync(String(password), storedHash);
  return Boolean(process.env.APP_PASSWORD) && safeEqual(password, process.env.APP_PASSWORD);
}

export function changePassword(password) {
  setSetting('app_password_hash', bcrypt.hashSync(String(password), 12));
  const nextVersion = Number(getSetting('session_version', '0')) + 1;
  setSetting('session_version', String(nextVersion));
}

export function issueSession(res, remember = false) {
  const maxAge = remember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const sessionVersion = Number(getSetting('session_version', '0'));
  const token = jwt.sign({ scope: 'owner', sessionVersion }, process.env.SESSION_SECRET, {
    expiresIn: Math.floor(maxAge / 1000),
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function requireAuth(req, res, next) {
  try {
    const payload = jwt.verify(req.cookies?.[COOKIE_NAME], process.env.SESSION_SECRET);
    const currentVersion = Number(getSetting('session_version', '0'));
    if (payload.scope !== 'owner' || payload.sessionVersion !== currentVersion) {
      throw new Error('会话版本已失效');
    }
    next();
  } catch {
    res.status(401).json({ error: '未登录或登录状态已过期' });
  }
}
