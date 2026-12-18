import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupMemosByDate } from '../src/memo-groups.js';

const now = new Date(2026, 11, 18, 12, 0, 0);
const at = (y, m, d) => new Date(y, m - 1, d, 9, 0, 0).toISOString();

test('展示分组：置顶排最前，其余按今天、昨天、具体日期排列', () => {
  const groups = groupMemosByDate([
    { id: 'old', is_pinned: false, updated_at: at(2026, 12, 10) },
    { id: 'today', is_pinned: false, updated_at: at(2026, 12, 18) },
    { id: 'yesterday', is_pinned: false, updated_at: at(2026, 12, 17) },
    { id: 'pinned', is_pinned: true, updated_at: at(2026, 1, 1) },
  ], now);
  assert.deepEqual(groups.map((g) => g.title), ['置顶', '今天', '昨天', '2026年12月10日']);
  assert.deepEqual(groups[0].memos.map((m) => m.id), ['pinned']);
  assert.deepEqual(groups[1].memos.map((m) => m.id), ['today']);
});

test('展示分组：同组保持原有顺序，时间缺失或无效归入其他日期', () => {
  const groups = groupMemosByDate([
    { id: 'a', is_pinned: false, updated_at: at(2026, 12, 18) },
    { id: 'b', is_pinned: false, updated_at: at(2026, 12, 18) },
    { id: 'bad', is_pinned: false, updated_at: 'not-a-date' },
    { id: 'none', is_pinned: false },
  ], now);
  assert.deepEqual(groups[0].memos.map((m) => m.id), ['a', 'b']);
  assert.equal(groups.at(-1).title, '其他日期');
  assert.deepEqual(groups.at(-1).memos.map((m) => m.id), ['bad', 'none']);
});

test('展示分组：空列表返回空数组', () => {
  assert.deepEqual(groupMemosByDate([], now), []);
});
