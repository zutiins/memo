import { useState } from 'react';
import { Lock, NotebookPen, RefreshCw } from 'lucide-react';
import { api, Button } from '../ui.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';

export function Login({ onLogin }) {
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

  return <main className="relative min-h-screen auth-bg px-5 py-16">
    <div className="absolute right-4 top-4 sm:right-6 sm:top-6"><ThemeToggle/></div>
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
