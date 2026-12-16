import React, { useEffect, useState } from 'react';
import { CheckCircle2, GitBranch } from 'lucide-react';
import { apiFetch } from '../api';
import { StatusBadge } from '../components/StatusBadge';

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
    <div className={depth > 0 ? 'ml-6 pl-4 border-l-2 border-slate-300 mt-3' : ''}>
      <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-bold text-sm text-slate-900">{lot.lot_id}</span>
            <StatusBadge value={lot.status} />
            <span className="text-xs font-mono text-slate-600">Bucket: {lot.inventory_bucket}</span>
            <span className="text-xs font-mono text-slate-500">Rework: {lot.rework_cycle_count}/2</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Original: <strong className="font-mono">{lot.original_quantity}</strong> | Currently Holding:{' '}
            <strong className="font-mono text-slate-900">{lot.available_quantity}</strong> | Created:{' '}
            <span className="font-mono">{lot.created_at}</span>
          </div>
        </div>
        {releases.length > 0 && (
          <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-1 rounded font-mono">
            Released: {releases[0].release_id} by {releases[0].approved_by_name}
          </div>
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Lot Genealogy &amp; Quantity Conservation</h2>
          <p className="text-xs text-slate-500">
            Parent-child lineage tree, immutable movement ledger, rework cycles, releases, and conservation proof.
          </p>
        </div>
        <select
          value={selectedLotId}
          onChange={(e) => setSelectedLotId(e.target.value)}
          className="px-3 py-1.5 border border-slate-300 rounded text-sm font-mono bg-white"
        >
          {lots.map((l) => (
            <option key={l.lot_id} value={l.lot_id}>
              {l.lot_id} (root: {l.root_lot_id})
            </option>
          ))}
        </select>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>}

      {data && (
        <>
          {/* Quantity Conservation Proof */}
          <div className="bg-white rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`w-5 h-5 ${data.inventory.conserved ? 'text-emerald-600' : 'text-red-600'}`}
                />
                <h3 className="text-sm font-semibold text-slate-900">
                  Quantity Conservation — Root {data.root_lot_id}
                </h3>
              </div>
              <span className="font-mono text-xs px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                Accounted {data.inventory.total_accounted} / Original {data.inventory.original_quantity} (
                {data.inventory.conserved ? 'CONSERVED' : 'MISMATCH'})
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center text-xs">
              {Object.entries(data.inventory.buckets).map(([bucket, qty]) => (
                <div key={bucket} className="p-2 bg-slate-50 border border-slate-200 rounded">
                  <div className="text-[10px] font-semibold text-slate-500">{bucket}</div>
                  <div className="font-mono text-lg font-bold text-slate-900 mt-0.5">{qty}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Visual Parent-Child Tree */}
          <div className="bg-white rounded-lg border border-slate-200 p-4">
            <div className="flex items-center gap-2 mb-3">
              <GitBranch className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">Parent-Child Lot Tree</h3>
            </div>
            <TreeNodeView node={data.tree} />
          </div>

          {/* Movement Ledger & Rework */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-700">
                Inventory Movement Ledger ({data.movements.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">From &rarr; To</th>
                      <th className="px-3 py-2">Qty</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.movements.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                          No inventory movements recorded yet.
                        </td>
                      </tr>
                    ) : (
                      data.movements.map((m) => (
                        <tr key={m.movement_id}>
                          <td className="px-3 py-2 font-mono">
                            {m.from_lot_id ?? 'ORIGIN'} &rarr; {m.to_lot_id}
                          </td>
                          <td className="px-3 py-2 font-mono font-bold">{m.quantity}</td>
                          <td className="px-3 py-2 font-mono text-[11px]">{m.movement_type}</td>
                          <td className="px-3 py-2">{m.actor_name ?? 'SYSTEM'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-700">
                Rework, Release &amp; Dispatch History
              </div>
              <div className="p-3 space-y-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-700 mb-1">
                    Rework Cycles ({data.rework_history.length})
                  </div>
                  {data.rework_history.length === 0 ? (
                    <div className="text-slate-400">None</div>
                  ) : (
                    data.rework_history.map((r) => (
                      <div key={r.cycle_id} className="py-1 border-b border-slate-100 flex justify-between">
                        <span className="font-mono">
                          {r.lot_id} — Cycle {r.cycle_number}/2 ({r.quantity} pcs)
                        </span>
                        <StatusBadge value={r.status} />
                      </div>
                    ))
                  )}
                </div>
                <div>
                  <div className="font-semibold text-slate-700 mb-1">
                    Release Approvals ({data.releases.length})
                  </div>
                  {data.releases.length === 0 ? (
                    <div className="text-slate-400">None</div>
                  ) : (
                    data.releases.map((r) => (
                      <div key={r.release_id} className="py-1 border-b border-slate-100 flex justify-between">
                        <span className="font-mono">
                          {r.lot_id} ({r.released_quantity} pcs) — {r.release_type}
                        </span>
                        <span className="text-emerald-700 font-medium">{r.approved_by_name}</span>
                      </div>
                    ))
                  )}
                </div>
                <div>
                  <div className="font-semibold text-slate-700 mb-1">
                    Recent Dispatch Checks ({data.dispatches.length})
                  </div>
                  {data.dispatches.length === 0 ? (
                    <div className="text-slate-400">None</div>
                  ) : (
                    data.dispatches.slice(0, 5).map((d) => (
                      <div key={d.dispatch_id} className="py-1 border-b border-slate-100 flex justify-between gap-2">
                        <span className="font-mono">{d.lot_id}</span>
                        <StatusBadge value={d.decision} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
