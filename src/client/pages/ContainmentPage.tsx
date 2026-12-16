import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { Land, Meter, PageHead } from '@/components/ui/kestrel-primitives';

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
      <PageHead
        title="Containment & quarantine desk"
        sub="100% containment sort reconciliation, immutable triggering evidence, and Quality Head-only release approval."
        tools={
          <button type="button" onClick={load} className="ks-btn ks-btn--ghost ks-btn--sm">
            <RefreshCw size={14} /> Refresh
          </button>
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

      {loading ? (
        <div className="ks-card text-sm text-[var(--ks-muted)]">Loading containment events...</div>
      ) : events.length === 0 ? (
        <div className="ks-card text-sm text-[var(--ks-muted)]">No containment events recorded.</div>
      ) : (
        <div className="space-y-4">
          {events.map((ce, idx) => {
            const pct =
              ce.affected_quantity > 0
                ? Math.round((ce.total_sorted_quantity / ce.affected_quantity) * 100)
                : 100;
            return (
              <Land key={ce.containment_id} i={idx + 1} className="ks-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ks-hair)] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldAlert
                      size={18}
                      className={ce.status === 'CLOSED' ? 'text-[var(--ks-faint)]' : 'text-[var(--ks-bad)]'}
                    />
                    <span className="font-mono font-bold text-sm text-[var(--ks-ink)]">
                      {ce.containment_id}
                    </span>
                    <StatusBadge value={ce.status} />
                    <span className="ks-badge ks-badge--quiet font-mono">
                      {ce.trigger_lot_id} · {ce.trigger_type}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-[var(--ks-faint)]">{ce.triggered_at}</span>
                </div>

                <p className="text-xs text-[var(--ks-muted)]">{ce.trigger_reason}</p>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap justify-between text-xs gap-2">
                    <span className="font-semibold text-[var(--ks-ink)]">
                      100% Sort Progress: {ce.total_sorted_quantity} / {ce.affected_quantity} ({pct}%)
                    </span>
                    <span className="font-mono text-[var(--ks-muted)]">
                      Good: {ce.sorted_good_quantity} · Rework: {ce.sorted_rework_quantity} · Scrap:{' '}
                      {ce.sorted_scrap_quantity} · Remaining: {ce.remaining_to_sort}
                    </span>
                  </div>
                  <Meter
                    value={ce.total_sorted_quantity}
                    max={ce.affected_quantity}
                    color={pct === 100 ? 'var(--ks-good)' : 'var(--ks-warn)'}
                    label={`${ce.containment_id} progress`}
                  />
                </div>

                {ce.trigger_inspections.length > 0 && (
                  <div className="text-xs">
                    <div className="font-semibold text-[var(--ks-muted)] mb-1.5">
                      Locked Triggering Evidence
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ce.trigger_inspections.map((ti) => (
                        <span key={ti.inspection_id} className="ks-badge ks-badge--bad font-mono">
                          {ti.inspection_id}: {ti.raw_measurement_text} mm ({ti.classification})
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {ce.affected_lots.map((al) => (
                    <div
                      key={al.lot_id}
                      className="ks-well p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[var(--ks-ink)]">{al.lot_id}</span>
                        <span className="text-[var(--ks-faint)]">·</span>
                        <span className="font-mono text-[var(--ks-muted)]">{al.part_number}</span>
                        <span className="text-[var(--ks-faint)]">·</span>
                        <span className="text-[var(--ks-muted)]">
                          Affected: <strong className="font-mono text-[var(--ks-ink)]">{al.affected_quantity}</strong> pcs
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge value={al.status} />
                        {ce.status !== 'CLOSED' && ce.remaining_to_sort > 0 && canSort && (
                          <button
                            type="button"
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
                            className="ks-btn ks-btn--warn ks-btn--sm h-7 px-3 text-xs"
                          >
                            Record Sort
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {ce.status !== 'CLOSED' && (
                  <div className="pt-3 border-t border-[var(--ks-hair)] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[var(--ks-muted)]">
                      {ce.status === 'PENDING_APPROVAL'
                        ? '100% containment sort complete. Ready for Quality Head release approval.'
                        : 'Release blocked until 100% of affected inventory is accounted for.'}
                    </div>
                    {canApproveRelease ? (
                      <button
                        type="button"
                        disabled={ce.status !== 'PENDING_APPROVAL' || submitting}
                        onClick={() => handleApproveRelease(ce.trigger_lot_id)}
                        className="ks-btn ks-btn--good ks-btn--sm"
                      >
                        <CheckCircle2 size={15} />
                        Approve Release (Quality Head)
                      </button>
                    ) : (
                      <span className="ks-badge ks-badge--quiet">
                        Requires Quality Head (Vikram) approval
                      </span>
                    )}
                  </div>
                )}
              </Land>
            );
          })}
        </div>
      )}

      {sortModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <form onSubmit={handleSortSubmit} className="ks-card w-full max-w-md space-y-4">
            <div className="border-b border-[var(--ks-hair)] pb-3">
              <h3 className="text-base font-semibold text-[var(--ks-ink)]">
                Record Containment Sort — {sortModal.lotId}
              </h3>
              <p className="text-xs text-[var(--ks-muted)] mt-0.5">
                Remaining to account for: <strong className="font-mono">{sortModal.remaining}</strong> pcs
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--ks-good)] mb-1">Good</label>
                <input
                  type="number"
                  min={0}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ks-warn)] mb-1">Rework</label>
                <input
                  type="number"
                  min={0}
                  value={reworkQty}
                  onChange={(e) => setReworkQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ks-bad)] mb-1">Scrap</label>
                <input
                  type="number"
                  min={0}
                  value={scrapQty}
                  onChange={(e) => setScrapQty(e.target.value)}
                  className="ks-input font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">Sorting Notes</label>
              <input
                type="text"
                value={sortNotes}
                onChange={(e) => setSortNotes(e.target.value)}
                placeholder="100% dimensional sort disposition"
                className="ks-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSortModal(null)} className="ks-btn ks-btn--ghost ks-btn--sm">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="ks-btn ks-btn--primary ks-btn--sm">
                Submit Sort Batch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
