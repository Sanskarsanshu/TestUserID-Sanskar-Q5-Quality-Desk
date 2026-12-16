import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import {
  CardHead,
  CountUp,
  KS_EASE,
  Land,
  Meter,
  PageHead,
  Ring,
} from '@/components/ui/kestrel-primitives';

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

export const DashboardPage: React.FC<{
  user: User;
  onNavigate: (tab: string, lotId?: string) => void;
}> = ({ user, onNavigate }) => {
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
    return <div className="ks-card text-sm text-[var(--ks-muted)]">Loading plant telemetry...</div>;
  }
  if (error) {
    return (
      <div className="rounded-[14px] bg-[var(--ks-bad-bg)] p-4 text-sm text-[var(--ks-bad)]">
        {error}
      </div>
    );
  }
  if (!data) return null;

  const m = data.metrics;
  const totalParts =
    m.in_process_quantity +
    m.good_quantity +
    m.released_quantity +
    m.rework_quantity +
    m.scrap_quantity +
    m.quarantined_quantity;

  const splitBuckets = [
    { name: 'Released', value: m.released_quantity, color: 'var(--ks-good)' },
    { name: 'Verified Good', value: m.good_quantity, color: 'var(--ks-brand)' },
    { name: 'In Process', value: m.in_process_quantity, color: 'var(--ks-other)' },
    { name: 'Rework', value: m.rework_quantity, color: 'var(--ks-s2)' },
    { name: 'Quarantined', value: m.quarantined_quantity, color: 'var(--ks-bad)' },
    { name: 'Scrap', value: m.scrap_quantity, color: 'var(--ks-s3)' },
  ];

  const kpis = [
    { label: 'Active lots', value: m.active_lots, sub: `${m.total_lots} total` },
    { label: 'In production', value: m.in_production_lots, sub: `${m.awaiting_inspection_lots} awaiting` },
    { label: 'Released parts', value: m.released_quantity, sub: `${m.good_quantity} verified good` },
    { label: 'Rework parts', value: m.rework_quantity, sub: 'max 2 cycles' },
    { label: 'Scrap parts', value: m.scrap_quantity, sub: 'terminal' },
    { label: 'Quarantined', value: m.quarantined_quantity, sub: `${m.quarantined_lots} lots held` },
  ];

  const cleanParts = m.released_quantity + m.good_quantity + m.in_process_quantity;
  const healthPct = totalParts > 0 ? Math.round((cleanParts / totalParts) * 100) : 100;

  return (
    <div className="space-y-4">
      <PageHead
        title="Realtime overview"
        badge={
          <span className="ks-live">
            <i aria-hidden />
            Live
          </span>
        }
        sub={`Welcome back, ${user.display_name}. Live inventory conservation, containment holds, and hourly inspection telemetry across Plant Unit-2.`}
        tools={
          <>
            <button type="button" onClick={() => onNavigate('inspection')} className="ks-btn ks-btn--primary ks-btn--sm">
              New inspection <ArrowUpRight size={15} />
            </button>
            <button type="button" onClick={load} className="ks-btn ks-btn--ghost ks-btn--sm">
              <RefreshCw size={14} /> Refresh
            </button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main Column */}
        <div className="grid min-w-0 content-start gap-4">
          {/* Hairline-Split Kestrel KPI Strip */}
          <Land i={1} className="ks-card p-2.5">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[15px] bg-[var(--ks-hair)] sm:grid-cols-3 xl:grid-cols-6">
              {kpis.map((k, idx) => (
                <div
                  key={k.label}
                  className="flex min-w-0 flex-col gap-1 bg-[var(--ks-card)] px-4 py-3.5"
                >
                  <span className="truncate text-xs font-medium text-[var(--ks-muted)]">{k.label}</span>
                  <strong className="ks-num text-[1.4rem] font-semibold leading-tight tracking-[-0.02em] text-[var(--ks-ink)]">
                    <CountUp value={k.value} delay={0.1 + idx * 0.05} />
                  </strong>
                  <span className="truncate text-[11.5px] text-[var(--ks-faint)]">{k.sub}</span>
                </div>
              ))}
            </div>
          </Land>

          {/* Active Containment Events */}
          <Land i={2} className="ks-card">
            <CardHead
              title={
                <>
                  <ShieldAlert size={18} className="text-[var(--ks-bad)]" />
                  Active containment holds
                </>
              }
              tools={
                <button
                  type="button"
                  onClick={() => onNavigate('containment')}
                  className="ks-pill"
                >
                  Containment desk <ArrowUpRight size={13} />
                </button>
              }
            />
            {data.active_containments.length === 0 ? (
              <div className="ks-well p-4 text-sm text-[var(--ks-muted)]">
                No active quarantine or containment holds.
              </div>
            ) : (
              <div className="space-y-3">
                {data.active_containments.map((ce) => (
                  <div
                    key={ce.containment_id}
                    className="ks-well p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--ks-ink)]">
                          {ce.containment_id}
                        </span>
                        <StatusBadge value={ce.status} />
                        <span className="ks-badge ks-badge--quiet font-mono">{ce.trigger_lot_id}</span>
                      </div>
                      <p className="text-xs text-[var(--ks-muted)]">{ce.trigger_reason}</p>
                    </div>
                    <div className="w-full sm:w-52 shrink-0 space-y-1.5">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-[var(--ks-muted)]">100% Sort</span>
                        <strong className="text-[var(--ks-ink)]">
                          {ce.total_sorted_quantity} / {ce.affected_quantity}
                        </strong>
                      </div>
                      <Meter
                        value={ce.total_sorted_quantity}
                        max={ce.affected_quantity}
                        color={ce.remaining_to_sort === 0 ? 'var(--ks-good)' : 'var(--ks-warn)'}
                        label={`${ce.containment_id} sort progress`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Land>

          {/* Recent Inspection Activity */}
          <Land i={3} className="ks-card">
            <CardHead
              title="Recent inspection activity"
              tools={
                <button
                  type="button"
                  onClick={() => onNavigate('inspection')}
                  className="ks-pill"
                >
                  Inspection desk <ArrowUpRight size={13} />
                </button>
              }
            />
            <div className="overflow-x-auto">
              <table className="ks-num w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ks-hair2)] text-[var(--ks-muted)]">
                    <th className="py-2.5 pr-3 font-semibold">Inspection</th>
                    <th className="py-2.5 pr-3 font-semibold">Lot</th>
                    <th className="py-2.5 pr-3 font-semibold">Type</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">Measured (mm)</th>
                    <th className="py-2.5 pr-3 font-semibold">Result</th>
                    <th className="py-2.5 pr-3 font-semibold">Inspector</th>
                    <th className="py-2.5 font-semibold">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ks-hair)]">
                  {data.recent_inspections.map((i) => (
                    <tr key={i.inspection_id} className="hover:bg-[var(--ks-well)]/70 transition-colors">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--ks-ink)]">
                        {i.inspection_id}
                      </td>
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => onNavigate('genealogy', i.lot_id)}
                          className="font-mono font-semibold text-[var(--ks-brand)] hover:underline"
                        >
                          {i.lot_id}
                        </button>
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--ks-muted)]">
                        {i.inspection_type} #{i.sample_number}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-[var(--ks-ink)]">
                        {i.raw_measurement_text}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge value={i.is_voided ? 'VOIDED' : i.classification} />
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--ks-muted)]">{i.inspector_name}</td>
                      <td className="py-2.5 font-mono text-[11px] text-[var(--ks-faint)] whitespace-nowrap">
                        {i.inspected_at}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Land>
        </div>

        {/* Right Kestrel Rail: Inventory Distribution + Quality Posture */}
        <aside className="grid min-w-0 content-start gap-4">
          <Land i={2} className="ks-card">
            <CardHead title="Inventory buckets" tools={<span className="ks-pill ks-num">{totalParts} pcs</span>} />
            <p className="-mt-2 mb-3.5 text-xs text-[var(--ks-muted)]">
              Conserved physical distribution across all Unit-2 lots (zero double-counting).
            </p>
            <motion.div
              className="flex h-3.5 origin-left gap-0.5 overflow-hidden rounded-[7px] bg-[var(--ks-well)]"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.8, delay: 0.2, ease: KS_EASE }}
            >
              {splitBuckets
                .filter((b) => b.value > 0)
                .map((b) => (
                  <span
                    key={b.name}
                    className="block h-full min-w-[3px]"
                    style={{
                      width: `${totalParts > 0 ? (b.value / totalParts) * 100 : 0}%`,
                      background: b.color,
                    }}
                  />
                ))}
            </motion.div>
            <ul className="mt-4 space-y-2.5 text-xs">
              {splitBuckets.map((b) => (
                <li key={b.name} className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: b.color }} />
                  <span className="text-[var(--ks-muted)]">{b.name}</span>
                  <strong className="ks-num text-[var(--ks-ink)]">{b.value}</strong>
                  <span className="ks-num w-9 text-right text-[var(--ks-faint)]">
                    {totalParts > 0 ? Math.round((b.value / totalParts) * 100) : 0}%
                  </span>
                </li>
              ))}
            </ul>
          </Land>

          <Land i={3} className="ks-card">
            <CardHead title="Quality posture" />
            <div className="ks-well flex items-center justify-between gap-4 p-4">
              <div>
                <div className="text-xs font-medium text-[var(--ks-muted)]">Unblocked inventory</div>
                <div className="ks-num text-2xl font-semibold text-[var(--ks-ink)] mt-0.5">
                  {cleanParts} <span className="text-sm font-normal text-[var(--ks-muted)]">/ {totalParts}</span>
                </div>
                <div className="text-xs text-[var(--ks-faint)] mt-1">
                  {m.pending_review_inspections} suspicious reading(s) awaiting review
                </div>
              </div>
              <Ring
                value={cleanParts}
                max={Math.max(1, totalParts)}
                color={healthPct >= 75 ? 'var(--ks-good)' : 'var(--ks-warn)'}
                label={`${healthPct}%`}
                sub="clean"
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNavigate('lots')}
                className="ks-btn ks-btn--soft ks-btn--sm w-full"
              >
                Manage lots
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dispatch')}
                className="ks-btn ks-btn--ghost ks-btn--sm w-full"
              >
                Dispatch gate
              </button>
            </div>
          </Land>
        </aside>
      </div>
    </div>
  );
};
