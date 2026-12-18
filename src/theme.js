// 主题：默认跟随系统，可手动切换为 light / dark 并记住选择。
// 与视觉参考稿一致，主题挂在 <html data-theme="..."> 上，CSS 用该属性切换变量。
// 只负责「記憶」與「決定當前主題」，不涉及任何业务逻辑。

export const THEME_SYSTEM = 'system';
export const THEME_LIGHT = 'light';
export const THEME_DARK = 'dark';
export const THEME_STORAGE_KEY = 'ai-memo:theme';

export const THEME_OPTIONS = [
  { value: THEME_SYSTEM, label: '跟随系统' },
  { value: THEME_LIGHT, label: '浅色' },
  { value: THEME_DARK, label: '深色' },
];

/** 读取用户保存的偏好；异常或非法值一律回落到「跟随系统」。 */
export function readStoredTheme(storage) {
  try {
    const value = storage?.getItem?.(THEME_STORAGE_KEY);
    if (value === THEME_LIGHT || value === THEME_DARK || value === THEME_SYSTEM) return value;
  } catch { /* 隐私模式下读取可能抛错，回落系统 */ }
  return THEME_SYSTEM;
}

/** 解析「当前实际应该显示的主题」；system 时用系统偏好。 */
export function resolveTheme(preference, systemPrefersDark) {
  if (preference === THEME_LIGHT) return THEME_LIGHT;
  if (preference === THEME_DARK) return THEME_DARK;
  return systemPrefersDark ? THEME_DARK : THEME_LIGHT;
}

/** 写回 <html> 属性，让 CSS 切变量；保存用户选择。 */
export function applyTheme(preference, doc = document, storage = window.localStorage) {
  const resolved = resolveTheme(preference, doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false);
  doc.documentElement.dataset.theme = resolved;
  doc.documentElement.style.colorScheme = resolved;
  try { storage?.setItem?.(THEME_STORAGE_KEY, preference); } catch { /* 写入失败不影响使用 */ }
  return resolved;
}