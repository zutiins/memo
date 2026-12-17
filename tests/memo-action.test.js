import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMemoAction } from '../src/memo-action.js';

test('B10 操作成功时清除错误并返回 true', async () => {
  let success = null;
  let error = null;
  const result = await runMemoAction(
    async () => {},
    { onSuccess: (message) => { success = message; }, onError: (message) => { error = message; } },
    '删除成功',
  );
  assert.equal(result, true);
  assert.equal(success, '删除成功');
  assert.equal(error, null);
});

test('B10 置顶、归档或删除请求失败时显示错误并返回 false', async () => {
  let successCalled = false;
  let error = null;
  const result = await runMemoAction(
    async () => { throw new Error('服务器暂时不可用'); },
    { onSuccess: () => { successCalled = true; }, onError: (message) => { error = message; } },
  );
  assert.equal(result, false);
  assert.equal(successCalled, false);
  assert.equal(error, '服务器暂时不可用');
});

test('B10 未提供明确错误消息时显示默认提示', async () => {
  let error = null;
  const result = await runMemoAction(
    async () => { throw new Error(''); },
    { onError: (message) => { error = message; } },
  );
  assert.equal(result, false);
  assert.equal(error, '操作失败，请稍后重试');
});

test('B10 失败不触发后续成功回调', async () => {
  let successCount = 0;
  let errorCount = 0;
  const result = await runMemoAction(
    async () => { throw new Error('保存失败'); },
    { onSuccess: () => { successCount++; }, onError: () => { errorCount++; } },
  );
  assert.equal(result, false);
  assert.equal(successCount, 0);
  assert.equal(errorCount, 1);
});
