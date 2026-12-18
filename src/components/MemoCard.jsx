import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Archive, Bell, BrainCircuit, ChevronDown, ChevronUp, Clock, Pin, PinOff,
  Pencil, Trash2,
} from 'lucide-react';
import { api } from '../ui.jsx';
import { formatLocalTime } from '../format-local-time.js';

export function Highlight({ text, term }) {
  if (!term?.trim()) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(text).split(new RegExp(`(${escaped})`, 'ig')).map((part, index) => part.toLowerCase() === term.toLowerCase() ? <mark key={index}>{part}</mark> : part);
}

// B11：图片通过独立接口按需加载，列表数据里不再携带 base64。

export function MemoImage({ memo }) {
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    setSource(''); setFailed(false);
    api(`/api/memos/${encodeURIComponent(memo.id)}/image`, { responseType: 'blob' })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [memo.id, memo.has_image]);
  if (failed) return <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">图片加载失败，请刷新重试</p>;
  if (!source) return <p className="mt-3 text-xs text-slate-400">图片加载中…</p>;
  return <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50"><img src={source} alt="备忘图片" className="max-h-72 w-full object-contain"/></div>;
}

export function MemoCard({ memo, query, onEdit, onDelete, onTogglePin, onToggleArchive, onToggleNoAi, onAddEntry, onDeleteEntry }) {
  const [rawOpen, setRawOpen] = useState(false);
  const [entriesOpen, setEntriesOpen] = useState(false);
  const [entryInput, setEntryInput] = useState('');
  const [entryBusy, setEntryBusy] = useState(false);
  const relative = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' });
  const days = Math.round((new Date(memo.updated_at) - Date.now()) / 86400000);
  return <article className="soft-card animate-rise p-5 sm:p-6">
    <div className="flex items-start justify-between gap-4"><div><h3 className="text-lg font-bold text-slate-900"><Highlight text={memo.title} term={query}/></h3><div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400"><span>{relative.format(days, 'day')}</span><span>·</span><span>{memo.category}</span>{memo.is_pinned ? <span className="inline-flex items-center gap-1 text-indigo-700"><Pin size={12}/>置顶</span> : null}{memo.remind_at && <span className="inline-flex items-center gap-1 text-indigo-700"><Bell size={12}/>{memo.reminded_at ? '已提醒' : `提醒 ${memo.remind_at}`}</span>}</div></div></div>
    <div className="memo-markdown mt-4 text-sm text-slate-650"><ReactMarkdown>{memo.content}</ReactMarkdown></div>
    {memo.has_image && <MemoImage memo={memo}/>}
    <div className="mt-4 flex flex-wrap gap-2">{memo.tags.map((tag) => <span key={tag} className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700"># <Highlight text={tag} term={query}/></span>)}</div>
    <button onClick={() => setEntriesOpen(!entriesOpen)} className={`mt-3 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs ${(memo.entries || []).length ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}><Clock size={13}/>追加记录{(memo.entries || []).length ? ` ${memo.entries.length} 条` : ''}{entriesOpen ? <ChevronUp size={12}/> : <ChevronDown size={12}/>}</button>
    {entriesOpen && <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">{(memo.entries || []).map((entry) => <div key={entry.id} className="flex items-start gap-2 rounded-lg bg-white p-3 text-sm"><div className="min-w-0 flex-1"><div className="mb-1 text-[11px] text-slate-400">{formatLocalTime(entry.created_at)}</div><p className="whitespace-pre-wrap leading-6 text-slate-700">{entry.content}</p></div><button onClick={() => onDeleteEntry(memo, entry)} title="删除记录" className="rounded p-1 text-slate-300 hover:text-rose-500"><Trash2 size={13}/></button></div>)}<form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); const content = entryInput.trim(); if (!content || entryBusy) return; setEntryBusy(true); try { const succeeded = await onAddEntry(memo, content); if (succeeded) setEntryInput(''); } finally { setEntryBusy(false); } }}><input value={entryInput} onChange={(e) => setEntryInput(e.target.value)} disabled={entryBusy} placeholder="追加一条记录…" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none disabled:bg-slate-100 focus:border-indigo-400"/><button disabled={entryBusy} className="rounded-lg bg-slate-900 px-3 text-xs text-white disabled:opacity-60">{entryBusy ? '添加中…' : '添加'}</button></form></div>}
    {rawOpen && <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500"><Highlight text={memo.raw_draft || '没有保留原始草稿'} term={query}/></div>}
    <div className="mt-5 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-4 text-xs">
      <button onClick={() => setRawOpen(!rawOpen)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-50">{rawOpen ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}查看原文</button>
      <button onClick={() => onTogglePin(memo)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-50">{memo.is_pinned ? <PinOff size={14}/> : <Pin size={14}/>} {memo.is_pinned ? '取消置顶' : '置顶'}</button>
      <button onClick={() => onToggleArchive(memo)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-50"><Archive size={14}/>{memo.is_archived ? '恢复' : '归档'}</button>
      <button onClick={() => onToggleNoAi(memo)} className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 ${memo.no_ai ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-500 hover:bg-slate-50'}`}><BrainCircuit size={14}/>{memo.no_ai ? '不参与 AI' : '允许 AI 使用'}</button>
      <button onClick={() => onEdit(memo)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-50"><Pencil size={14}/>编辑</button>
      <button onClick={() => onDelete(memo)} className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-rose-500 hover:bg-rose-50"><Trash2 size={14}/>删除</button>
    </div>
  </article>;
}
