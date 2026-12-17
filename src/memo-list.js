// B11：备忘列表分页的纯逻辑，便于单测防止回归。

/** 列表请求的查询参数；offset 省略时由服务端从 0 开始。 */
export function buildListParams({ category, tag, query, aiMode, offset }) {
  const params = new URLSearchParams();
  if (category && category !== '全部备忘') params.set('category', category);
  if (tag) params.set('tag', tag);
  if (query && !aiMode) params.set('q', query);
  if (Number.isInteger(offset) && offset > 0) params.set('offset', String(offset));
  return params;
}

/** 追加下一页并按 id 去重；已加载的条目保留原有位置。 */
export function mergeMemos(existing, incoming) {
  const seen = new Set(existing.map((memo) => memo.id));
  return [...existing, ...(incoming || []).filter((memo) => !seen.has(memo.id) && seen.add(memo.id))];
}
