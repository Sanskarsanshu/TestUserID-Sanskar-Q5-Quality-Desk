import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Package, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../api';
import { StatusBadge } from '../components/StatusBadge';

interface DashboardData {
  metrics: {
    total_lots: number;
    active_lots: number;
    in_production_lots: number;
    awaiting_inspection_lots: number;
    quarantined_lots: number;
    pending_review_inspections: number;
    in_process_quantity: number;
    good_quantity: number;
    released_quantity: number;
    rework_quantity: number;
    scrap_quantity: number;
    quarantined_quantity: number;
  };
  recent_inspections: Array<{
    inspection_id: string;
    lot_id: string;
    sample_number: number;
    inspection_type: string;
    part_number: string;
    raw_measurement_text: string;
    classification: string;
    review_status: string;
    inspector_name: string;
    inspected_at: string;
    is_voided: boolean;
  }>;
  active_containments: Array<{
    containment_id: string;
    trigger_lot_id: string;
    trigger_type: string;
    trigger_reason: string;
    status: string;
    affected_quantity: number;
    total_sorted_quantity: number;
    remaining_to_sort: number;
    triggered_at: string;
  }>;
}

export const DashboardPage: React.FC<{ onNavigate: (tab: string, lotId?: string) => void }> = ({
  onNavigate,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/dashboard/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return <div className="p-6 text-sm text-slate-500">Loading plant telemetry...</div>;
  }
  if (error) {
    return <div className="p-4 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>;
  }
  if (!data) return null;

  const m = data.metrics;

  const cards = [
    { label: 'Active Lots', value: `${m.active_lots} / ${m.total_lots}`, sub: `${m.in_production_lots} in production`, icon: Package, tone: 'text-slate-800' },
    { label: 'Awaiting Inspection', value: m.awaiting_inspection_lots, sub: `${m.pending_review_inspections} pending review`, icon: ClipboardList, tone: 'text-blue-700' },
    { label: 'Verified Good / Released', value: `${m.good_quantity} / ${m.released_quantity}`, sub: 'parts (good / released)', icon: CheckCircle2, tone: 'text-emerald-700' },
    { label: 'Rework Inventory', value: m.rework_quantity, sub: 'parts in rework cycles', icon: RefreshCw, tone: 'text-amber-700' },
    { label: 'Scrap Inventory', value: m.scrap_quantity, sub: 'terminal scrap parts', icon: AlertTriangle, tone: 'text-red-700' },
    { label: 'Quarantined', value: `${m.quarantined_lots} lots`, sub: `${m.quarantined_quantity} parts blocked`, icon: ShieldAlert, tone: 'text-red-800' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Production Quality Overview</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time inventory conservation buckets, active containment holds, and inspection activity.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white rounded-lg border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {c.label}
                </span>
                <Icon className={`w-4 h-4 ${c.tone}`} />
              </div>
              <div className={`text-2xl font-bold mt-2 font-mono ${c.tone}`}>{c.value}</div>
              <div className="text-xs text-slate-500 mt-1">{c.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Active Containment Events */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600" />
            <h3 className="text-sm font-semibold text-slate-900">Active Containment Events</h3>
          </div>
          <button
            onClick={() => onNavigate('containment')}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Open Containment Desk &rarr;
          </button>
        </div>
        {data.active_containments.length === 0 ? (
          <div className="p-4 text-sm text-slate-500">No active quarantine or containment holds.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {data.active_containments.map((ce) => (
              <div key={ce.containment_id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-semibold text-slate-900">{ce.containment_id}</span>
                    <StatusBadge value={ce.status} />
                    <span className="text-xs font-mono text-slate-600">Lot: {ce.trigger_lot_id}</span>
                    <span className="text-xs text-slate-500">{ce.trigger_type}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{ce.trigger_reason}</p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono text-slate-700">
                    Sorted: <strong>{ce.total_sorted_quantity}</strong> / {ce.affected_quantity} parts
                  </div>
                  <div className="text-xs text-slate-500">Remaining: {ce.remaining_to_sort}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Inspection Activity */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 className="text-sm font-semibold text-slate-900">Recent Inspection Activity</h3>
          <button
            onClick={() => onNavigate('inspection')}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Open Inspection Desk &rarr;
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Lot</th>
                <th className="px-4 py-2.5">Sample</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Measured (mm)</th>
                <th className="px-4 py-2.5">Decision</th>
                <th className="px-4 py-2.5">Inspector</th>
                <th className="px-4 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recent_inspections.map((i) => (
                <tr key={i.inspection_id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono font-medium text-slate-800">{i.inspection_id}</td>
                  <td className="px-4 py-2.5">
                    <button
                      onClick={() => onNavigate('genealogy', i.lot_id)}
                      className="font-mono text-blue-700 hover:underline"
                    >
                      {i.lot_id}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 font-mono">#{i.sample_number}</td>
                  <td className="px-4 py-2.5">{i.inspection_type}</td>
                  <td className="px-4 py-2.5 font-mono font-semibold">{i.raw_measurement_text}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge value={i.is_voided ? 'VOIDED' : i.classification} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5">{i.inspector_name}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">{i.inspected_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
