import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildListParams, mergeMemos } from '../src/memo-list.js';

test('B11 列表参数保留筛选并在加载更多时添加 offset', () => {
  const first = buildListParams({ category: '日常杂事', tag: '测试', query: '关键词', aiMode: false });
  assert.equal(first.toString(), 'category=%E6%97%A5%E5%B8%B8%E6%9D%82%E4%BA%8B&tag=%E6%B5%8B%E8%AF%95&q=%E5%85%B3%E9%94%AE%E8%AF%8D');
  const next = buildListParams({ category: '全部备忘', tag: '', query: '关键词', aiMode: false, offset: 30 });
  assert.equal(next.get('offset'), '30');
  const ai = buildListParams({ category: '全部备忘', tag: '', query: '语义关键词', aiMode: true });
  assert.equal(ai.has('q'), false);
});

test('B11 加载更多按 id 去重，原有记录顺序不变', () => {
  const merged = mergeMemos([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }, { id: 'a' }, { id: 'd' }]);
  assert.deepEqual(merged.map((memo) => memo.id), ['a', 'b', 'c', 'd']);
});
