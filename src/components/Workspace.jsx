import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, Lock, Menu, NotebookPen, Plus, RefreshCw, Search, Settings, Tag,
  UserRound,
} from 'lucide-react';
import { api, Button } from '../ui.jsx';
import { groupMemosByDate } from '../memo-groups.js';
import EditDialog from '../EditDialog.jsx';
import { runMemoAction } from '../memo-action.js';
import { buildListParams, mergeMemos } from '../memo-list.js';
import { Composer } from './Composer.jsx';
import { MemoCard } from './MemoCard.jsx';
import { SettingsDrawer } from './SettingsDrawer.jsx';
import { Sidebar } from './Sidebar.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';

export function Workspace({ onLogout }) {
  const [memos, setMemos] = useState([]);
  const [listMeta, setListMeta] = useState({ hasMore: false, nextOffset: 0 });
  const [tags, setTags] = useState([]);
  const [category, setCategory] = useState('全部备忘');
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [aiMode, setAiMode] = useState(false);
  const [aiIds, setAiIds] = useState(null);
  const [aiResults, setAiResults] = useState([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const searchRef = useRef(null);
  // B11：序号用于丢弃过期响应；切换分类或搜索词后，旧请求的结果不再写入状态。
  const requestSeq = useRef(0);
  const loadingMore = useRef(false);
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const params = buildListParams({ category, tag, query, aiMode });
      const [memoData, tagData] = await Promise.all([api(`/api/memos?${params}`), api('/api/tags')]);
      if (seq !== requestSeq.current) return;
      setMemos(memoData.memos);
      setListMeta({ hasMore: Boolean(memoData.hasMore), nextOffset: memoData.nextOffset ?? memoData.memos.length });
      setTags(tagData.tags); setError('');
    } catch (err) { if (seq === requestSeq.current) setError(err.message); }
  }, [category, tag, query, aiMode]);

  async function loadMore() {
    if ((aiMode && aiIds) || loadingMore.current || !listMeta.hasMore) return;
    loadingMore.current = true;
    const seq = requestSeq.current;
    try {
      const params = buildListParams({ category, tag, query, aiMode, offset: listMeta.nextOffset });
      const data = await api(`/api/memos?${params}`);
      if (seq !== requestSeq.current) return;
      setMemos((prev) => mergeMemos(prev, data.memos));
      setListMeta({ hasMore: Boolean(data.hasMore), nextOffset: data.nextOffset ?? listMeta.nextOffset + (data.memos || []).length });
      setError('');
    } catch (err) { if (seq === requestSeq.current) setError(err.message); }
    finally { loadingMore.current = false; }
  }

  // Keep both normal-list and AI-search results in sync when timeline entries change.
  function patchMemoEntries(memoId, updater) {
    const patch = (list) => list.map((item) => item.id === memoId ? { ...item, entries: updater(item.entries || []) } : item);
    setMemos(patch);
    setAiResults(patch);
  }

  // B10：置顶、归档、删除等操作失败时给出提示，不让错误静默消失。
  function runAction(action, successMessage) {
    return runMemoAction(action, {
      onSuccess: (message) => {
        setError('');
        setNotice(message);
      },
      onError: (message) => {
        setNotice('');
        setError(message);
      },
    }, successMessage);
  }
  function togglePin(memo) { return runAction(() => api(`/api/memos/${memo.id}`, { method: 'PUT', body: JSON.stringify({ is_pinned: !memo.is_pinned }) }).then(load)); }
  function toggleArchive(memo) { return runAction(() => api(`/api/memos/${memo.id}`, { method: 'PUT', body: JSON.stringify({ is_archived: !memo.is_archived }) }).then(load)); }
  function toggleNoAi(memo) { return runAction(() => api(`/api/memos/${memo.id}`, { method: 'PUT', body: JSON.stringify({ no_ai: !memo.no_ai }) }).then(load)); }
  function addEntry(memo, content) {
    return runAction(async () => {
      const result = await api(`/api/memos/${memo.id}/entries`, { method: 'POST', body: JSON.stringify({ content }) });
      if (result?.entry) patchMemoEntries(memo.id, (entries) => [...entries, result.entry]);
      await load();
    });
  }
  function deleteEntry(memo, entry) {
    return runAction(async () => {
      await api(`/api/memos/${memo.id}/entries/${entry.id}`, { method: 'DELETE' });
      patchMemoEntries(memo.id, (entries) => entries.filter((item) => item.id !== entry.id));
      await load();
    });
  }

  useEffect(() => { const timer = setTimeout(load, 120); return () => clearTimeout(timer); }, [load]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => { const handler = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, []);

  async function aiSearch() {
    if (!query.trim()) { setAiIds(null); setAiResults([]); return; }
    try { const result = await api('/api/ai/search', { method: 'POST', body: JSON.stringify({ query }) }); setAiIds(result.ids); setAiResults(result.memos || []); setError(''); } catch (err) { setError(err.message); }
  }

  const visibleMemos = useMemo(() => aiMode && aiIds ? aiResults : memos, [memos, aiMode, aiIds, aiResults]);
  // 只对当前已加载内容做视觉分组，不改变服务端排序与分页。
  const memoGroups = useMemo(() => groupMemosByDate(visibleMemos), [visibleMemos]);
  async function remove(memo) {
    if (!window.confirm(`确定删除“${memo.title}”吗？`)) return;
    await runAction(async () => { await api(`/api/memos/${memo.id}`, { method: 'DELETE' }); await load(); }, `已删除“${memo.title}”`);
  }
  async function logout() { await api('/api/auth/logout', { method: 'POST' }); onLogout(); }

  return <div className="min-h-screen app-bg pb-20 md:pb-0">
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-3 px-4 lg:px-7">
        <button className="rounded-xl p-2.5 hover:bg-slate-100 lg:hidden" onClick={() => setMobileMenu(true)} aria-label="打开导航"><Menu size={21}/></button>
        <div className="hidden min-w-48 items-center gap-2 font-bold text-slate-900 lg:flex"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white"><NotebookPen size={19}/></div>AI 备忘录</div>
        <div className="relative mx-auto flex w-full max-w-2xl items-center rounded-2xl border border-slate-200 bg-slate-50 p-1 focus-within:border-indigo-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-50">
          <Search className="ml-3 text-slate-400" size={18}/><input ref={searchRef} value={query} onChange={(e) => { setQuery(e.target.value); setAiIds(null); setAiResults([]); }} onKeyDown={(e) => e.key === 'Enter' && aiMode && aiSearch()} placeholder={aiMode ? '描述你想找的内容，按回车进行 AI 模糊搜' : '搜索标题、正文、标签和原始草稿…'} className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none"/><button onClick={() => { setAiMode(!aiMode); setAiIds(null); setAiResults([]); }} className={`shrink-0 rounded-xl px-3 py-2 text-xs font-medium transition ${aiMode ? 'bg-indigo-600 text-white' : 'bg-white text-slate-500 shadow-sm'}`}>{aiMode ? 'AI 模糊搜' : '关键词'}</button>
        </div>
        <div className="hidden lg:block"><ThemeToggle/></div>
        <button onClick={() => setSettingsOpen(true)} aria-label="打开设置" className="rounded-xl p-2.5 text-slate-500 hover:bg-slate-100"><Settings size={20}/></button><button onClick={logout} aria-label="锁定并退出" className="hidden rounded-xl p-2.5 text-slate-500 hover:bg-slate-100 sm:block" title="锁定"><Lock size={20}/></button>
      </div>
    </header>
    <div className="mx-auto flex max-w-[1600px]">
      <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 md:block"><Sidebar {...{ category, setCategory, tag, setTag, tags }} onSettings={() => setSettingsOpen(true)}/></aside>
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-5xl space-y-6"><Composer onSaved={load}/>
          <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-slate-900">{tag ? `# ${tag}` : category}</h2><p className="mt-1 text-xs text-slate-400">{visibleMemos.length} 条备忘</p></div>{aiMode && aiIds && <Button variant="secondary" onClick={() => { setAiIds(null); setAiResults([]); }}>清除 AI 结果</Button>}</div>
          {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
          {visibleMemos.length ? <div className="space-y-8">{memoGroups.map((group) => <section key={group.title} aria-label={group.title}>
            <div className="mb-3 flex items-center gap-3"><h3 className="text-sm font-semibold text-slate-500">{group.title}</h3><div className="h-px flex-1 bg-slate-200"/><span className="text-xs text-slate-400">{group.memos.length} 条</span></div>
            <div className="space-y-4">{group.memos.map((memo) => <MemoCard key={memo.id} memo={memo} query={!aiMode ? query : ''} onEdit={setEditing} onDelete={remove} onTogglePin={togglePin} onToggleArchive={toggleArchive} onToggleNoAi={toggleNoAi} onAddEntry={addEntry} onDeleteEntry={deleteEntry}/>)}</div>
          </section>)}</div> : <div className="soft-card py-20 text-center"><NotebookPen className="mx-auto text-slate-300" size={38}/><p className="mt-4 font-medium text-slate-500">{aiMode && aiIds ? '没有找到匹配的备忘' : '这里还没有备忘'}</p><p className="mt-1 text-sm text-slate-400">从上面的随手记开始吧</p></div>}
          {!(aiMode && aiIds) && listMeta.hasMore && <div className="flex justify-center"><Button variant="secondary" onClick={loadMore}>加载更多</Button></div>}
        </div>
      </main>
    </div>
    {mobileMenu && <><button className="fixed inset-0 z-40" style={{ background: 'var(--scrim)' }} onClick={() => setMobileMenu(false)} aria-label="关闭导航"/><aside className="fixed inset-y-0 left-0 z-50 w-72 shadow-2xl"><Sidebar {...{ category, setCategory, tag, setTag, tags }} mobile onClose={() => setMobileMenu(false)} onSettings={() => { setMobileMenu(false); setSettingsOpen(true); }}/></aside></>}
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur md:hidden" aria-label="移动端导航"><button className="flex flex-col items-center gap-1 text-[10px] text-indigo-600"><NotebookPen size={19}/>备忘</button><button onClick={() => setMobileMenu(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><Archive size={19}/>分类</button><button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="mx-auto -mt-7 flex h-13 w-13 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-200"><Plus size={25}/></button><button onClick={() => setMobileMenu(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><Tag size={19}/>标签</button><button onClick={() => setSettingsOpen(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><UserRound size={19}/>我的</button></nav>
    <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} onImported={load}/>
    {editing && <EditDialog key={editing.id} memo={editing} onSaved={load} onClose={() => setEditing(null)}/>}
  </div>;
}
