import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { apiFetch, User } from '../api';
import { initials, KestrelMark, KS_EASE } from '@/components/ui/kestrel-primitives';

interface LoginPageProps {
  onLogin: (user: User) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const ROLE_LABELS: Record<User['role'], string> = {
  inspector: 'Quality Inspector — Sampling, Splits & Sort',
  production_lead: 'Production Lead — Inventory & Lineage',
  quality_head: 'Quality Head — Containment & Release Approval',
};

const ROLE_HUES: Record<User['role'], string> = {
  inspector: '#1d62de',
  production_lead: '#d4932c',
  quality_head: '#1f8a4c',
};

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin, theme, onToggleTheme }) => {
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
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-[var(--ks-page)]">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label="Toggle theme"
        className="ks-icon fixed right-5 top-5 bg-[var(--ks-card)] border border-[var(--ks-hair)] shadow-sm"
      >
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: KS_EASE }}
        className="w-full max-w-[920px] grid gap-4 md:grid-cols-[1.05fr_1fr]"
      >
        {/* Left Kestrel Hero Panel */}
        <div className="ks-card ks-hero flex flex-col justify-between p-7 sm:p-8">
          <div>
            <div className="flex items-center gap-3">
              <KestrelMark size={40} />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                <ShieldCheck size={14} /> Plant Unit-2 QA
              </span>
            </div>
            <h1 className="mt-6 text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] sm:text-[32px]">
              Quality Inspection &amp; Scrap Containment Desk
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              Precision metrology classification, atomic lot genealogy, 2-cycle rework enforcement,
              automatic scrap quarantine, and fail-closed dispatch verification.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[14px] bg-white/10 p-3 backdrop-blur-sm">
              <div className="text-white/70">Precision Engine</div>
              <div className="mt-1 font-mono text-sm font-semibold">0.001 mm (µm)</div>
            </div>
            <div className="rounded-[14px] bg-white/10 p-3 backdrop-blur-sm">
              <div className="text-white/70">Dispatch Gate</div>
              <div className="mt-1 font-mono text-sm font-semibold">Fail-Closed &lt;50ms</div>
            </div>
          </div>
        </div>

        {/* Right Sign-In Card */}
        <form onSubmit={handleSubmit} className="ks-card flex flex-col justify-between p-6 sm:p-7 space-y-5">
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-[var(--ks-ink)]">
                Operator Sign In
              </h2>
              <p className="text-xs text-[var(--ks-muted)] mt-0.5">
                Select your operator profile and authenticate with your assigned PIN.
              </p>
            </div>

            <div className="space-y-2">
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
                    className={`w-full flex items-center gap-3 p-3 rounded-[14px] border text-left transition-all ${
                      active
                        ? 'bg-[var(--ks-soft)] border-[var(--ks-brand)]'
                        : 'bg-[var(--ks-well)] border-transparent hover:border-[var(--ks-hair2)]'
                    }`}
                  >
                    <span
                      className="grid h-9 w-9 flex-none place-items-center rounded-full text-xs font-semibold text-white"
                      style={{ background: ROLE_HUES[u.role] }}
                    >
                      {initials(u.display_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm text-[var(--ks-ink)]">{u.display_name}</div>
                      <div className="text-xs text-[var(--ks-muted)] truncate">{ROLE_LABELS[u.role]}</div>
                    </div>
                    {active && <Check size={16} strokeWidth={2.5} className="text-[var(--ks-brand)] flex-none" />}
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="pin-input"
                className="block text-xs font-semibold text-[var(--ks-muted)] mb-1.5"
              >
                Operator PIN
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--ks-faint)] absolute left-3.5 top-1/2 -translate-y-1/2" />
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
                  className="ks-input pl-10 font-mono tracking-[0.25em]"
                />
              </div>
              <p className="mt-2 text-xs text-[var(--ks-faint)]">
                Seeded demo PINs: Deepa (<span className="font-mono">1111</span>) · Sanjay (
                <span className="font-mono">2222</span>) · Vikram (<span className="font-mono">3333</span>)
              </p>
            </div>

            {error && (
              <div className="rounded-[12px] bg-[var(--ks-bad-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--ks-bad)]">
                {error}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || pin.length < 4}
            className="ks-btn ks-btn--primary w-full"
          >
            {loading ? 'Authenticating...' : 'Sign In to Quality Desk'}
          </button>
        </form>
      </motion.div>
    </div>
  );
};
