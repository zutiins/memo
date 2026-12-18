import { Archive, Download, FolderKey, Hash, NotebookPen, Settings, X } from 'lucide-react';

const categories = ['全部备忘', '账号上下文', '日常杂事', '已归档'];

export function Sidebar({ category, setCategory, tag, setTag, tags, onSettings, mobile = false, onClose }) {
  return <div className="memo-sidebar flex h-full flex-col p-4">
    <div className="mb-7 flex items-center justify-between px-2 pt-3">
      <span className="memo-sidebar-brand text-xl font-semibold">备忘录</span>
      {mobile && <button type="button" aria-label="关闭导航" onClick={onClose} className="rounded-lg p-2"><X size={20}/></button>}
    </div>
    <nav aria-label="备忘分类" className="space-y-1">{categories.map((item) => <button key={item} onClick={() => { setCategory(item); setTag(''); onClose?.(); }} aria-current={category === item && !tag ? 'page' : undefined} className={`memo-sidebar-link flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${category === item && !tag ? 'memo-sidebar-active font-semibold' : ''}`}>{item === '账号上下文' ? <FolderKey size={17}/> : item === '日常杂事' ? <NotebookPen size={17}/> : <Archive size={17}/>} {item}</button>)}</nav>
    <div className="mt-7 mb-2 px-3 text-xs font-semibold uppercase tracking-wider opacity-70">高频标签</div>
    <div className="thin-scrollbar space-y-1 overflow-y-auto">{tags.map((item) => <button key={item.name} onClick={() => { setTag(item.name === tag ? '' : item.name); onClose?.(); }} aria-pressed={tag === item.name} className={`memo-sidebar-link flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm ${tag === item.name ? 'memo-sidebar-active' : ''}`}><span className="flex min-w-0 items-center gap-2"><Hash size={14}/><span className="truncate">{item.name}</span></span><span className="text-xs opacity-70">{item.count}</span></button>)}</div>
    <div className="memo-sidebar-footer mt-auto space-y-2 border-t pt-4"><a href="/api/backup/json" className="memo-sidebar-link flex items-center gap-2 rounded-lg px-3 py-2 text-sm"><Download size={16}/>一键备份</a><button onClick={onSettings} className="memo-sidebar-link flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm"><Settings size={16}/>设置</button></div>
  </div>;
}
