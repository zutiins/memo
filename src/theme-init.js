// 模块在 React 挂载前执行，尽早给 html 设置实际主题，减少加载时闪色。
import { applyTheme, readStoredTheme } from './theme.js';

applyTheme(readStoredTheme(window.localStorage));
