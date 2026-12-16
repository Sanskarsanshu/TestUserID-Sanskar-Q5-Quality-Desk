import React, { useEffect, useId, useState, type CSSProperties } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  Bell,
  Check,
  ClipboardCheck,
  FileClock,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Moon,
  Package,
  PanelLeft,
  ScanBarcode,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { apiFetch, User } from './api';
import {
  initials,
  KestrelMark,
  KS_ACCENTS,
  KS_EASE,
  KS_SMOOTH,
} from '@/components/ui/kestrel-primitives';
import { AuditPage } from './pages/AuditPage';
import { ContainmentPage } from './pages/ContainmentPage';
import { DashboardPage } from './pages/DashboardPage';
import { DispatchPage } from './pages/DispatchPage';
import { GenealogyPage } from './pages/GenealogyPage';
import { InspectionDeskPage } from './pages/InspectionDeskPage';
import { LoginPage } from './pages/LoginPage';
import { LotsPage } from './pages/LotsPage';

type TabKey =
  | 'dashboard'
  | 'lots'
  | 'inspection'
  | 'genealogy'
  | 'containment'
  | 'dispatch'
  | 'audit';

interface ActiveAlert {
  containment_id: string;
  trigger_lot_id: string;
  trigger_reason: string;
  status: string;
}

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  short: string;
  icon: LucideIcon;
}> = [
  { key: 'dashboard', label: 'Realtime overview', short: 'Overview', icon: LayoutDashboard },
  { key: 'lots', label: 'Lots & rework', short: 'Lots', icon: Package },
  { key: 'inspection', label: 'Inspection desk', short: 'Inspect', icon: ClipboardCheck },
  { key: 'genealogy', label: 'Lot genealogy', short: 'Genealogy', icon: GitBranch },
  { key: 'containment', label: 'Containment desk', short: 'Contain', icon: ShieldAlert },
  { key: 'dispatch', label: 'Dispatch verify', short: 'Dispatch', icon: ScanBarcode },
  { key: 'audit', label: 'Audit history', short: 'Audit', icon: FileClock },
];

export default function App() {
  const uid = useId();
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [focusedLotId, setFocusedLotId] = useState<string | undefined>(undefined);

  // Kestrel appearance state
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [accent, setAccent] = useState<string>(KS_ACCENTS[0].hex);
  const [rail, setRail] = useState(false);
  const [compact, setCompact] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState<ActiveAlert[]>([]);

  useEffect(() => {
    apiFetch<{ user: User }>('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ containment_events: ActiveAlert[] }>('/containment')
      .then((res) => setAlerts(res.containment_events.filter((e) => e.status !== 'CLOSED')))
      .catch(() => {});
  }, [user, activeTab]);

  const handleNavigate = (tab: string, lotId?: string) => {
    setActiveTab(tab as TabKey);
    if (lotId) setFocusedLotId(lotId);
    setAlertsOpen(false);
    setPrefsOpen(false);
    window.location.hash = `#/${tab}${lotId ? `/${lotId}` : ''}`;
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setActiveTab('dashboard');
  };

  const rootCls = `ks-root ${theme === 'dark' ? 'dark ks-dark' : ''} ${compact ? 'ks-compact' : ''}`;
  const rootStyle = { '--ks-accent': accent } as CSSProperties;

  if (!authChecked) {
    return (
      <div className={`${rootCls} min-h-screen flex items-center justify-center`} style={rootStyle}>
        <div className="ks-card flex items-center gap-3 px-6 py-4 text-sm text-[var(--ks-muted)]">
          <KestrelMark size={28} />
          Connecting to Plant Unit-2 Quality Desk...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <div className={rootCls} style={rootStyle}>
          <LoginPage
            onLogin={setUser}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          />
        </div>
      </MotionConfig>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.key === activeTab) ?? NAV_ITEMS[0];

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`${rootCls} relative flex h-[100dvh] min-h-[560px] w-full overflow-hidden`}
        style={rootStyle}
      >
        {/* Collapsible Kestrel Sidebar (lg+) */}
        <motion.aside
          className="relative z-20 hidden h-full flex-none flex-col gap-2 overflow-hidden border-r border-[var(--ks-hair)] bg-[var(--ks-panel)] px-3 pb-3.5 pt-[18px] lg:flex"
          initial={false}
          animate={{ width: rail ? 76 : 252 }}
          transition={{ duration: 0.32, ease: KS_EASE }}
          aria-label="Sidebar"
        >
          <div className={`mb-2 flex h-11 items-center gap-2.5 ${rail ? 'justify-center' : 'px-2'}`}>
            <KestrelMark size={36} />
            {!rail && (
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[var(--ks-ink)]">
                  Unit-2 Quality
                </div>
                <div className="truncate text-[11px] font-medium text-[var(--ks-faint)]">
                  Containment Desk
                </div>
              </div>
            )}
          </div>

          <nav aria-label="Main" className="flex-1">
            <ul className="flex flex-col gap-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const on = activeTab === item.key;
                const alertCount = item.key === 'containment' ? alerts.length : 0;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={on ? 'page' : undefined}
                      title={rail ? item.label : undefined}
                      onClick={() => handleNavigate(item.key)}
                      className={`group relative flex h-10 w-full items-center gap-3 rounded-[14px] text-left text-sm font-medium transition-colors ${
                        rail ? 'justify-center px-0' : 'px-3'
                      } ${
                        on
                          ? 'font-semibold text-[var(--ks-brand-ink)]'
                          : 'text-[var(--ks-muted)] hover:bg-[var(--ks-well2)] hover:text-[var(--ks-ink)]'
                      }`}
                    >
                      {on && (
                        <motion.span
                          layoutId={`${uid}-pill`}
                          className="absolute inset-0 rounded-[14px] bg-[var(--ks-soft2)]"
                          transition={KS_SMOOTH}
                        />
                      )}
                      <Icon
                        size={18}
                        strokeWidth={1.8}
                        className={`relative flex-none transition-transform duration-300 group-hover:-translate-y-px ${
                          on ? 'text-[var(--ks-brand)]' : ''
                        }`}
                      />
                      {!rail && <span className="relative truncate flex-1">{item.label}</span>}
                      {!rail && alertCount > 0 && (
                        <span className="relative ks-badge ks-badge--bad h-5 px-1.5 text-[11px]">
                          {alertCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Footer: Theme pill + Sign out */}
          <div
            className={`flex items-center gap-2 border-t border-[var(--ks-hair)] pt-3 ${
              rail ? 'flex-col justify-center' : 'justify-between px-1'
            }`}
          >
            <div
              role="group"
              aria-label="Theme"
              className={`inline-flex rounded-full bg-[var(--ks-well)] p-[3px] ${rail ? 'flex-col' : ''}`}
            >
              {(['light', 'dark'] as const).map((t) => {
                const Icon = t === 'light' ? Sun : Moon;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={theme === t}
                    aria-label={`${t} theme`}
                    onClick={() => setTheme(t)}
                    className={`grid h-7 w-8 place-items-center rounded-full transition-colors ${
                      theme === t
                        ? 'bg-[var(--ks-soft2)] text-[var(--ks-brand-ink)]'
                        : 'text-[var(--ks-faint)] hover:text-[var(--ks-ink)]'
                    }`}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="ks-icon h-8 w-8"
              aria-label="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </motion.aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Kestrel Top Header Bar */}
          <header className="z-20 flex h-16 flex-none items-center gap-3 px-4 sm:px-5 lg:px-6 border-b border-[var(--ks-hair)]/60">
            <span className="lg:hidden">
              <KestrelMark size={32} />
            </span>
            <button
              type="button"
              className="ks-icon hidden lg:grid"
              aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setRail((r) => !r)}
            >
              <PanelLeft size={18} />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden truncate text-[var(--ks-muted)] sm:inline">Plant Unit-2</span>
              <span className="hidden text-[var(--ks-faint)] sm:inline">/</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={activeTab}
                  className="truncate font-semibold text-[var(--ks-ink)]"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  transition={{ duration: 0.18 }}
                >
                  {currentNav.label}
                </motion.span>
              </AnimatePresence>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {/* Mobile theme toggle */}
              <button
                type="button"
                className="ks-icon lg:hidden"
                aria-label="Toggle theme"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              >
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>

              {/* Containment Alert Bell */}
              <div className="relative">
                <button
                  type="button"
                  className="ks-icon relative"
                  aria-label="Containment alerts"
                  onClick={() => {
                    setAlertsOpen((o) => !o);
                    setPrefsOpen(false);
                  }}
                >
                  <Bell size={18} />
                  {alerts.length > 0 && (
                    <span
                      className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--ks-bad)]"
                      style={{ boxShadow: '0 0 0 2px var(--ks-page)' }}
                    />
                  )}
                </button>
                <AnimatePresence>
                  {alertsOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.96, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ duration: 0.2, ease: KS_EASE }}
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[320px] max-w-[calc(100vw-24px)] rounded-[16px] border border-[var(--ks-hair)] bg-[var(--ks-card)] p-2 shadow-[var(--ks-shadow-lg)]"
                    >
                      <div className="flex items-center justify-between px-2.5 py-2">
                        <strong className="text-sm text-[var(--ks-ink)]">Active Containment Alerts</strong>
                        <span className="ks-badge ks-badge--bad">{alerts.length}</span>
                      </div>
                      {alerts.length === 0 ? (
                        <div className="px-2.5 py-4 text-xs text-[var(--ks-muted)]">
                          No active quarantine alerts.
                        </div>
                      ) : (
                        <ul className="space-y-1">
                          {alerts.map((a) => (
                            <li key={a.containment_id}>
                              <button
                                type="button"
                                onClick={() => handleNavigate('containment')}
                                className="w-full rounded-[10px] p-2.5 text-left transition-colors hover:bg-[var(--ks-well)]"
                              >
                                <div className="flex items-center justify-between text-xs font-semibold text-[var(--ks-ink)]">
                                  <span className="font-mono">{a.containment_id}</span>
                                  <span className="font-mono text-[var(--ks-bad)]">{a.trigger_lot_id}</span>
                                </div>
                                <div className="mt-0.5 line-clamp-2 text-xs text-[var(--ks-muted)]">
                                  {a.trigger_reason}
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Appearance Popover (Accent & Density) */}
              <div className="relative">
                <button
                  type="button"
                  className="ks-icon"
                  aria-label="Appearance settings"
                  onClick={() => {
                    setPrefsOpen((o) => !o);
                    setAlertsOpen(false);
                  }}
                >
                  <SlidersHorizontal size={17} />
                </button>
                <AnimatePresence>
                  {prefsOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.96, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ duration: 0.2, ease: KS_EASE }}
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[250px] rounded-[16px] border border-[var(--ks-hair)] bg-[var(--ks-card)] p-4 shadow-[var(--ks-shadow-lg)] space-y-4"
                    >
                      <div>
                        <div className="text-xs font-semibold text-[var(--ks-muted)] mb-2">Accent Color</div>
                        <div className="flex gap-2.5">
                          {KS_ACCENTS.map((a) => {
                            const active = accent.toLowerCase() === a.hex;
                            return (
                              <button
                                key={a.key}
                                type="button"
                                title={a.name}
                                onClick={() => setAccent(a.hex)}
                                className="grid h-7 w-7 place-items-center rounded-full text-white transition-transform hover:scale-105"
                                style={{
                                  background: a.hex,
                                  boxShadow: active
                                    ? `0 0 0 2px var(--ks-card), 0 0 0 4px ${a.hex}`
                                    : undefined,
                                }}
                              >
                                {active && <Check size={13} strokeWidth={2.8} />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-[var(--ks-hair)]">
                        <span className="text-xs font-medium text-[var(--ks-ink)]">Compact Density</span>
                        <button
                          type="button"
                          onClick={() => setCompact((c) => !c)}
                          className={`ks-pill h-7 px-2.5 text-xs ${
                            compact ? 'bg-[var(--ks-soft2)] text-[var(--ks-brand-ink)] border-transparent' : ''
                          }`}
                        >
                          {compact ? 'Compact' : 'Comfortable'}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Active User Pill */}
              <div className="ml-1 flex items-center gap-2 rounded-full border border-[var(--ks-hair)] bg-[var(--ks-card)] py-1 pl-1 pr-3">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--ks-soft2)] text-xs font-semibold text-[var(--ks-brand-ink)]">
                  {initials(user.display_name)}
                </span>
                <div className="hidden sm:block leading-tight">
                  <div className="text-xs font-semibold text-[var(--ks-ink)]">{user.display_name}</div>
                  <div className="text-[10px] font-mono uppercase text-[var(--ks-muted)]">
                    {user.role.replace('_', ' ')}
                  </div>
                </div>
              </div>
            </div>
          </header>

          {/* Main Scroll Container */}
          <div className="ks-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <main className="mx-auto w-full max-w-[96rem] px-4 pb-10 pt-4 sm:px-5 lg:px-6">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6, transition: { duration: 0.14 } }}
                  transition={{ duration: 0.25, ease: KS_EASE }}
                >
                  {activeTab === 'dashboard' && (
                    <DashboardPage user={user} onNavigate={handleNavigate} />
                  )}
                  {activeTab === 'lots' && <LotsPage user={user} onNavigate={handleNavigate} />}
                  {activeTab === 'inspection' && (
                    <InspectionDeskPage user={user} initialLotId={focusedLotId} />
                  )}
                  {activeTab === 'genealogy' && <GenealogyPage initialLotId={focusedLotId} />}
                  {activeTab === 'containment' && <ContainmentPage user={user} />}
                  {activeTab === 'dispatch' && <DispatchPage />}
                  {activeTab === 'audit' && <AuditPage />}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>

          {/* Mobile Bottom Navigation Bar */}
          <nav
            aria-label="Mobile navigation"
            className="z-20 flex-none border-t border-[var(--ks-hair)] bg-[var(--ks-panel)] px-2 py-1.5 lg:hidden overflow-x-auto"
          >
            <ul className="mx-auto flex min-w-max justify-around gap-1">
              {NAV_ITEMS.map((n) => {
                const on = activeTab === n.key;
                const Icon = n.icon;
                return (
                  <li key={n.key}>
                    <button
                      type="button"
                      onClick={() => handleNavigate(n.key)}
                      className={`relative flex h-11 min-w-[60px] flex-col items-center justify-center gap-0.5 rounded-[12px] px-2 text-[10.5px] font-semibold ${
                        on
                          ? 'bg-[var(--ks-soft2)] text-[var(--ks-brand-ink)]'
                          : 'text-[var(--ks-muted)]'
                      }`}
                    >
                      <Icon size={16} strokeWidth={1.8} />
                      <span>{n.short}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
    </MotionConfig>
  );
}
