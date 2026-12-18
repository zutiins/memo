import { useCallback, useEffect, useState } from 'react';
import {
  THEME_DARK, THEME_LIGHT, THEME_OPTIONS, THEME_STORAGE_KEY, THEME_SYSTEM,
  applyTheme, readStoredTheme, resolveTheme,
} from '../theme.js';

/**
 * 主题切换：默认跟随系统，手动选择后记住。
 * 首次渲染前 index.html 的内联脚本已设置 data-theme，避免白屏闪烁。
 */
export function ThemeToggle({ className = '' }) {
  const [preference, setPreference] = useState(() => readStoredTheme(window.localStorage));
  const [resolved, setResolved] = useState(() => resolveTheme(
    preference,
    window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false,
  ));

  const choose = useCallback((value) => {
    setPreference(value);
    setResolved(applyTheme(value));
  }, []);

  // 跟随系统时，系统偏好变化要即时反映
  useEffect(() => {
    if (preference !== THEME_SYSTEM) return undefined;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const onChange = () => setResolved(applyTheme(THEME_SYSTEM));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  // 跨标签页保持一致
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const next = readStoredTheme(window.localStorage);
      setPreference(next);
      setResolved(applyTheme(next));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return (
    <div className={`flex items-center gap-1 ${className}`} role="group" aria-label="主题外观">
      {THEME_OPTIONS.map((option) => {
        const active = option.value === preference;
        const title = option.value === THEME_SYSTEM
          ? '跟随系统深浅色'
          : option.value === THEME_LIGHT ? '浅色' : '深色';
        return (
          <button
            key={option.value}
            type="button"
            aria-label={title}
            aria-pressed={active}
            title={title}
            onClick={() => choose(option.value)}
            className={`h-8 rounded-lg px-2 text-xs font-medium transition ${
              active
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--ink-soft)] hover:bg-[var(--hover)]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
      <span className="ml-1 text-[11px] text-[var(--ink-soft)]" aria-hidden="true">
        {resolved === THEME_DARK ? '🌙' : '☀️'}
      </span>
    </div>
  );
}

export { THEME_SYSTEM, THEME_LIGHT, THEME_DARK };