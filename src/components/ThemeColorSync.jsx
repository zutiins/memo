import { useEffect } from 'react';

// 浏览器地址栏/状态栏色随主题变化；浅色沿用 index.html 里写的品牌色。
const LIGHT_COLOR = '#4f46e5';
const DARK_COLOR = '#0e1522';

/** 监听 <html data-theme>，同步 theme-color 元信息。 */
export function ThemeColorSync() {
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return undefined;
    const sync = () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      meta.setAttribute('content', dark ? DARK_COLOR : LIGHT_COLOR);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return null;
}