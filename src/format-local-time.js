// B9：将追加记录的 UTC 时间转换为浏览器本地时间，无法解析时安全回退。
export function formatLocalTime(value) {
  if (value === null || value === undefined || value === '') return '';
  const original = String(value);
  const date = new Date(original);
  if (Number.isNaN(date.getTime())) return original;
  try {
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return original;
  }
}
