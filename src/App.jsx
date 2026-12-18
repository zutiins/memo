import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from './ui.jsx';
import { Login } from './components/Login.jsx';
import { Workspace } from './components/Workspace.jsx';

export default function App() {
  const [state, setState] = useState('loading');
  useEffect(() => { api('/api/auth/session').then(() => setState('ready')).catch(() => setState('login')); }, []);
  if (state === 'loading') return <div className="flex min-h-screen items-center justify-center text-indigo-600"><RefreshCw className="animate-spin"/></div>;
  if (state === 'login') return <Login onLogin={() => setState('ready')}/>;
  return <Workspace onLogout={() => setState('login')}/>;
}
