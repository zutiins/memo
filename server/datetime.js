/** B6：日期解析后回写比对，防止 2026-02-31 这类不存在的日期通过。 */
export function isValidIsoDateTime(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const text = value.trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (!match || !Number.isFinite(Date.parse(text))) return false;
  const [, year, month, day] = match.map(Number);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  return calendarDate.getUTCFullYear() === year
    && calendarDate.getUTCMonth() + 1 === month
    && calendarDate.getUTCDate() === day;
}

export function normalizeShanghaiMinute(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return null;
  const [year, month, day, hour, minute] = text.match(/\d+/g).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day
    || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute) return null;
  return text;
}
