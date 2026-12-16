import React, { useEffect, useState } from 'react';
import { CheckCircle, GitBranch, Plus, RefreshCw, Scissors, Search, Wrench } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { Land, PageHead } from '@/components/ui/kestrel-primitives';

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

  const [splitTarget, setSplitTarget] = useState<LotListItem | null>(null);
  const [goodQty, setGoodQty] = useState('0');
  const [reworkQty, setReworkQty] = useState('0');
  const [scrapQty, setScrapQty] = useState('0');
  const [splitNotes, setSplitNotes] = useState('');

  const [reworkTarget, setReworkTarget] = useState<LotListItem | null>(null);
  const [reworkMeasurement, setReworkMeasurement] = useState('');
  const [reworkNotes, setReworkNotes] = useState('');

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
        text: `Split ${splitTarget.lot_id} -> created ${res.children.map((c) => c.lot_id).join(', ')}`,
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
      setMessage({
        type: 'ok',
        text: `Lot ${lot.lot_id} (${lot.available_quantity} parts) explicitly released and packed.`,
      });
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
      <PageHead
        title="Lots & rework control"
        sub="Atomic parent-child lot splitting, available balances, rework cycle enforcement (max 2), and Quality Head releases."
        tools={
          <>
            {canCreateLot && (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="ks-btn ks-btn--primary ks-btn--sm"
              >
                <Plus size={14} /> New lot
              </button>
            )}
            <button type="button" onClick={loadLots} className="ks-btn ks-btn--ghost ks-btn--sm">
              <RefreshCw size={14} /> Refresh
            </button>
          </>
        }
      />

      {message && (
        <div
          className={`rounded-[14px] px-4 py-3 text-sm font-medium ${
            message.type === 'ok'
              ? 'bg-[var(--ks-good-bg)] text-[var(--ks-good)]'
              : 'bg-[var(--ks-bad-bg)] text-[var(--ks-bad)]'
          }`}
        >
          {message.text}
        </div>
      )}

      <Land i={1} className="ks-card flex flex-wrap items-center gap-3 py-3.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[var(--ks-faint)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadLots()}
            placeholder="Search Lot ID, Part Number, or Machine..."
            className="ks-input pl-10"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="ks-input w-auto min-w-[180px]"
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
        <button type="button" onClick={loadLots} className="ks-btn ks-btn--soft ks-btn--sm">
          Search
        </button>
      </Land>

      <Land i={2} className="ks-card overflow-x-auto p-0">
        <table className="ks-num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--ks-hair2)] text-[var(--ks-muted)]">
              <th className="px-4 py-3 font-semibold">Lot ID</th>
              <th className="px-4 py-3 font-semibold">Part / Machine</th>
              <th className="px-4 py-3 font-semibold">Qty (Avail / Orig)</th>
              <th className="px-4 py-3 font-semibold">Status &amp; Bucket</th>
              <th className="px-4 py-3 font-semibold">Parent</th>
              <th className="px-4 py-3 font-semibold">Rework</th>
              <th className="px-4 py-3 font-semibold">Release</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ks-hair)]">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-[var(--ks-muted)]">
                  Loading lots...
                </td>
              </tr>
            ) : lots.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-[var(--ks-muted)]">
                  No lots match current filter.
                </td>
              </tr>
            ) : (
              lots.map((l) => (
                <tr key={l.lot_id} className="hover:bg-[var(--ks-well)]/70 transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--ks-ink)]">{l.lot_id}</td>
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-[var(--ks-ink)]">{l.part_number}</div>
                    <div className="text-[11px] text-[var(--ks-muted)]">Machine {l.machine_id}</div>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <strong className="text-[var(--ks-ink)]">{l.available_quantity}</strong>{' '}
                    <span className="text-[var(--ks-muted)]">/ {l.original_quantity}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge value={l.status} />
                      <span className="font-mono text-[10.5px] text-[var(--ks-faint)]">
                        {l.inventory_bucket}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--ks-muted)]">
                    {l.parent_lot_id ?? 'ROOT'}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <span
                      className={
                        l.rework_cycle_count >= 2
                          ? 'font-semibold text-[var(--ks-bad)]'
                          : l.rework_cycle_count === 1
                          ? 'font-semibold text-[var(--ks-warn)]'
                          : 'text-[var(--ks-muted)]'
                      }
                    >
                      {l.rework_cycle_count} / 2
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]">
                    {l.active_release_id ? (
                      <span className="font-semibold text-[var(--ks-good)]">{l.active_release_id}</span>
                    ) : (
                      <span className="text-[var(--ks-faint)]">Unreleased</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigate('inspection', l.lot_id)}
                        className="ks-pill h-7 px-2.5 text-[11.5px]"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('genealogy', l.lot_id)}
                        className="ks-pill h-7 px-2.5 text-[11.5px]"
                      >
                        <GitBranch size={12} /> Tree
                      </button>
                      {canSplit &&
                        l.available_quantity > 0 &&
                        !['QUARANTINED', 'SCRAPPED', 'RELEASED'].includes(l.status) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSplitTarget(l);
                              setGoodQty(String(l.available_quantity));
                              setReworkQty('0');
                              setScrapQty('0');
                            }}
                            className="ks-btn ks-btn--soft ks-btn--sm h-7 px-2.5 text-[11.5px]"
                          >
                            <Scissors size={12} /> Split
                          </button>
                        )}
                      {canSplit && l.status === 'IN_REWORK' && l.available_quantity > 0 && (
                        <button
                          type="button"
                          onClick={() => setReworkTarget(l)}
                          className="ks-btn ks-btn--warn ks-btn--sm h-7 px-2.5 text-[11.5px]"
                        >
                          <Wrench size={12} /> Reinspect
                        </button>
                      )}
                      {canRelease && l.status === 'VERIFIED_GOOD' && l.available_quantity > 0 && (
                        <button
                          type="button"
                          onClick={() => handleStandardRelease(l)}
                          className="ks-btn ks-btn--good ks-btn--sm h-7 px-2.5 text-[11.5px]"
                        >
                          <CheckCircle size={12} /> Release
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Land>

      {/* Split Modal */}
      {splitTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSplitSubmit} className="ks-card w-full max-w-md space-y-4">
            <div className="border-b border-[var(--ks-hair)] pb-3">
              <h3 className="text-base font-semibold text-[var(--ks-ink)]">
                Split Lot {splitTarget.lot_id}
              </h3>
              <p className="text-xs text-[var(--ks-muted)] mt-0.5">
                Available: <strong>{splitTarget.available_quantity}</strong> parts · Rework cycle:{' '}
                <strong>{splitTarget.rework_cycle_count}/2</strong>
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Good</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Rework</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={reworkQty}
                  onChange={(e) => setReworkQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Scrap</label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.available_quantity}
                  value={scrapQty}
                  onChange={(e) => setScrapQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Notes</label>
              <input
                type="text"
                value={splitNotes}
                onChange={(e) => setSplitNotes(e.target.value)}
                placeholder="Optional operational split reason"
                className="ks-input"
              />
            </div>
            <p className="text-xs text-[var(--ks-faint)]">
              Splitting is atomic, conserves quantity, preserves rework history, and requires Quality Head approval before dispatch.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setSplitTarget(null)} className="ks-btn ks-btn--ghost ks-btn--sm">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="ks-btn ks-btn--primary ks-btn--sm">
                {submitting ? 'Splitting...' : 'Confirm Atomic Split'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rework Completion Modal */}
      {reworkTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <form onSubmit={handleReworkComplete} className="ks-card w-full max-w-md space-y-4">
            <div className="border-b border-[var(--ks-hair)] pb-3">
              <h3 className="text-base font-semibold text-[var(--ks-ink)]">
                Rework Reinspection — {reworkTarget.lot_id}
              </h3>
              <p className="text-xs text-[var(--ks-muted)] mt-0.5">
                {reworkTarget.part_number} · Cycle <strong>{reworkTarget.rework_cycle_count} of 2</strong>
                {reworkTarget.rework_cycle_count >= 2 && (
                  <span className="text-[var(--ks-bad)] font-semibold"> (Final cycle — failure forces SCRAP)</span>
                )}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">
                Reinspection Measurement (mm)
              </label>
              <input
                type="text"
                required
                value={reworkMeasurement}
                onChange={(e) => setReworkMeasurement(e.target.value)}
                placeholder="e.g. 25.002"
                className="ks-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Notes</label>
              <input
                type="text"
                value={reworkNotes}
                onChange={(e) => setReworkNotes(e.target.value)}
                placeholder="Tooling / rework note"
                className="ks-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setReworkTarget(null)} className="ks-btn ks-btn--ghost ks-btn--sm">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="ks-btn ks-btn--warn ks-btn--sm">
                {submitting ? 'Submitting...' : 'Submit Reinspection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Lot Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <form onSubmit={handleCreateLot} className="ks-card w-full max-w-md space-y-4">
            <h3 className="text-base font-semibold text-[var(--ks-ink)] border-b border-[var(--ks-hair)] pb-3">
              Create Production Lot
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Lot ID</label>
                <input
                  type="text"
                  required
                  value={newLotId}
                  onChange={(e) => setNewLotId(e.target.value)}
                  placeholder="e.g. LOT-903"
                  className="ks-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Part Number</label>
                <select value={newPart} onChange={(e) => setNewPart(e.target.value)} className="ks-input">
                  <option value="PN-20417">PN-20417 — Hydraulic Valve Body Bore</option>
                  <option value="PN-20533">PN-20533 — Drive Shaft Pinion OD</option>
                  <option value="PN-20901">PN-20901 — Flange Housing Flatness</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Machine</label>
                  <input
                    type="text"
                    required
                    value={newMachine}
                    onChange={(e) => setNewMachine(e.target.value)}
                    className="ks-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Quantity</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    className="ks-input font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowCreate(false)} className="ks-btn ks-btn--ghost ks-btn--sm">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="ks-btn ks-btn--primary ks-btn--sm">
                Create Lot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
