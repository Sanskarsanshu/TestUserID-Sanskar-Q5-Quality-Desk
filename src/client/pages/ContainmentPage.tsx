import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';

interface ContainmentEventItem {
  containment_id: string;
  root_lot_id: string;
  trigger_lot_id: string;
  trigger_type: string;
  trigger_reason: string;
  status: string;
  affected_quantity: number;
  sorted_good_quantity: number;
  sorted_rework_quantity: number;
  sorted_scrap_quantity: number;
  total_sorted_quantity: number;
  remaining_to_sort: number;
  triggered_at: string;
  approved_at: string | null;
  trigger_inspections: Array<{
    inspection_id: string;
    lot_id: string;
    sample_number: number;
    raw_measurement_text: string;
    classification: string;
  }>;
  affected_lots: Array<{
    lot_id: string;
    affected_quantity: number;
    status: string;
    part_number: string;
  }>;
  dispositions: Array<{
    disposition_id: string;
    lot_id: string;
    good_quantity: number;
    rework_quantity: number;
    scrap_quantity: number;
    sorted_by_name: string;
    sorted_at: string;
    notes: string | null;
  }>;
}

export const ContainmentPage: React.FC<{ user: User }> = ({ user }) => {
  const [events, setEvents] = useState<ContainmentEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [sortModal, setSortModal] = useState<{
    containmentId: string;
    lotId: string;
    remaining: number;
  } | null>(null);
  const [goodQty, setGoodQty] = useState('0');
  const [reworkQty, setReworkQty] = useState('0');
  const [scrapQty, setScrapQty] = useState('0');
  const [sortNotes, setSortNotes] = useState('');

  const canSort = user.role === 'inspector' || user.role === 'quality_head';
  const canApproveRelease = user.role === 'quality_head';

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ containment_events: ContainmentEventItem[] }>('/containment');
      setEvents(res.containment_events);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load containments' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSortSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sortModal || submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      await apiFetch(`/lots/${encodeURIComponent(sortModal.lotId)}/containment-sort`, {
        method: 'POST',
        body: JSON.stringify({
          containment_id: sortModal.containmentId,
          good_quantity: Number(goodQty) || 0,
          rework_quantity: Number(reworkQty) || 0,
          scrap_quantity: Number(scrapQty) || 0,
          notes: sortNotes || undefined,
        }),
      });
      setMessage({ type: 'ok', text: `Recorded containment sort disposition for ${sortModal.lotId}.` });
      setSortModal(null);
      setGoodQty('0');
      setReworkQty('0');
      setScrapQty('0');
      setSortNotes('');
      await load();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Sort submission failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRelease = async (lotId: string) => {
    if (submitting) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch<{
        releases: Array<{ release_id: string; lot_id: string; released_quantity: number }>;
      }>(`/lots/${encodeURIComponent(lotId)}/release`, {
        method: 'POST',
        body: JSON.stringify({
          notes: `100% containment sort approved and released by ${user.display_name}`,
          packed_verified: true,
        }),
      });
      const summary =
        res.releases.length > 0
          ? res.releases.map((r) => `${r.lot_id} (${r.released_quantity} pcs)`).join(', ')
          : 'Containment closed (zero good inventory released)';
      setMessage({ type: 'ok', text: `Quality Head release approved: ${summary}` });
      await load();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Release approval failed' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Containment &amp; Quarantine Desk</h2>
          <p className="text-xs text-slate-500">
            100% containment sort reconciliation and Quality Head-only release approvals.
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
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

      {loading ? (
        <div className="p-6 text-sm text-slate-500">Loading containment events...</div>
      ) : events.length === 0 ? (
        <div className="bg-white rounded-lg border border-slate-200 p-6 text-sm text-slate-500">
          No containment events recorded.
        </div>
      ) : (
        <div className="space-y-4">
          {events.map((ce) => {
            const pct =
              ce.affected_quantity > 0
                ? Math.round((ce.total_sorted_quantity / ce.affected_quantity) * 100)
                : 100;
            return (
              <div key={ce.containment_id} className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ShieldAlert
                      className={`w-4 h-4 ${ce.status === 'CLOSED' ? 'text-slate-500' : 'text-red-600'}`}
                    />
                    <span className="font-mono font-bold text-sm text-slate-900">{ce.containment_id}</span>
                    <StatusBadge value={ce.status} />
                    <span className="text-xs font-mono text-slate-600">
                      Trigger Lot: {ce.trigger_lot_id} ({ce.trigger_type})
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-500">Triggered: {ce.triggered_at}</span>
                </div>

                <div className="p-4 space-y-4">
                  <p className="text-xs text-slate-700">{ce.trigger_reason}</p>

                  {/* Progress Bar */}
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700">
                        100% Sort Progress: {ce.total_sorted_quantity} / {ce.affected_quantity} parts ({pct}%)
                      </span>
                      <span className="font-mono text-slate-600">
                        Good: {ce.sorted_good_quantity} | Rework: {ce.sorted_rework_quantity} | Scrap:{' '}
                        {ce.sorted_scrap_quantity} | Remaining: {ce.remaining_to_sort}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          pct === 100 ? 'bg-emerald-600' : 'bg-amber-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Triggering Inspections */}
                  {ce.trigger_inspections.length > 0 && (
                    <div className="text-xs">
                      <div className="font-semibold text-slate-700 mb-1">
                        Locked Triggering Evidence ({ce.trigger_inspections.length})
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ce.trigger_inspections.map((ti) => (
                          <span
                            key={ti.inspection_id}
                            className="font-mono px-2 py-1 bg-red-50 border border-red-200 text-red-800 rounded"
                          >
                            {ti.inspection_id}: {ti.raw_measurement_text} mm ({ti.classification})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Affected Lots */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">Affected Quarantined Lots</div>
                    {ce.affected_lots.map((al) => (
                      <div
                        key={al.lot_id}
                        className="p-3 bg-slate-50 border border-slate-200 rounded flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-slate-900">{al.lot_id}</span>
                          <span className="mx-2 text-slate-400">|</span>
                          <span className="font-mono">{al.part_number}</span>
                          <span className="mx-2 text-slate-400">|</span>
                          <span>
                            Affected: <strong className="font-mono">{al.affected_quantity}</strong> pcs
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge value={al.status} />
                          {ce.status !== 'CLOSED' && ce.remaining_to_sort > 0 && canSort && (
                            <button
                              onClick={() => {
                                setSortModal({
                                  containmentId: ce.containment_id,
                                  lotId: al.lot_id,
                                  remaining: ce.remaining_to_sort,
                                });
                                setGoodQty(String(ce.remaining_to_sort));
                                setReworkQty('0');
                                setScrapQty('0');
                              }}
                              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-medium"
                            >
                              Record Sort
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quality Head Release Approval Bar */}
                  {ce.status !== 'CLOSED' && (
                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-slate-600">
                        {ce.status === 'PENDING_APPROVAL'
                          ? '100% containment sort complete. Ready for Quality Head release approval.'
                          : 'Release blocked until 100% of affected inventory is sorted and reconciled.'}
                      </div>
                      {canApproveRelease ? (
                        <button
                          disabled={ce.status !== 'PENDING_APPROVAL' || submitting}
                          onClick={() => handleApproveRelease(ce.trigger_lot_id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Approve Release (Quality Head)
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500 italic">
                          Requires Quality Head (Vikram) to approve release
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Containment Sort Modal */}
      {sortModal && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSortSubmit}
            className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="border-b border-slate-200 pb-2">
              <h3 className="text-base font-semibold text-slate-900">
                Record Containment Sort — {sortModal.lotId}
              </h3>
              <p className="text-xs text-slate-500">
                Remaining parts to account for: <strong className="font-mono">{sortModal.remaining}</strong>
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-700 mb-1">Sorted Good</label>
                <input
                  type="number"
                  min={0}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-amber-700 mb-1">Sorted Rework</label>
                <input
                  type="number"
                  min={0}
                  value={reworkQty}
                  onChange={(e) => setReworkQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-red-700 mb-1">Sorted Scrap</label>
                <input
                  type="number"
                  min={0}
                  value={scrapQty}
                  onChange={(e) => setScrapQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sorting Notes</label>
              <input
                type="text"
                value={sortNotes}
                onChange={(e) => setSortNotes(e.target.value)}
                placeholder="100% dimensional check results"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSortModal(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded hover:bg-slate-800"
              >
                Submit Sort Batch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
