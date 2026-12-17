export function memoToEditState(memo) {
  if (!memo) return null;
  return {
    title: memo.title || '',
    content: memo.content || '',
    raw_draft: memo.raw_draft || '',
    category: memo.category === '账号上下文' ? '账号上下文' : '日常杂事',
    tags: Array.isArray(memo.tags) ? [...memo.tags] : [],
    remind_at: memo.remind_at || null,
    image_data: memo.image_data || '',
    no_ai: Boolean(memo.no_ai),
  };
}

export function buildEditPayload(state) {
  return {
    title: String(state.title || '').trim(),
    content: String(state.content || ''),
    raw_draft: String(state.raw_draft || ''),
    category: state.category === '账号上下文' ? '账号上下文' : '日常杂事',
    tags: (state.tags || []).map((tag) => String(tag).trim()).filter(Boolean),
    remind_at: state.remind_at || null,
    no_ai: state.no_ai ? 1 : 0,
    image_data: state.image_data || null,
  };
}
