import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { Land, PageHead } from '@/components/ui/kestrel-primitives';

interface AuditRow {
  audit_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  created_at: string;
}

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: AuditRow[] }>('/audit?limit=100');
      setLogs(res.logs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-4">
      <PageHead
        title="Immutable audit history"
        sub="Append-only operational trail of logins, inspections, voids, lot splits, rework cycles, quarantine triggers, and releases."
        tools={
          <button type="button" onClick={load} className="ks-btn ks-btn--ghost ks-btn--sm">
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      <Land i={1} className="ks-card overflow-x-auto p-0">
        <table className="ks-num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--ks-hair2)] text-[var(--ks-muted)]">
              <th className="px-4 py-3 font-semibold">Timestamp</th>
              <th className="px-4 py-3 font-semibold">Actor</th>
              <th className="px-4 py-3 font-semibold">Action</th>
              <th className="px-4 py-3 font-semibold">Entity</th>
              <th className="px-4 py-3 font-semibold">Reason / Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ks-hair)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[var(--ks-muted)]">
                  Loading audit logs...
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.audit_id} className="hover:bg-[var(--ks-well)]/60">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--ks-faint)] whitespace-nowrap">
                    {l.created_at}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="font-semibold text-[var(--ks-ink)]">{l.actor_name}</span>{' '}
                    <span className="font-mono text-[10.5px] text-[var(--ks-muted)]">({l.actor_role})</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[var(--ks-brand)]">
                    {l.action}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[var(--ks-ink)]">
                    {l.entity_type}:{l.entity_id}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--ks-muted)]">{l.reason ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Land>
    </div>
  );
};
