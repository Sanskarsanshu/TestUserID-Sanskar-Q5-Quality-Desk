import React, { useEffect, useState } from 'react';
import { GitBranch, Plus, RefreshCw, Scissors, Search, CheckCircle, Wrench } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';

interface LotListItem {
  lot_id: string;
  root_lot_id: string;
  parent_lot_id: string | null;
  part_number: string;
  part_name: string;
  machine_id: string;
  original_quantity: number;
  available_quantity: number;
  inventory_bucket: string;
  status: string;
  rework_cycle_count: number;
  active_containment_id: string | null;
  last_inspection_at: string | null;
  active_release_id: string | null;
}

interface LotsPageProps {
  user: User;
  onNavigate: (tab: string, lotId?: string) => void;
}

export const LotsPage: React.FC<LotsPageProps> = ({ user, onNavigate }) => {
  const [lots, setLots] = useState<LotListItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Split modal state
  const [splitTarget, setSplitTarget] = useState<LotListItem | null>(null);
  const [goodQty, setGoodQty] = useState('0');
  const [reworkQty, setReworkQty] = useState('0');
  const [scrapQty, setScrapQty] = useState('0');
  const [splitNotes, setSplitNotes] = useState('');

  // Rework modal state
  const [reworkTarget, setReworkTarget] = useState<LotListItem | null>(null);
  const [reworkMeasurement, setReworkMeasurement] = useState('');
  const [reworkNotes, setReworkNotes] = useState('');

  // Create lot modal state
  const [showCreate, setShowCreate] = useState(false);
  const [newLotId, setNewLotId] = useState('');
  const [newPart, setNewPart] = useState('PN-20417');
  const [newMachine, setNewMachine] = useState('M05');
  const [newQty, setNewQty] = useState('100');

  const [submitting, setSubmitting] = useState(false);

  const loadLots = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<{ lots: LotListItem[] }>(`/lots?${qs.toString()}`);
      setLots(res.lots);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load lots' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLots();
  }, [statusFilter]);

  const handleSplitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitTarget || submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ children: Array<{ lot_id: string }> }>(
        `/lots/${encodeURIComponent(splitTarget.lot_id)}/split`,
        {
          method: 'POST',
          body: JSON.stringify({
            good_quantity: Number(goodQty) || 0,
            rework_quantity: Number(reworkQty) || 0,
            scrap_quantity: Number(scrapQty) || 0,
            notes: splitNotes || undefined,
          }),
        }
      );
      setMessage({
        type: 'ok',
        text: `Split ${splitTarget.lot_id} successfully -> created ${res.children.map((c) => c.lot_id).join(', ')}`,
      });
      setSplitTarget(null);
      setGoodQty('0');
      setReworkQty('0');
      setScrapQty('0');
      setSplitNotes('');
      await loadLots();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Split failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReworkComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reworkTarget || submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ outcome: string; explanation: string }>(
        `/lots/${encodeURIComponent(reworkTarget.lot_id)}/rework/complete`,
        {
          method: 'POST',
          body: JSON.stringify({
            measurement: reworkMeasurement,
            notes: reworkNotes || undefined,
          }),
        }
      );
      setMessage({ type: 'ok', text: `Rework reinspection (${res.outcome}): ${res.explanation}` });
      setReworkTarget(null);
      setReworkMeasurement('');
      setReworkNotes('');
      await loadLots();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Rework reinspection failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStandardRelease = async (lot: LotListItem) => {
    if (submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      await apiFetch(`/lots/${encodeURIComponent(lot.lot_id)}/release`, {
        method: 'POST',
        body: JSON.stringify({
          packed_verified: true,
          notes: `Standard Quality Head release approved by ${user.display_name}`,
        }),
      });
      setMessage({ type: 'ok', text: `Lot ${lot.lot_id} (${lot.available_quantity} parts) explicitly released and packed.` });
      await loadLots();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Release failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      await apiFetch('/lots', {
        method: 'POST',
        body: JSON.stringify({
          lot_id: newLotId.trim(),
          part_number: newPart,
          machine_id: newMachine.trim(),
          quantity: Number(newQty),
        }),
      });
      setMessage({ type: 'ok', text: `Created production lot ${newLotId.trim()}` });
      setShowCreate(false);
      setNewLotId('');
      await loadLots();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Create lot failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const canSplit = user.role === 'inspector' || user.role === 'quality_head';
  const canRelease = user.role === 'quality_head';
  const canCreateLot = user.role === 'production_lead' || user.role === 'quality_head';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Lot Management &amp; Rework Control</h2>
          <p className="text-xs text-slate-500">
            Track parent-child lots, available quantities, rework cycle limits (max 2), and release status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canCreateLot && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" /> New Production Lot
            </button>
          )}
          <button
            onClick={loadLots}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3 rounded border text-sm ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white p-3 rounded-lg border border-slate-200 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadLots()}
            placeholder="Search Lot ID, Part Number, or Machine..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-300 rounded bg-white"
        >
          <option value="">All Statuses</option>
          <option value="IN_PRODUCTION">IN_PRODUCTION</option>
          <option value="VERIFIED_GOOD">VERIFIED_GOOD</option>
          <option value="IN_REWORK">IN_REWORK</option>
          <option value="QUARANTINED">QUARANTINED</option>
          <option value="RELEASED">RELEASED</option>
          <option value="SCRAPPED">SCRAPPED</option>
          <option value="SPLIT_COMPLETE">SPLIT_COMPLETE</option>
        </select>
        <button
          onClick={loadLots}
          className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded hover:bg-slate-700"
        >
          Search
        </button>
      </div>

      {/* Lots Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
            <tr>
              <th className="px-3 py-2.5">Lot ID</th>
              <th className="px-3 py-2.5">Part / Machine</th>
              <th className="px-3 py-2.5">Qty (Avail / Orig)</th>
              <th className="px-3 py-2.5">Bucket / Status</th>
              <th className="px-3 py-2.5">Parent</th>
              <th className="px-3 py-2.5">Rework</th>
              <th className="px-3 py-2.5">Release</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                  Loading lots...
                </td>
              </tr>
            ) : lots.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                  No lots match current filter.
                </td>
              </tr>
            ) : (
              lots.map((l) => (
                <tr key={l.lot_id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{l.lot_id}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono font-medium text-slate-800">{l.part_number}</div>
                    <div className="text-[11px] text-slate-500">
                      Machine {l.machine_id}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <strong className="text-slate-900">{l.available_quantity}</strong> / {l.original_quantity}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col gap-1 items-start">
                      <StatusBadge value={l.status} />
                      <span className="text-[10px] font-mono text-slate-500">Bucket: {l.inventory_bucket}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-600">{l.parent_lot_id ?? 'ROOT'}</td>
                  <td className="px-3 py-2.5 font-mono">
                    <span
                      className={
                        l.rework_cycle_count >= 2
                          ? 'text-red-700 font-semibold'
                          : l.rework_cycle_count === 1
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      {l.rework_cycle_count} / 2
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    {l.active_release_id ? (
                      <span className="text-emerald-700 font-semibold">{l.active_release_id}</span>
                    ) : (
                      <span className="text-slate-400">Unreleased</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      <button
                        onClick={() => onNavigate('inspection', l.lot_id)}
                        className="px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-800 rounded border border-slate-300"
                      >
                        Inspect
                      </button>
                      <button
                        onClick={() => onNavigate('genealogy', l.lot_id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-800 rounded border border-slate-300"
                      >
                        <GitBranch className="w-3 h-3" /> Tree
                      </button>
                      {canSplit &&
                        l.available_quantity > 0 &&
                        !['QUARANTINED', 'SCRAPPED', 'RELEASED'].includes(l.status) && (
                          <button
                            onClick={() => {
                              setSplitTarget(l);
                              setGoodQty(String(l.available_quantity));
                              setReworkQty('0');
                              setScrapQty('0');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-800 rounded border border-blue-300"
                          >
                            <Scissors className="w-3 h-3" /> Split
                          </button>
                        )}
                      {canSplit && l.status === 'IN_REWORK' && l.available_quantity > 0 && (
                        <button
                          onClick={() => setReworkTarget(l)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-amber-50 hover:bg-amber-100 text-amber-900 rounded border border-amber-300"
                        >
                          <Wrench className="w-3 h-3" /> Reinspect
                        </button>
                      )}
                      {canRelease && l.status === 'VERIFIED_GOOD' && l.available_quantity > 0 && (
                        <button
                          onClick={() => handleStandardRelease(l)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white rounded"
                        >
                          <CheckCircle className="w-3 h-3" /> Release
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Split Modal */}
      {splitTarget && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSplitSubmit}
            className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="border-b border-slate-200 pb-2">
              <h3 className="text-base font-semibold text-slate-900">
                Split Lot {splitTarget.lot_id}
              </h3>
              <p className="text-xs text-slate-500">
                Available: <strong>{splitTarget.available_quantity}</strong> parts | Current rework cycle:{' '}
                <strong>{splitTarget.rework_cycle_count}/2</strong>
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Good Qty</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Rework Qty</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={reworkQty}
                  onChange={(e) => setReworkQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Scrap Qty</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={scrapQty}
                  onChange={(e) => setScrapQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={splitNotes}
                onChange={(e) => setSplitNotes(e.target.value)}
                placeholder="Optional operational split reason"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <div className="text-xs text-slate-500">
              Note: Splitting creates traceable child lots and preserves rework history. Child lots remain unreleased until approved by Quality Head.
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSplitTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded hover:bg-slate-800 disabled:bg-slate-400"
              >
                {submitting ? 'Splitting...' : 'Confirm Atomic Split'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rework Completion Modal */}
      {reworkTarget && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleReworkComplete}
            className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="border-b border-slate-200 pb-2">
              <h3 className="text-base font-semibold text-slate-900">
                Rework Reinspection — {reworkTarget.lot_id}
              </h3>
              <p className="text-xs text-slate-500">
                Part: {reworkTarget.part_number} | Cycle <strong>{reworkTarget.rework_cycle_count} of 2</strong>
                {reworkTarget.rework_cycle_count >= 2 && (
                  <span className="text-red-700 font-semibold"> (Final cycle — failure forces SCRAP)</span>
                )}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reinspection Measurement (mm)
              </label>
              <input
                type="text"
                required
                value={reworkMeasurement}
                onChange={(e) => setReworkMeasurement(e.target.value)}
                placeholder="e.g. 25.002"
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={reworkNotes}
                onChange={(e) => setReworkNotes(e.target.value)}
                placeholder="Rework tooling / operator note"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReworkTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-1.5 text-xs bg-amber-600 text-white rounded hover:bg-amber-700 disabled:bg-slate-400"
              >
                {submitting ? 'Submitting...' : 'Submit Reinspection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Lot Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateLot}
            className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-2">
              Create Production Lot
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lot ID</label>
                <input
                  type="text"
                  required
                  value={newLotId}
                  onChange={(e) => setNewLotId(e.target.value)}
                  placeholder="e.g. LOT-903"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Part Number</label>
                <select
                  value={newPart}
                  onChange={(e) => setNewPart(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                >
                  <option value="PN-20417">PN-20417 — Hydraulic Valve Body Bore</option>
                  <option value="PN-20533">PN-20533 — Drive Shaft Pinion OD</option>
                  <option value="PN-20901">PN-20901 — Flange Housing Flatness</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Machine</label>
                  <input
                    type="text"
                    required
                    value={newMachine}
                    onChange={(e) => setNewMachine(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded hover:bg-slate-800"
              >
                Create Lot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
