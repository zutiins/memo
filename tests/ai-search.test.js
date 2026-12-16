import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_SEARCH_CONTENT_LIMIT, AI_SEARCH_ENTRY_LIMIT, AI_SEARCH_MAX_CHARS,
  buildAiSearchContext, pickAiSearchResults,
} from '../server/ai-search.js';

function memo(overrides = {}) {
  return {
    id: 'memo-1',
    title: '订阅续费',
    content: '- 月底取消',
    raw_draft: '原始草稿不应发给模型',
    tags: ['订阅'],
    image_data: 'data:image/png;base64,AAAABBBBCCCC',
    entries: [{ id: 'e1', content: '追加记录内容', created_at: '2026-01-01T00:00:00.000Z' }],
    ...overrides,
  };
}

test('AI 搜索上下文不含图片 base64 和原始草稿', () => {
  const context = buildAiSearchContext([memo()]);
  const serialized = JSON.stringify(context);
  assert.doesNotMatch(serialized, /data:image/);
  assert.doesNotMatch(serialized, /原始草稿不应发给模型/);
  assert.match(serialized, /追加记录内容/);
  assert.equal(context[0].id, 'memo-1');
  assert.deepEqual(Object.keys(context[0]).sort(), ['content', 'entries', 'id', 'tags', 'title']);
});

test('单条正文与追加记录各自截断', () => {
  const context = buildAiSearchContext([memo({ content: 'x'.repeat(9000), entries: [{ content: 'y'.repeat(9000) }] })]);
  assert.equal(context[0].content.length, AI_SEARCH_CONTENT_LIMIT);
  assert.equal(context[0].entries[0].length, AI_SEARCH_ENTRY_LIMIT);
});

test('AI 搜索上下文遵守总字符上限', () => {
  const many = Array.from({ length: 50 }, (_, index) => memo({ id: `memo-${index}`, content: 'x'.repeat(2000) }));
  const context = buildAiSearchContext(many, 5000);
  assert.ok(context.length > 0);
  assert.ok(context.length < many.length);
  assert.ok(JSON.stringify(context).length <= 5000);
});

test('AI 搜索上下文默认上限为正数', () => {
  assert.ok(AI_SEARCH_MAX_CHARS > 0);
});

test('命中的归档备忘也会返回完整对象', () => {
  const archived = memo({ id: 'archived-1', is_archived: 1 });
  const hits = pickAiSearchResults([archived], ['archived-1']);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].is_archived, 1);
});

test('过滤不存在的 ID、重复 ID 并限制数量', () => {
  const memos = Array.from({ length: 15 }, (_, index) => memo({ id: `memo-${index}` }));
  const hits = pickAiSearchResults(memos, ['memo-0', 'memo-0', 'missing', 'memo-1'], 10);
  assert.deepEqual(hits.map((item) => item.id), ['memo-0', 'memo-1']);
  const capped = pickAiSearchResults(memos, memos.map((item) => item.id), 10);
  assert.equal(capped.length, 10);
});
