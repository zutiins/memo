import { useRef, useState } from 'react';
import { Check, Image, RefreshCw, Save, Sparkles, X } from 'lucide-react';
import { api, Button, TagEditor } from '../ui.jsx';

export function Composer({ onSaved }) {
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
