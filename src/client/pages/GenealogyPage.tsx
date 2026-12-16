import React, { useEffect, useState } from 'react';
import { CheckCircle2, GitBranch } from 'lucide-react';
import { apiFetch } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { CardHead, Land, PageHead } from '@/components/ui/kestrel-primitives';

interface LotNode {
  lot: {
    lot_id: string;
    part_number: string;
    machine_id: string;
    original_quantity: number;
    available_quantity: number;
    inventory_bucket: string;
    status: string;
    rework_cycle_count: number;
    created_at: string;
  };
  releases: Array<{ release_id: string; approved_by_name: string; approved_at: string; released_quantity: number }>;
  children: LotNode[];
}

interface GenealogyData {
  root_lot_id: string;
  tree: LotNode;
  inventory: {
    original_quantity: number;
    total_accounted: number;
    conserved: boolean;
    buckets: Record<string, number>;
  };
  movements: Array<{
    movement_id: string;
    from_lot_id: string | null;
    to_lot_id: string;
    quantity: number;
    movement_type: string;
    from_bucket: string | null;
    to_bucket: string;
    actor_name: string | null;
    created_at: string;
  }>;
  rework_history: Array<{
    cycle_id: string;
    lot_id: string;
    cycle_number: number;
    quantity: number;
    status: string;
    outcome: string | null;
    created_at: string;
  }>;
  containments: Array<{
    containment_id: string;
    trigger_lot_id: string;
    trigger_type: string;
    status: string;
    affected_quantity: number;
    triggered_at: string;
  }>;
  releases: Array<{
    release_id: string;
    lot_id: string;
    release_type: string;
    released_quantity: number;
    approved_by_name: string;
    approved_at: string;
  }>;
  dispatches: Array<{
    dispatch_id: string;
    lot_id: string;
    decision: string;
    reason: string;
    checked_at: string;
  }>;
}

const TreeNodeView: React.FC<{ node: LotNode; depth?: number }> = ({ node, depth = 0 }) => {
  const { lot, releases, children } = node;
  return (
    <div className={depth > 0 ? 'ml-6 pl-4 border-l-2 border-[var(--ks-hair2)] mt-3' : ''}>
      <div className="ks-well p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-semibold text-sm text-[var(--ks-ink)]">{lot.lot_id}</span>
            <StatusBadge value={lot.status} />
            <span className="ks-badge ks-badge--quiet font-mono">{lot.inventory_bucket}</span>
            <span className="text-xs font-mono text-[var(--ks-muted)]">
              Rework {lot.rework_cycle_count}/2
            </span>
          </div>
          <div className="text-xs text-[var(--ks-muted)] mt-1">
            Original: <strong className="font-mono text-[var(--ks-ink)]">{lot.original_quantity}</strong> ·
            Holding: <strong className="font-mono text-[var(--ks-ink)]">{lot.available_quantity}</strong> ·
            Created: <span className="font-mono">{lot.created_at}</span>
          </div>
        </div>
        {releases.length > 0 && (
          <span className="ks-badge ks-badge--good font-mono">
            {releases[0].release_id} · {releases[0].approved_by_name}
          </span>
        )}
      </div>
      {children.map((child) => (
        <TreeNodeView key={child.lot.lot_id} node={child} depth={depth + 1} />
      ))}
    </div>
  );
};

export const GenealogyPage: React.FC<{ initialLotId?: string }> = ({ initialLotId }) => {
  const [lots, setLots] = useState<Array<{ lot_id: string; root_lot_id: string }>>([]);
  const [selectedLotId, setSelectedLotId] = useState(initialLotId ?? 'LOT-901');
  const [data, setData] = useState<GenealogyData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ lots: Array<{ lot_id: string; root_lot_id: string }> }>('/lots')
      .then((res) => setLots(res.lots))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialLotId) setSelectedLotId(initialLotId);
  }, [initialLotId]);

  useEffect(() => {
    if (!selectedLotId) return;
    setError(null);
    apiFetch<GenealogyData>(`/lots/${encodeURIComponent(selectedLotId)}/genealogy`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load genealogy'));
  }, [selectedLotId]);

  return (
    <div className="space-y-4">
      <PageHead
        title="Lot genealogy & conservation"
        sub="Full parent-child tree, root conservation proof, immutable inventory ledger, rework cycles, and release history."
        tools={
          <select
            value={selectedLotId}
            onChange={(e) => setSelectedLotId(e.target.value)}
            className="ks-input w-auto font-mono"
          >
            {lots.map((l) => (
              <option key={l.lot_id} value={l.lot_id}>
                {l.lot_id} (root: {l.root_lot_id})
              </option>
            ))}
          </select>
        }
      />

      {error && (
        <div className="rounded-[14px] bg-[var(--ks-bad-bg)] p-4 text-sm text-[var(--ks-bad)]">
          {error}
        </div>
      )}

      {data && (
        <>
          <Land i={1} className="ks-card">
            <CardHead
              title={
                <>
                  <CheckCircle2
                    size={18}
                    className={data.inventory.conserved ? 'text-[var(--ks-good)]' : 'text-[var(--ks-bad)]'}
                  />
                  Quantity conservation — {data.root_lot_id}
                </>
              }
              tools={
                <span className="ks-badge ks-badge--good font-mono">
                  {data.inventory.total_accounted} / {data.inventory.original_quantity}{' '}
                  {data.inventory.conserved ? 'CONSERVED' : 'MISMATCH'}
                </span>
              }
            />
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] bg-[var(--ks-hair)] sm:grid-cols-6">
              {Object.entries(data.inventory.buckets).map(([bucket, qty]) => (
                <div key={bucket} className="bg-[var(--ks-card)] p-3 text-center">
                  <div className="text-[10.5px] font-semibold uppercase text-[var(--ks-muted)]">
                    {bucket}
                  </div>
                  <div className="ks-num font-mono text-xl font-semibold text-[var(--ks-ink)] mt-0.5">
                    {qty}
                  </div>
                </div>
              ))}
            </div>
          </Land>

          <Land i={2} className="ks-card">
            <CardHead
              title={
                <>
                  <GitBranch size={17} className="text-[var(--ks-brand)]" />
                  Parent-child lot tree
                </>
              }
            />
            <TreeNodeView node={data.tree} />
          </Land>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Land i={3} className="ks-card overflow-hidden p-0">
              <div className="px-5 py-3.5 border-b border-[var(--ks-hair)] text-sm font-semibold text-[var(--ks-ink)]">
                Inventory Movement Ledger ({data.movements.length})
              </div>
              <div className="overflow-x-auto">
                <table className="ks-num w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ks-hair2)] text-[var(--ks-muted)]">
                      <th className="px-4 py-2.5 font-semibold">From &rarr; To</th>
                      <th className="px-4 py-2.5 font-semibold">Qty</th>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ks-hair)]">
                    {data.movements.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-[var(--ks-muted)]">
                          No inventory movements recorded yet.
                        </td>
                      </tr>
                    ) : (
                      data.movements.map((m) => (
                        <tr key={m.movement_id}>
                          <td className="px-4 py-2.5 font-mono text-[var(--ks-ink)]">
                            {m.from_lot_id ?? 'ORIGIN'} &rarr; {m.to_lot_id}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-bold text-[var(--ks-ink)]">{m.quantity}</td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--ks-muted)]">
                            {m.movement_type}
                          </td>
                          <td className="px-4 py-2.5 text-[var(--ks-muted)]">{m.actor_name ?? 'SYSTEM'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Land>

            <Land i={4} className="ks-card space-y-4">
              <CardHead title="Rework, releases & dispatch log" />
              <div className="space-y-3 text-xs">
                <div className="ks-well p-3">
                  <div className="font-semibold text-[var(--ks-ink)] mb-1.5">
                    Rework Cycles ({data.rework_history.length})
                  </div>
                  {data.rework_history.length === 0 ? (
                    <div className="text-[var(--ks-faint)]">None</div>
                  ) : (
                    data.rework_history.map((r) => (
                      <div key={r.cycle_id} className="py-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-[var(--ks-ink)]">
                          {r.lot_id} · Cycle {r.cycle_number}/2 ({r.quantity} pcs)
                        </span>
                        <StatusBadge value={r.status} />
                      </div>
                    ))
                  )}
                </div>

                <div className="ks-well p-3">
                  <div className="font-semibold text-[var(--ks-ink)] mb-1.5">
                    Quality Head Releases ({data.releases.length})
                  </div>
                  {data.releases.length === 0 ? (
                    <div className="text-[var(--ks-faint)]">None</div>
                  ) : (
                    data.releases.map((r) => (
                      <div key={r.release_id} className="py-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-[var(--ks-ink)]">
                          {r.lot_id} ({r.released_quantity} pcs)
                        </span>
                        <span className="font-semibold text-[var(--ks-good)]">{r.approved_by_name}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="ks-well p-3">
                  <div className="font-semibold text-[var(--ks-ink)] mb-1.5">
                    Recent Dispatch Checks ({data.dispatches.length})
                  </div>
                  {data.dispatches.length === 0 ? (
                    <div className="text-[var(--ks-faint)]">None</div>
                  ) : (
                    data.dispatches.slice(0, 5).map((d) => (
                      <div key={d.dispatch_id} className="py-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-[var(--ks-ink)]">{d.lot_id}</span>
                        <StatusBadge value={d.decision} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </Land>
          </div>
        </>
      )}
    </div>
  );
};
