import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Archive, Bell, BrainCircuit, Check, ChevronDown, ChevronUp, Clock, Download,
  FileArchive, FileJson, FolderKey, Hash, Image, Lock, Menu, NotebookPen, Pin,
  PinOff, Plus, RefreshCw, Search, Settings, Sparkles, Tag, Trash2, Upload,
  UserRound, X, Pencil, Save,
} from 'lucide-react';
import { api, Button, TagEditor } from './ui.jsx';
import EditDialog from './EditDialog.jsx';
import { runMemoAction } from './memo-action.js';
import { buildListParams, mergeMemos } from './memo-list.js';
import { formatLocalTime } from './format-local-time.js';

const categories = ['全部备忘', '账号上下文', '日常杂事', '已归档'];

function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setLoading(true); setError('');
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password, remember }) });
      onLogin();
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  return <main className="min-h-screen bg-[radial-gradient(circle_at_top,#eef2ff_0,#f8fafc_42%,#fff_100%)] px-5 py-16">
    <div className="mx-auto mt-[8vh] max-w-md soft-card p-8 sm:p-10">
      <div className="mb-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-200"><NotebookPen size={27}/></div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">AI 备忘录</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">你的账号上下文与日常杂事，都安静地留在这里。</p>
      <form className="mt-8 space-y-4" onSubmit={submit}>
        <label className="block text-sm font-medium text-slate-700">访问密码</label>
        <input autoFocus type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="输入 APP_PASSWORD" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"/>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-indigo-600"/>本机 30 天免登录</label>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>}
        <Button className="w-full" disabled={!password || loading}>{loading ? <RefreshCw className="animate-spin" size={17}/> : <Lock size={17}/>}解锁</Button>
      </form>
    </div>
  </main>;
}

function Composer({ onSaved }) {
  const [draft, setDraft] = useState('');
  const [polished, setPolished] = useState(null);
  const [imageData, setImageData] = useState('');
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [noAi, setNoAi] = useState(false);
  const inputRef = useRef(null);

  function reset() { setDraft(''); setPolished(null); setImageData(''); setInstruction(''); setNoAi(false); setMessage(''); }

  function loadImage(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setMessage('请选择图片文件');
    if (file.size > 7.5 * 1024 * 1024) return setMessage('图片不能超过 7.5MB');
    const reader = new FileReader();
    reader.onload = () => { setImageData(String(reader.result || '')); setMessage(''); };
    reader.onerror = () => setMessage('读取图片失败');
    reader.readAsDataURL(file);
  }

  function handlePaste(event) {
    const file = [...(event.clipboardData?.files || [])].find((item) => item.type.startsWith('image/'));
    if (file) loadImage(file);
  }

  async function polish() {
    if (!draft.trim() && !imageData) return;
    setLoading(true); setMessage('');
    try {
      const result = await api('/api/ai/polish', { method: 'POST', body: JSON.stringify({ rawDraft: draft, instruction, imageData }) });
      setPolished(result);
    } catch (err) { setMessage(err.message); }
    finally { setLoading(false); }
  }

  async function saveDirect() {
    if (!draft.trim() && !imageData) return;
    const text = draft.trim();
    const isImageOnly = !text && Boolean(imageData);
    setLoading(true);
    try {
      await api('/api/memos', { method: 'POST', body: JSON.stringify({ title: isImageOnly ? '图片备忘' : (text.split('\n')[0] || '图片备忘').slice(0, 40), content: text || '图片备忘', raw_draft: draft, category: '日常杂事', tags: [], no_ai: noAi, image_data: imageData || null }) });
      reset(); onSaved();
    } catch (err) { setMessage(err.message); }
    finally { setLoading(false); }
  }

  async function accept() {
    if (!polished?.title.trim()) return;
    setLoading(true);
    try {
      const payload = { ...polished, raw_draft: draft, no_ai: noAi, image_data: imageData || null };
      await api('/api/memos', { method: 'POST', body: JSON.stringify(payload) });
      reset(); onSaved();
    } catch (err) { setMessage(err.message); }
    finally { setLoading(false); }
  }

  return <section ref={inputRef} className="soft-card overflow-hidden">
    <div className="p-5 sm:p-6">
      <div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">随手记</h2><p className="mt-1 text-xs text-slate-400">先记下来，结构可以交给 AI</p></div></div>
      <textarea value={draft} onPaste={handlePaste} onChange={(e) => setDraft(e.target.value)} rows={5} placeholder="输入文字，或直接粘贴截图让 AI 识别……" className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 p-4 leading-7 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-50"/>
      {imageData && <div className="relative mt-3 inline-block"><img src={imageData} alt="待识别图片" className="max-h-56 rounded-xl border border-slate-200 object-contain"/><button type="button" onClick={() => setImageData('')} className="absolute -right-2 -top-2 rounded-full bg-slate-900 p-1 text-white"><X size={14}/></button></div>}
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Image size={16}/>选择图片<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => loadImage(e.target.files?.[0])}/></label>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={(!draft.trim() && !imageData) || loading} onClick={saveDirect}><Save size={16}/>直接保存</Button>
        <Button disabled={(!draft.trim() && !imageData) || loading} onClick={polish}>{loading ? <RefreshCw className="animate-spin" size={16}/> : <Sparkles size={16}/>}AI 润色整理</Button>
      </div>
      {message && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{message}</p>}
    </div>
    {polished && <div className="animate-rise border-t border-slate-100 bg-slate-50/60 p-4 sm:p-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-slate-100 p-4"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">原始草稿 · 只读</p><div className="whitespace-pre-wrap text-sm leading-7 text-slate-600">{draft}</div></div>
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-500">标题</label><input value={polished.title} onChange={(e) => setPolished({ ...polished, title: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold outline-none focus:border-indigo-400"/></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-500">正文</label><textarea rows={7} value={polished.content} onChange={(e) => setPolished({ ...polished, content: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 leading-7 outline-none focus:border-indigo-400"/></div>
          <div className="flex gap-3"><select value={polished.category} onChange={(e) => setPolished({ ...polished, category: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"><option>账号上下文</option><option>日常杂事</option></select></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-500">提醒时间（Asia/Shanghai）</label><input type="datetime-local" value={polished.remind_at ? polished.remind_at.replace(' ', 'T') : ''} onChange={(e) => setPolished({ ...polished, remind_at: e.target.value ? e.target.value.replace('T', ' ') : null })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"/></div>
          <TagEditor tags={polished.tags || []} setTags={(tags) => setPolished({ ...polished, tags })}/>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={noAi} onChange={(e) => setNoAi(e.target.checked)} className="h-4 w-4 rounded border-slate-300"/>不参与 AI 搜索和后续 AI 问答</label>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><label className="mb-1.5 block text-xs text-slate-500">微调要求（可选）</label><input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="例如：标题再短一点，突出续费时间" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400"/></div>
        <Button variant="secondary" onClick={polish} disabled={loading}><RefreshCw size={15}/>重新润色</Button>
        <Button onClick={accept} disabled={loading}><Check size={16}/>采纳并保存</Button>
      </div>
    </div>}
  </section>;
}

function Highlight({ text, term }) {
  if (!term?.trim()) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(text).split(new RegExp(`(${escaped})`, 'ig')).map((part, index) => part.toLowerCase() === term.toLowerCase() ? <mark key={index}>{part}</mark> : part);
}

// B11：图片通过独立接口按需加载，列表数据里不再携带 base64。
function MemoImage({ memo }) {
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

function MemoCard({ memo, query, onEdit, onDelete, onTogglePin, onToggleArchive, onToggleNoAi, onAddEntry, onDeleteEntry }) {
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

function SettingsDrawer({ open, onClose, onImported }) {
  const [form, setForm] = useState({ baseUrl: '', model: '', apiKey: '', systemPrompt: '' });
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [status, setStatus] = useState('');
  const [pwdStatus, setPwdStatus] = useState('');
  const [externalToken, setExternalToken] = useState('');
  const [tagMgmt, setTagMgmt] = useState({ source: '', target: '' });
  const fileRef = useRef(null);
  useEffect(() => { if (open) api('/api/settings').then((data) => { setForm({ ...data, apiKey: '' }); setExternalToken(''); }).catch((err) => setStatus(err.message)); }, [open]);
  const [allTags, setAllTags] = useState([]);
  useEffect(() => {
    if (!open) return;
    api('/api/tags').then((data) => setAllTags(data.tags.map((item) => [item.name, item.count]))).catch(() => setAllTags([]));
  }, [open, status]);
  async function save() {
    try {
      const { backup, ...settings } = form;
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settings,
          backupEnabled: Boolean(backup?.enabled),
        }),
      });
      setStatus('配置已保存');
    } catch (err) {
      setStatus(err.message);
    }
  }
  async function test() { setStatus('正在测试连接……'); try { const result = await api('/api/settings/test', { method: 'POST' }); setStatus(`连接成功：${result.message}`); } catch (err) { setStatus(`连接失败：${err.message}`); } }
  async function testReminder() { try { await api('/api/settings/reminder-test', { method: 'POST' }); setStatus('提醒测试已发送'); } catch (err) { setStatus(`提醒测试失败：${err.message}`); } }
  async function rotateToken() { try { const result = await api('/api/settings/external-token', { method: 'POST' }); setExternalToken(result.token); setStatus('新 Token 已生成；请立即复制保存，关闭设置后将不再显示。'); } catch (err) { setStatus(err.message); } }
  async function renameTag(mode) {
    const source = tagMgmt.source; const target = tagMgmt.target.trim();
    if (!source) return setStatus('请选择原标签');
    if (!target) return setStatus(mode === 'merge' ? '请选择要合并到的标签' : '请输入新标签名');
    if (source === target) return setStatus('原标签和目标标签不能相同');
    try {
      const result = await api('/api/tags/rename', { method: 'POST', body: JSON.stringify({ source, target }) });
      setStatus(`${mode === 'merge' ? '已把' : '已将'} #${source} ${mode === 'merge' ? '合并进' : '重命名为'} #${target}，更新了 ${result.updated} 条备忘`);
      setTagMgmt({ source: '', target: '' });
      onImported?.();
    } catch (err) { setStatus(err.message); }
  }
  async function runBackupNow() {
    setStatus('正在备份并上传坚果云……');
    try {
      const result = await api('/api/settings/backup-test', { method: 'POST' });
      setStatus(`备份成功：${result.result.file}，已上传坚果云${result.result.removedRemote.length ? `，清理云盘 ${result.result.removedRemote.length} 个旧版本` : ''}${result.result.removedLocal.length ? `，清理本地 ${result.result.removedLocal.length} 个旧版本` : ''}`);
    } catch (err) { setStatus(err.message); }
  }
  async function restore(file) { const data = new FormData(); data.append('file', file); try { const result = await api('/api/backup/import', { method: 'POST', body: data }); setStatus(`导入完成：新增 ${result.added} 条、更新 ${result.updated} 条、跳过 ${result.skipped} 条`); onImported(); } catch (err) { setStatus(err.message); } }
  async function changePwd() {
    setPwdStatus('');
    if (pwd.newPassword !== pwd.confirmPassword) return setPwdStatus('两次输入的新密码不一致');
    if (pwd.newPassword.length < 12) return setPwdStatus('新密码至少需要 12 位');
    try {
      await api('/api/auth/password', { method: 'PUT', body: JSON.stringify(pwd) });
      setPwd({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwdStatus('登录密码已更新，并已续期当前会话');
    } catch (err) { setPwdStatus(err.message); }
  }
  return <>{open && <button aria-label="关闭设置" className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[2px]" onClick={onClose}/>}<aside className={`fixed right-0 top-0 z-50 h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl transition-transform duration-300 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
    <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">设置</h2><p className="mt-1 text-sm text-slate-500">AI 接口、提示词与数据备份</p></div><button onClick={onClose} className="rounded-xl p-2 hover:bg-slate-100"><X/></button></div>
    <div className="mt-8 space-y-6">
      <section><h3 className="mb-4 flex items-center gap-2 font-semibold"><BrainCircuit size={18} className="text-indigo-600"/>AI 接口配置</h3><div className="space-y-3"><input value={form.baseUrl || ''} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="Base URL，例如 https://api.example.com/v1" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><input type="password" value={form.apiKey || ''} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder={form.apiKeyMasked ? `已保存：${form.apiKeyMasked}，留空不修改` : 'API Key'} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><input value={form.model || ''} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Model 名称" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><div className="flex gap-2"><Button onClick={save}><Save size={15}/>保存配置</Button><Button variant="secondary" onClick={test}><Sparkles size={15}/>测试连接</Button></div></div></section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-3 font-semibold">润色提示词</h3><textarea rows={8} value={form.systemPrompt || ''} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} className="w-full rounded-xl border border-slate-200 p-3 text-sm leading-6 outline-none focus:border-indigo-400"/><button onClick={() => setForm({ ...form, systemPrompt: '' })} className="mt-2 text-sm text-indigo-600">恢复默认（保存后生效）</button></section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-4 flex items-center gap-2 font-semibold"><Bell size={18} className="text-indigo-600"/>提醒推送</h3><div className="space-y-3"><label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={!!form.reminderTelegramEnabled} onChange={(e) => setForm({ ...form, reminderTelegramEnabled: e.target.checked })} className="h-4 w-4 rounded border-slate-300"/>通过 Telegram 通知我</label><input value={form.reminderTelegramChatId || ''} onChange={(e) => setForm({ ...form, reminderTelegramChatId: e.target.value })} placeholder="Telegram Chat ID，例如 674337976" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"/><input value={form.reminderWebhookUrl || ''} onChange={(e) => setForm({ ...form, reminderWebhookUrl: e.target.value })} placeholder="可选：通用 Webhook 或 Bark URL" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"/><p className="text-xs leading-5 text-slate-400">勾选后到期提醒每分钟检查一次，直接发到该 Telegram 对话。未勾选时才使用下方 Webhook。</p><div className="flex gap-2"><Button onClick={save}><Save size={15}/>保存提醒设置</Button><Button variant="secondary" onClick={testReminder}><Bell size={15}/>发送测试</Button></div></div></section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-4 flex items-center gap-2 font-semibold"><Plus size={18} className="text-indigo-600"/>外部快捷录入</h3><p className="mb-3 text-sm leading-6 text-slate-500">生成 Token 后可向 <code className="rounded bg-slate-100 px-1.5 py-0.5">POST /api/external/memos</code> 发送 Bearer Token 和 <code className="rounded bg-slate-100 px-1.5 py-0.5">text</code>；重新生成会立即使旧 Token 失效。</p><Button variant="secondary" onClick={rotateToken}>生成 / 轮换 Token</Button>{externalToken && <div className="mt-3 rounded-xl bg-amber-50 p-3"><p className="mb-2 text-xs font-medium text-amber-800">仅显示一次，请立即保存：</p><code className="block break-all text-xs text-amber-900">{externalToken}</code></div>}{!externalToken && form.externalApiTokenMasked && <p className="mt-3 text-xs text-slate-400">当前 Token：{form.externalApiTokenMasked}</p>}</section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-4 flex items-center gap-2 font-semibold"><Tag size={18} className="text-indigo-600"/>标签管理</h3><p className="mb-3 text-sm leading-6 text-slate-500">AI 生成的重复标签可以在这里重命名或合并，关联的备忘会自动批量更新。</p><div className="space-y-2">
        <select value={tagMgmt.source} onChange={(e) => setTagMgmt({ ...tagMgmt, source: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"><option value="">选择原标签…</option>{allTags.map(([name, count]) => <option key={name} value={name}>#{name}（{count}）</option>)}</select>
        <div className="flex gap-2"><input value={tagMgmt.target} onChange={(e) => setTagMgmt({ ...tagMgmt, target: e.target.value })} placeholder="新标签名" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"/><Button disabled={!tagMgmt.source || !tagMgmt.target.trim()} onClick={() => renameTag('rename')}>重命名</Button></div>
        <div className="flex gap-2"><select value="" onChange={(e) => setTagMgmt({ ...tagMgmt, target: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-400"><option value="">合并到已有标签…</option>{allTags.filter(([name]) => name !== tagMgmt.source).map(([name, count]) => <option key={name} value={name}>#{name}（{count}）</option>)}</select><Button variant="secondary" disabled={!tagMgmt.source || !tagMgmt.target} onClick={() => renameTag('merge')}>合并</Button></div>
      </div></section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-4 flex items-center gap-2 font-semibold"><Archive size={18} className="text-indigo-600"/>数据备份与恢复</h3>
        <div className="mb-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!(form.backup && form.backup.enabled)} onChange={(e) => setForm({ ...form, backup: { ...(form.backup || {}), enabled: e.target.checked } })} className="h-4 w-4 rounded border-slate-300"/>自动备份到坚果云（每周一次）</label>
          <p className="mt-2 text-xs leading-5 text-slate-400">{form.backup?.webdavConfigured ? 'WebDAV 已配置。' : 'WebDAV 未配置。'}为节省空间，本地与坚果云各保留最近 2 份快照；上传成功后自动清理旧版本。</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2"><a href="/api/backup/json" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm hover:bg-slate-50"><FileJson size={17}/>导出 JSON</a><a href="/api/backup/markdown" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm hover:bg-slate-50"><FileArchive size={17}/>Markdown 压缩包</a><button onClick={() => fileRef.current?.click()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm hover:bg-slate-50 sm:col-span-2"><Upload size={17}/>导入 JSON 恢复</button><Button variant="secondary" onClick={runBackupNow} className="w-full sm:col-span-2"><Download size={17}/>立即备份并上传坚果云</Button><input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])}/></div></section>
      <section className="border-t border-slate-100 pt-6"><h3 className="mb-4 flex items-center gap-2 font-semibold"><Lock size={18} className="text-indigo-600"/>修改登录密码</h3><div className="space-y-3"><input type="password" value={pwd.currentPassword} onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })} placeholder="当前密码" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><input type="password" value={pwd.newPassword} onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })} placeholder="新密码（至少 12 位）" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><input type="password" value={pwd.confirmPassword} onChange={(e) => setPwd({ ...pwd, confirmPassword: e.target.value })} placeholder="再次输入新密码" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-indigo-400"/><Button onClick={changePwd}><Check size={15}/>更新密码</Button>{pwdStatus && <p className="text-sm text-slate-600">{pwdStatus}</p>}</div></section>
      {status && <p className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-700">{status}</p>}
    </div>
  </aside></>;
}

function Sidebar({ category, setCategory, tag, setTag, tags, onSettings, mobile = false, onClose }) {
  return <div className="flex h-full flex-col p-4">
    <div className="mb-4 flex items-center justify-between md:hidden"><span className="font-bold">导航</span><button onClick={onClose}><X/></button></div>
    <nav className="space-y-1">{categories.map((item) => <button key={item} onClick={() => { setCategory(item); setTag(''); onClose?.(); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${category === item && !tag ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>{item === '账号上下文' ? <FolderKey size={17}/> : item === '日常杂事' ? <NotebookPen size={17}/> : <Archive size={17}/>} {item}</button>)}</nav>
    <div className="mt-7 mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">高频标签</div>
    <div className="thin-scrollbar space-y-1 overflow-y-auto">{tags.map((item) => <button key={item.name} onClick={() => { setTag(item.name === tag ? '' : item.name); onClose?.(); }} className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm ${tag === item.name ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}><span className="flex items-center gap-2"><Hash size={14}/>{item.name}</span><span className="text-xs text-slate-400">{item.count}</span></button>)}</div>
    <div className="mt-auto space-y-2 border-t border-slate-100 pt-4"><a href="/api/backup/json" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Download size={16}/>一键备份</a><button onClick={onSettings} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Settings size={16}/>设置</button></div>
  </div>;
}

function Workspace({ onLogout }) {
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
  async function remove(memo) {
    if (!window.confirm(`确定删除“${memo.title}”吗？`)) return;
    await runAction(async () => { await api(`/api/memos/${memo.id}`, { method: 'DELETE' }); await load(); }, `已删除“${memo.title}”`);
  }
  async function logout() { await api('/api/auth/logout', { method: 'POST' }); onLogout(); }

  return <div className="min-h-screen bg-[#f7f8fb] pb-20 md:pb-0">
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-3 px-4 lg:px-7">
        <button className="rounded-xl p-2 hover:bg-slate-100 md:hidden" onClick={() => setMobileMenu(true)}><Menu size={21}/></button>
        <div className="hidden min-w-48 items-center gap-2 font-bold text-slate-900 md:flex"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white"><NotebookPen size={19}/></div>AI 备忘录</div>
        <div className="relative mx-auto flex w-full max-w-2xl items-center rounded-2xl border border-slate-200 bg-slate-50 p-1 focus-within:border-indigo-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-50">
          <Search className="ml-3 text-slate-400" size={18}/><input ref={searchRef} value={query} onChange={(e) => { setQuery(e.target.value); setAiIds(null); setAiResults([]); }} onKeyDown={(e) => e.key === 'Enter' && aiMode && aiSearch()} placeholder={aiMode ? '描述你想找的内容，按回车进行 AI 模糊搜' : '搜索标题、正文、标签和原始草稿…'} className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none"/><button onClick={() => { setAiMode(!aiMode); setAiIds(null); setAiResults([]); }} className={`shrink-0 rounded-xl px-3 py-2 text-xs font-medium transition ${aiMode ? 'bg-indigo-600 text-white' : 'bg-white text-slate-500 shadow-sm'}`}>{aiMode ? 'AI 模糊搜' : '关键词'}</button>
        </div>
        <button onClick={() => setSettingsOpen(true)} className="rounded-xl p-2.5 text-slate-500 hover:bg-slate-100"><Settings size={20}/></button><button onClick={logout} className="hidden rounded-xl p-2.5 text-slate-500 hover:bg-slate-100 sm:block" title="锁定"><Lock size={20}/></button>
      </div>
    </header>
    <div className="mx-auto flex max-w-[1600px]">
      <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 border-r border-slate-200/80 bg-white md:block"><Sidebar {...{ category, setCategory, tag, setTag, tags }} onSettings={() => setSettingsOpen(true)}/></aside>
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-5xl space-y-6"><Composer onSaved={load}/>
          <div className="flex items-center justify-between"><div><h2 className="text-lg font-bold text-slate-900">{tag ? `# ${tag}` : category}</h2><p className="mt-1 text-xs text-slate-400">{visibleMemos.length} 条备忘</p></div>{aiMode && aiIds && <Button variant="secondary" onClick={() => { setAiIds(null); setAiResults([]); }}>清除 AI 结果</Button>}</div>
          {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
          <div className="space-y-4">{visibleMemos.length ? visibleMemos.map((memo) => <MemoCard key={memo.id} memo={memo} query={!aiMode ? query : ''} onEdit={setEditing} onDelete={remove} onTogglePin={togglePin} onToggleArchive={toggleArchive} onToggleNoAi={toggleNoAi} onAddEntry={addEntry} onDeleteEntry={deleteEntry}/>) : <div className="soft-card py-20 text-center"><NotebookPen className="mx-auto text-slate-300" size={38}/><p className="mt-4 font-medium text-slate-500">{aiMode && aiIds ? '没有找到匹配的备忘' : '这里还没有备忘'}</p><p className="mt-1 text-sm text-slate-400">从上面的随手记开始吧</p></div>}</div>
          {!(aiMode && aiIds) && listMeta.hasMore && <div className="flex justify-center"><Button variant="secondary" onClick={loadMore}>加载更多</Button></div>}
        </div>
      </main>
    </div>
    {mobileMenu && <><button className="fixed inset-0 z-40 bg-slate-900/20" onClick={() => setMobileMenu(false)}/><aside className="fixed inset-y-0 left-0 z-50 w-72 bg-white shadow-2xl"><Sidebar {...{ category, setCategory, tag, setTag, tags }} mobile onClose={() => setMobileMenu(false)} onSettings={() => { setMobileMenu(false); setSettingsOpen(true); }}/></aside></>}
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur md:hidden"><button className="flex flex-col items-center gap-1 text-[10px] text-indigo-600"><NotebookPen size={19}/>备忘</button><button onClick={() => setMobileMenu(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><Archive size={19}/>分类</button><button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="mx-auto -mt-7 flex h-13 w-13 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-200"><Plus size={25}/></button><button onClick={() => setMobileMenu(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><Tag size={19}/>标签</button><button onClick={() => setSettingsOpen(true)} className="flex flex-col items-center gap-1 text-[10px] text-slate-500"><UserRound size={19}/>我的</button></nav>
    <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} onImported={load}/>
    {editing && <EditDialog key={editing.id} memo={editing} onSaved={load} onClose={() => setEditing(null)}/>}
  </div>;
}

export default function App() {
  const [state, setState] = useState('loading');
  useEffect(() => { api('/api/auth/session').then(() => setState('ready')).catch(() => setState('login')); }, []);
  if (state === 'loading') return <div className="flex min-h-screen items-center justify-center text-indigo-600"><RefreshCw className="animate-spin"/></div>;
  if (state === 'login') return <Login onLogin={() => setState('ready')}/>;
  return <Workspace onLogout={() => setState('login')}/>;
}
