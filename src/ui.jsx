import { useState } from 'react';
import { X } from 'lucide-react';

export async function api(url, options = {}) {
  const { responseType, ...init } = options;
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: init.body instanceof FormData ? init.headers : {
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  // B11：图片等二进制响应直接以 Blob 返回，不再按 JSON/文本解析。
  if (responseType === 'blob') {
    if (!response.ok) {
      const text = await response.text();
      let message = `请求失败：${response.status}`;
      try { message = JSON.parse(text)?.error || message; } catch { /* keep default */ }
      throw new Error(message);
    }
    return response.blob();
  }
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) throw new Error(body?.error || body || `请求失败：${response.status}`);
  return body;
}

export function Button({ children, className = '', variant = 'primary', ...props }) {
  const styles = variant === 'primary'
    ? 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300'
    : variant === 'danger'
      ? 'text-rose-600 hover:bg-rose-50'
      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
  return <button className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${styles} ${className}`} {...props}>{children}</button>;
}

export function TagEditor({ tags, setTags }) {
  const [value, setValue] = useState('');
  function add() {
    const tag = value.trim();
    if (tag && !tags.includes(tag)) setTags([...tags, tag]);
    setValue('');
  }
  return <div className="flex flex-wrap items-center gap-2">
    {tags.map((tag) => <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">{tag}<button onClick={() => setTags(tags.filter((item) => item !== tag))}><X size={12}/></button></span>)}
    <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="新增标签后回车" className="min-w-32 flex-1 border-0 bg-transparent px-2 py-1 text-sm outline-none"/>
  </div>;
}
