import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStartupConfig } from '../server/startup-config.js';

const valid = {
  APP_PASSWORD: 'an-independent-strong-test-password',
  SESSION_SECRET: '0123456789abcdef0123456789abcdef',
};

test('S4 拒绝缺失或短于 32 字符的 SESSION_SECRET', () => {
  assert.throws(() => validateStartupConfig({ ...valid, SESSION_SECRET: '' }), /SESSION_SECRET/);
  assert.throws(() => validateStartupConfig({ ...valid, SESSION_SECRET: 'short-secret' }), /32/);
});

test('S4 拒绝模板占位值', () => {
  assert.throws(() => validateStartupConfig({ ...valid, APP_PASSWORD: 'please-replace-with-a-strong-password' }), /APP_PASSWORD/);
  assert.throws(() => validateStartupConfig({ ...valid, SESSION_SECRET: 'please-replace-with-a-long-random-string' }), /SESSION_SECRET/);
});

test('S4 接受有效配置，不依赖网页修改后的密码状态', () => {
  assert.doesNotThrow(() => validateStartupConfig(valid));
});
