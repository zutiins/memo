/** AI 搜索上下文：只保留检索必需字段，绝不把图片 base64 发给模型。 */
export const AI_SEARCH_MAX_MEMOS = 200;
export const AI_SEARCH_MAX_CHARS = 12000;

export const AI_SEARCH_CONTENT_LIMIT = 2000;
export const AI_SEARCH_ENTRY_LIMIT = 500;

export function buildAiSearchContext(memos, maxChars = AI_SEARCH_MAX_CHARS) {
  const items = [];
  let used = 0;
  for (const memo of memos) {
    const item = {
      id: memo.id,
      title: String(memo.title || ''),
      content: String(memo.content || '').slice(0, AI_SEARCH_CONTENT_LIMIT),
      tags: Array.isArray(memo.tags) ? memo.tags : [],
      entries: (memo.entries || []).map((entry) => String(entry.content || '').slice(0, AI_SEARCH_ENTRY_LIMIT)),
    };
    const size = JSON.stringify(item).length;
    if (used + size > maxChars) break;
    used += size;
    items.push(item);
  }
  return items;
}

/** 把模型返回的 ID 映射回完整备忘对象，归档项也能直接展示。 */
export function pickAiSearchResults(memos, rawIds, limit = 10) {
  const byId = new Map(memos.map((memo) => [memo.id, memo]));
  const picked = [];
  const seen = new Set();
  for (const id of Array.isArray(rawIds) ? rawIds : []) {
    const key = String(id);
    const memo = byId.get(key);
    if (!memo || seen.has(key)) continue;
    seen.add(key);
    picked.push(memo);
    if (picked.length >= limit) break;
  }
  return picked;
}
