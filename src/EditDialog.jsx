// B2：编辑备忘的独立弹窗。
// 状态与「随手记」Composer 完全分离，避免点击“编辑”覆盖未保存的草稿。
// 纯函数 memoToEditState / buildEditPayload 定义在 edit-state.js，便于单测防止回归。

import { useEffect, useRef, useState } from 'react';
import { Check, Image, RefreshCw, X } from 'lucide-react';
import { api, Button, TagEditor } from './ui.jsx';
import { memoToEditState, buildEditPayload } from './edit-state.js';

function EditDialog({ memo, onSaved, onClose }) {
  const [state, setState] = useState(() => memoToEditState(memo));
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [message, setMessage] = useState('');
  // B11：列表不再携带 image_data，编辑时按需从单条接口取完整详情。
  // 保存时只有真正改动过图片才提交 image_data，避免清空未改动的图片。
  const [imageDirty, setImageDirty] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!memo?.id || memo.image_data !== undefined) return undefined;
    setDetailLoading(true);
    api(`/api/memos/${memo.id}`)
      .then((data) => {
        if (cancelled || !data?.memo) return;
        setState((prev) => (prev ? { ...prev, image_data: data.memo.image_data || '', raw_draft: data.memo.raw_draft ?? prev.raw_draft, no_ai: Boolean(data.memo.no_ai) } : prev));
      })
      .catch((err) => { if (!cancelled) setMessage(err.message || '加载备忘图片失败'); })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [memo?.id, memo?.image_data]);

  if (!state) return null;

  function patch(field, value) { setState((prev) => ({ ...prev, [field]: value })); }

  function loadImage(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setMessage('请选择图片文件');
    if (file.size > 7.5 * 1024 * 1024) return setMessage('图片不能超过 7.5MB');
    const reader = new FileReader();
    reader.onload = () => { patch('image_data', String(reader.result || '')); setImageDirty(true); setMessage(''); };
    reader.onerror = () => setMessage('读取图片失败');
    reader.readAsDataURL(file);
  }

  function removeImage() {
    patch('image_data', '');
    setImageDirty(true);
  }

  async function save() {
    if (!state.title.trim()) return setMessage('标题不能为空');
    setLoading(true); setMessage('');
    try {
      const payload = buildEditPayload(state);
      // 图片没有改动时不下发 image_data，后端保持原图。
      if (!imageDirty) delete payload.image_data;
      await api(`/api/memos/${memo.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      onSaved();
      onClose();
    } catch (err) { setMessage(err.message); }
    finally { setLoading(false); }
  }

  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="soft-card max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-b-none p-5 sm:rounded-2xl sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <div><h2 className="font-semibold text-slate-900">编辑备忘</h2><p className="mt-1 text-xs text-slate-400">与随手记草稿互相独立</p></div>
        <Button variant="secondary" onClick={onClose}><X size={15}/>关闭</Button>
      </div>
      <div className="space-y-4">
        <div><label className="mb-1.5 block text-xs font-medium text-slate-500">标题</label><input value={state.title} onChange={(event) => patch('title', event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold outline-none focus:border-indigo-400"/></div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-500">正文</label><textarea rows={6} value={state.content} onChange={(event) => patch('content', event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 leading-7 outline-none focus:border-indigo-400"/></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="mb-1.5 block text-xs font-medium text-slate-500">分类</label><select value={state.category} onChange={(event) => patch('category', event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"><option>账号上下文</option><option>日常杂事</option></select></div>
          <div><label className="mb-1.5 block text-xs font-medium text-slate-500">提醒时间（Asia/Shanghai）</label><input type="datetime-local" value={state.remind_at ? state.remind_at.replace(' ', 'T') : ''} onChange={(event) => patch('remind_at', event.target.value ? event.target.value.replace('T', ' ') : null)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"/></div>
        </div>
        <div><label className="mb-1.5 block text-xs font-medium text-slate-500">标签</label><TagEditor tags={state.tags} setTags={(tags) => patch('tags', tags)}/></div>
        <div className="flex flex-wrap items-center gap-3">
          {state.image_data && <img src={state.image_data} alt="当前图片" className="max-h-40 rounded-xl border border-slate-200 object-contain"/>}
          {detailLoading && <span className="text-xs text-slate-400">正在加载图片…</span>}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><Image size={16}/>{state.image_data ? '更换图片' : '选择图片'}<input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(event) => loadImage(event.target.files?.[0])}/></label>
          {state.image_data && <button onClick={removeImage} className="rounded-xl border border-rose-200 px-3 py-2 text-sm text-rose-500 hover:bg-rose-50">移除图片</button>}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={state.no_ai} onChange={(event) => patch('no_ai', event.target.checked)} className="h-4 w-4 rounded border-slate-300"/>不参与 AI 搜索和后续 AI 问答</label>
      </div>
      {message && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{message}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={loading}><X size={15}/>取消</Button>
        <Button onClick={save} disabled={loading}>{loading ? <RefreshCw className="animate-spin" size={15}/> : <Check size={15}/>}保存修改</Button>
      </div>
    </div>
  </div>;
}

export default EditDialog;
