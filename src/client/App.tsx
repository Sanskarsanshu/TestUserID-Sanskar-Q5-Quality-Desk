import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  FileClock,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Package,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, User } from './api';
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

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [focusedLotId, setFocusedLotId] = useState<string | undefined>(undefined);

  useEffect(() => {
    apiFetch<{ user: User }>('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleNavigate = (tab: string, lotId?: string) => {
    setActiveTab(tab as TabKey);
    if (lotId) setFocusedLotId(lotId);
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

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-slate-300 text-sm">
        Connecting to Unit-2 Quality Desk...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'lots', label: 'Lots & Rework', icon: Package },
    { key: 'inspection', label: 'Inspection Desk', icon: ClipboardCheck },
    { key: 'genealogy', label: 'Lot Genealogy', icon: GitBranch },
    { key: 'containment', label: 'Containment Desk', icon: ShieldAlert },
    { key: 'dispatch', label: 'Dispatch Verify', icon: ScanBarcode },
    { key: 'audit', label: 'Audit History', icon: FileClock },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-100">
      {/* Industrial Dark Navy Sidebar */}
      <aside className="w-full md:w-64 bg-slate-950 text-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6 text-blue-400 shrink-0" />
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Plant Unit-2 QA
            </div>
            <div className="text-sm font-semibold text-white leading-tight">
              Quality &amp; Containment
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => handleNavigate(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-sm font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-white">{user.display_name}</div>
              <div className="text-[11px] font-mono uppercase text-blue-300">{user.role}</div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-7 overflow-y-auto">
        {activeTab === 'dashboard' && <DashboardPage onNavigate={handleNavigate} />}
        {activeTab === 'lots' && <LotsPage user={user} onNavigate={handleNavigate} />}
        {activeTab === 'inspection' && (
          <InspectionDeskPage user={user} initialLotId={focusedLotId} />
        )}
        {activeTab === 'genealogy' && <GenealogyPage initialLotId={focusedLotId} />}
        {activeTab === 'containment' && <ContainmentPage user={user} />}
        {activeTab === 'dispatch' && <DispatchPage />}
        {activeTab === 'audit' && <AuditPage />}
      </main>
    </div>
  );
}
