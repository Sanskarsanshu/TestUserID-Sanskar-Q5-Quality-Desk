import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock } from 'lucide-react';
import { apiFetch, User } from '../api';

interface LoginPageProps {
  onLogin: (user: User) => void;
}

const ROLE_LABELS: Record<User['role'], string> = {
  inspector: 'Quality Inspector',
  production_lead: 'Production Lead',
  quality_head: 'Quality Head',
};

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [demoUsers, setDemoUsers] = useState<User[]>([]);
  const [selectedUsername, setSelectedUsername] = useState<string>('deepa');
  const [pin, setPin] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ users: User[] }>('/auth/demo-users')
      .then((res) => {
        setDemoUsers(res.users);
        if (res.users.length > 0) setSelectedUsername(res.users[0].username);
      })
      .catch(() => {
        setDemoUsers([
          { id: 'USR-DEEPA', username: 'deepa', display_name: 'Deepa', role: 'inspector' },
          { id: 'USR-SANJAY', username: 'sanjay', display_name: 'Sanjay', role: 'production_lead' },
          { id: 'USR-VIKRAM', username: 'vikram', display_name: 'Vikram', role: 'quality_head' },
        ]);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: selectedUsername, pin }),
      });
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-lg shadow-xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-950 text-white px-6 py-5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-600/20 border border-blue-500/40 rounded">
              <ShieldCheck className="w-6 h-6 text-blue-400" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                Plant Unit-2 Manufacturing QA
              </div>
              <h1 className="text-lg font-semibold text-white">
                Quality Inspection &amp; Containment Desk
              </h1>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-2">
              Operator Selection
            </label>
            <div className="grid grid-cols-1 gap-2">
              {demoUsers.map((u) => {
                const active = selectedUsername === u.username;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedUsername(u.username);
                      setError(null);
                    }}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded border text-left transition ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-sm">{u.display_name}</div>
                      <div className={`text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                        {ROLE_LABELS[u.role]}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                        active ? 'bg-slate-700 text-slate-100' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {u.role}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="pin-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              Operator PIN
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="pin-input"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                autoFocus
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 4-digit PIN"
                className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Prototype demo PINs: Deepa (<span className="font-mono">1111</span>), Sanjay (
              <span className="font-mono">2222</span>), Vikram (<span className="font-mono">3333</span>).
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || pin.length < 4}
            className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-medium rounded transition"
          >
            {loading ? 'Authenticating...' : 'Sign In to Quality Desk'}
          </button>
        </form>
      </div>
    </div>
  );
};
