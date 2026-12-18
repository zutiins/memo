// 仅对当前已加载的备忘进行展示分组，不改变服务端排序或分页行为。
function localDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function groupMemosByDate(memos, now = new Date()) {
  const today = localDay(now);
  const groups = new Map();

  for (const memo of memos) {
    let title;
    if (memo.is_pinned) {
      title = '置顶';
    } else {
      const day = localDay(memo.updated_at || memo.created_at);
      if (!day || !today) {
        title = '其他日期';
      } else {
        const difference = Math.round((today - day) / 86400000);
        title = difference === 0 ? '今天'
          : difference === 1 ? '昨天'
            : `${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日`;
      }
    }
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push(memo);
  }

  return [...groups]
    .map(([title, items]) => ({ title, memos: items }))
    .sort((a, b) => {
      if (a.title === '置顶') return -1;
      if (b.title === '置顶') return 1;
      if (a.title === '其他日期') return 1;
      if (b.title === '其他日期') return -1;
      const aDay = localDay(a.memos[0].updated_at || a.memos[0].created_at);
      const bDay = localDay(b.memos[0].updated_at || b.memos[0].created_at);
      return bDay - aDay;
    });
}
