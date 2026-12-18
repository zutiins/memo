import { useEffect, useRef, useState } from 'react';
import {
  Archive, Bell, BrainCircuit, Check, Download, FileArchive, FileJson, Lock,
  Plus, Save, Sparkles, Tag, Upload, X,
} from 'lucide-react';
import { api, Button, TagEditor } from '../ui.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';
import { ThemeColorSync } from './ThemeColorSync.jsx';

export function SettingsDrawer({ open, onClose, onImported }) {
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
  return <>
    <ThemeColorSync/>
    {open && <button aria-label="关闭设置" className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[2px]" onClick={onClose}/>}<aside className={`fixed right-0 top-0 z-50 h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl transition-transform duration-300 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
    <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">设置</h2><p className="mt-1 text-sm text-slate-500">AI 接口、提示词与数据备份</p></div><button aria-label="关闭设置" onClick={onClose} className="rounded-xl p-2 hover:bg-slate-100"><X/></button></div>
    <section className="mt-6 flex items-center justify-between rounded-2xl border border-slate-200 p-4"><div><h3 className="font-semibold">外观</h3><p className="mt-1 text-xs text-slate-400">默认跟随系统，手动选择后本机记住</p></div><ThemeToggle/></section>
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
