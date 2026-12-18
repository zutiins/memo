import {
  Archive, Download, FolderKey, Hash, NotebookPen, Settings, X,
} from 'lucide-react';

const categories = ['全部备忘', '账号上下文', '日常杂事', '已归档'];

export function Sidebar({ category, setCategory, tag, setTag, tags, onSettings, mobile = false, onClose }) {
  return <div className="flex h-full flex-col p-4">
    <div className="mb-4 flex items-center justify-between md:hidden"><span className="font-bold">导航</span><button onClick={onClose}><X/></button></div>
    <nav className="space-y-1">{categories.map((item) => <button key={item} onClick={() => { setCategory(item); setTag(''); onClose?.(); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${category === item && !tag ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>{item === '账号上下文' ? <FolderKey size={17}/> : item === '日常杂事' ? <NotebookPen size={17}/> : <Archive size={17}/>} {item}</button>)}</nav>
    <div className="mt-7 mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">高频标签</div>
    <div className="thin-scrollbar space-y-1 overflow-y-auto">{tags.map((item) => <button key={item.name} onClick={() => { setTag(item.name === tag ? '' : item.name); onClose?.(); }} className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm ${tag === item.name ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}><span className="flex items-center gap-2"><Hash size={14}/>{item.name}</span><span className="text-xs text-slate-400">{item.count}</span></button>)}</div>
    <div className="mt-auto space-y-2 border-t border-slate-100 pt-4"><a href="/api/backup/json" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Download size={16}/>一键备份</a><button onClick={onSettings} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Settings size={16}/>设置</button></div>
  </div>;
}
