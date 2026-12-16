import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';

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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Immutable Audit Log</h2>
          <p className="text-xs text-slate-500">
            Complete operational trail of logins, inspections, voids, lot splits, rework, containment, and releases.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-3 py-2.5">Timestamp</th>
              <th className="px-3 py-2.5">Actor</th>
              <th className="px-3 py-2.5">Action</th>
              <th className="px-3 py-2.5">Entity</th>
              <th className="px-3 py-2.5">Reason / Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  Loading audit logs...
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.audit_id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{l.created_at}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className="font-medium text-slate-800">{l.actor_name}</span>{' '}
                    <span className="text-[10px] font-mono text-slate-500">({l.actor_role})</span>
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-900">{l.action}</td>
                  <td className="px-3 py-2 font-mono text-slate-700">
                    {l.entity_type}:{l.entity_id}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{l.reason ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
