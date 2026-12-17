import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLocalTime } from '../src/format-local-time.js';

test('B9 UTC 时间按浏览器本地时区格式化', () => {
  const input = '2026-12-17T04:00:00.000Z';
  const expected = new Date(input).toLocaleString(undefined, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
  assert.equal(formatLocalTime(input), expected);
});

test('B9 无法解�析的时间原样返回，不抛异常', () => {
  assert.doesNotThrow(() => formatLocalTime('not-a-date'));
  assert.equal(formatLocalTime('not-a-date'), 'not-a-date');
});

test('B9 空值安全处理', () => {
  assert.equal(formatLocalTime(null), '');
  assert.equal(formatLocalTime(undefined), '');
  assert.equal(formatLocalTime(''), '');
});
