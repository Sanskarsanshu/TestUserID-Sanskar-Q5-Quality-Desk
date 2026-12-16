import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, ShieldAlert, XCircle } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { CardHead, Land, PageHead } from '@/components/ui/kestrel-primitives';

interface LotDetailResponse {
  lot: {
    lot_id: string;
    part_number: string;
    machine_id: string;
    original_quantity: number;
    available_quantity: number;
    status: string;
    inventory_bucket: string;
    rework_cycle_count: number;
  };
  spec: {
    part_number: string;
    spec_version: number;
    name: string;
    dimension_name: string;
    notes: string;
    pass_min_um: number;
    pass_max_um: number;
    rework_min_um: number | null;
    rework_max_um: number | null;
    plausible_min_um: number;
    plausible_max_um: number;
  };
  inspections: Array<{
    inspection_id: string;
    sample_number: number;
    inspection_type: string;
    raw_measurement_text: string;
    measurement_mm: string;
    classification: string;
    review_status: string;
    explanation: string;
    is_suspicious: boolean;
    is_voided: boolean;
    void_reason: string | null;
    corrects_inspection_id: string | null;
    inspector_name: string;
    inspected_at: string;
    locked_by_containment_id: string | null;
  }>;
}

interface InspectionResultPayload {
  inspection: LotDetailResponse['inspections'][0];
  classification: {
    classification: string;
    explanation: string;
    is_suspicious: boolean;
    applicable_range: {
      pass_min_mm: string;
      pass_max_mm: string;
      rework_min_mm: string | null;
      rework_max_mm: string | null;
      plausible_min_mm: string;
      plausible_max_mm: string;
    };
  };
  containment_triggered: {
    containment_id: string;
    trigger_type: string;
    affected_quantity: number;
    affected_lots: string[];
    exempt_released_lots: string[];
  } | null;
}

const fmtUm = (um: number | null) => (um === null ? '—' : (um / 1000).toFixed(3));

export const InspectionDeskPage: React.FC<{ user: User; initialLotId?: string }> = ({
  user,
  initialLotId,
}) => {
  const [lots, setLots] = useState<Array<{ lot_id: string; part_number: string; status: string }>>([]);
  const [selectedLotId, setSelectedLotId] = useState(initialLotId ?? 'LOT-901');
  const [detail, setDetail] = useState<LotDetailResponse | null>(null);
  const [measurement, setMeasurement] = useState('');
  const [inspectionType, setInspectionType] = useState<'HOURLY' | 'FINAL'>('HOURLY');
  const [correctsId, setCorrectsId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<InspectionResultPayload | null>(null);

  const [voidTarget, setVoidTarget] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const canInspect = user.role === 'inspector' || user.role === 'quality_head';

  useEffect(() => {
    apiFetch<{ lots: Array<{ lot_id: string; part_number: string; status: string }> }>('/lots')
      .then((res) => {
        setLots(res.lots);
        if (initialLotId) setSelectedLotId(initialLotId);
      })
      .catch(() => {});
  }, [initialLotId]);

  const loadDetail = async (lotId: string) => {
    if (!lotId) return;
    setError(null);
    try {
      const res = await apiFetch<LotDetailResponse>(`/lots/${encodeURIComponent(lotId)}`);
      setDetail(res);
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : 'Failed to load lot');
    }
  };

  useEffect(() => {
    loadDetail(selectedLotId);
  }, [selectedLotId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<InspectionResultPayload>('/inspections', {
        method: 'POST',
        body: JSON.stringify({
          lot_id: detail.lot.lot_id,
          measurement: measurement.trim(),
          inspection_type: inspectionType,
          corrects_inspection_id: correctsId ?? undefined,
        }),
      });
      setLastResult(res);
      setMeasurement('');
      setCorrectsId(null);
      await loadDetail(detail.lot.lot_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspection submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/inspections/${encodeURIComponent(voidTarget)}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      setVoidTarget(null);
      setVoidReason('');
      await loadDetail(selectedLotId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Void failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSuspicious = async (inspectionId: string) => {
    const reason = window.prompt('Confirm this extreme measurement is genuine? Enter reason:');
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    try {
      await apiFetch(`/inspections/${encodeURIComponent(inspectionId)}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      await loadDetail(selectedLotId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed');
    }
  };

  return (
    <div className="space-y-4">
      <PageHead
        title="Inspection desk"
        sub="Authoritative backend metrology classification at 0.001 mm (µm) resolution with typo guard and automatic containment triggers."
      />

      <Land i={1} className="ks-card flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-semibold text-[var(--ks-muted)] mb-1.5">
            Scan or Select Production Lot
          </label>
          <select
            value={selectedLotId}
            onChange={(e) => {
              setSelectedLotId(e.target.value);
              setLastResult(null);
              setCorrectsId(null);
            }}
            className="ks-input font-mono"
          >
            {lots.map((l) => (
              <option key={l.lot_id} value={l.lot_id}>
                {l.lot_id} — {l.part_number} ({l.status})
              </option>
            ))}
          </select>
        </div>
        {detail && (
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <div>
              <span className="text-[var(--ks-faint)] block">Machine</span>
              <span className="font-mono font-semibold text-[var(--ks-ink)]">{detail.lot.machine_id}</span>
            </div>
            <div>
              <span className="text-[var(--ks-faint)] block">Available</span>
              <span className="font-mono font-semibold text-[var(--ks-ink)]">
                {detail.lot.available_quantity} / {detail.lot.original_quantity}
              </span>
            </div>
            <div>
              <span className="text-[var(--ks-faint)] block mb-0.5">Status</span>
              <StatusBadge value={detail.lot.status} />
            </div>
          </div>
        )}
      </Land>

      {error && (
        <div className="rounded-[14px] bg-[var(--ks-bad-bg)] px-4 py-3 text-sm font-medium text-[var(--ks-bad)]">
          {error}
        </div>
      )}

      {detail && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Land i={2} className="ks-card space-y-3">
            <CardHead
              title={
                <span className="truncate">
                  {detail.spec.part_number} — {detail.spec.name}
                </span>
              }
              tools={<span className="ks-pill font-mono">v{detail.spec.spec_version}</span>}
            />
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-[12px] bg-[var(--ks-good-bg)] p-3">
                <div className="font-semibold text-[var(--ks-good)]">PASS</div>
                <div className="font-mono mt-1 font-semibold text-[var(--ks-ink)]">
                  {fmtUm(detail.spec.pass_min_um)}–{fmtUm(detail.spec.pass_max_um)}
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--ks-warn-bg)] p-3">
                <div className="font-semibold text-[var(--ks-warn)]">REWORK</div>
                <div className="font-mono mt-1 font-semibold text-[var(--ks-ink)]">
                  {fmtUm(detail.spec.rework_min_um)}–{fmtUm(detail.spec.rework_max_um)}
                </div>
              </div>
              <div className="ks-well p-3">
                <div className="font-semibold text-[var(--ks-muted)]">PLAUSIBLE</div>
                <div className="font-mono mt-1 font-semibold text-[var(--ks-ink)]">
                  {fmtUm(detail.spec.plausible_min_um)}–{fmtUm(detail.spec.plausible_max_um)}
                </div>
              </div>
            </div>
            <p className="text-xs text-[var(--ks-muted)]">{detail.spec.notes}</p>
          </Land>

          <Land i={3} className="ks-card">
            <CardHead title="Record measurement" />
            {!canInspect ? (
              <div className="ks-well p-4 text-xs text-[var(--ks-muted)]">
                Read-only view for role <strong>{user.role}</strong>. Only Inspectors and Quality Head can submit inspections.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                {correctsId && (
                  <div className="rounded-[12px] bg-[var(--ks-soft)] px-3 py-2 text-xs text-[var(--ks-brand-ink)] flex items-center justify-between">
                    <span>
                      Linked correction for <strong>{correctsId}</strong>
                    </span>
                    <button type="button" onClick={() => setCorrectsId(null)} className="underline">
                      Clear
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">
                      Measured Value (mm)
                    </label>
                    <input
                      type="text"
                      required
                      value={measurement}
                      onChange={(e) => setMeasurement(e.target.value)}
                      placeholder="e.g. 25.004"
                      className="ks-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">
                      Inspection Type
                    </label>
                    <select
                      value={inspectionType}
                      onChange={(e) => setInspectionType(e.target.value as 'HOURLY' | 'FINAL')}
                      className="ks-input"
                    >
                      <option value="HOURLY">HOURLY Sample</option>
                      <option value="FINAL">FINAL Inspection</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !measurement.trim()}
                  className="ks-btn ks-btn--primary w-full"
                >
                  <ClipboardCheck size={16} />
                  {submitting ? 'Classifying on Server...' : 'Submit Measurement'}
                </button>
              </form>
            )}
          </Land>
        </div>
      )}

      {lastResult && (
        <Land
          i={1}
          className={`ks-card border ${
            lastResult.classification.classification === 'PASS'
              ? 'border-[var(--ks-good)] bg-[var(--ks-good-bg)]'
              : lastResult.classification.classification === 'SCRAP'
              ? 'border-[var(--ks-bad)] bg-[var(--ks-bad-bg)]'
              : 'border-[var(--ks-warn)] bg-[var(--ks-warn-bg)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {lastResult.classification.classification === 'PASS' ? (
                <CheckCircle2 size={20} className="text-[var(--ks-good)]" />
              ) : lastResult.classification.classification === 'SCRAP' ? (
                <XCircle size={20} className="text-[var(--ks-bad)]" />
              ) : (
                <AlertTriangle size={20} className="text-[var(--ks-warn)]" />
              )}
              <span className="font-mono font-bold text-sm text-[var(--ks-ink)]">
                {lastResult.inspection.inspection_id} — {lastResult.inspection.raw_measurement_text} mm
              </span>
              <StatusBadge value={lastResult.classification.classification} />
            </div>
            <span className="font-mono text-xs text-[var(--ks-muted)]">
              PASS: {lastResult.classification.applicable_range.pass_min_mm}–
              {lastResult.classification.applicable_range.pass_max_mm} mm
            </span>
          </div>
          <p className="mt-2 text-xs text-[var(--ks-ink)]">{lastResult.classification.explanation}</p>
          {lastResult.containment_triggered && (
            <div className="mt-3 rounded-[12px] bg-[var(--ks-bad-bg)] border border-[var(--ks-bad)] p-3 flex items-start gap-2 text-xs text-[var(--ks-bad)]">
              <ShieldAlert size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>AUTOMATIC QUARANTINE TRIGGERED:</strong> Containment{' '}
                <span className="font-mono">{lastResult.containment_triggered.containment_id}</span>{' '}
                quarantined {lastResult.containment_triggered.affected_quantity} unreleased parts (
                {lastResult.containment_triggered.affected_lots.join(', ')}).
                {lastResult.containment_triggered.exempt_released_lots.length > 0 && (
                  <span>
                    {' '}
                    Pre-released packed lots protected:{' '}
                    <strong>{lastResult.containment_triggered.exempt_released_lots.join(', ')}</strong>.
                  </span>
                )}
              </div>
            </div>
          )}
        </Land>
      )}

      {detail && (
        <Land i={4} className="ks-card overflow-hidden p-0">
          <div className="px-5 py-3.5 border-b border-[var(--ks-hair)] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ks-ink)]">
              Inspection History — {detail.lot.lot_id}
            </h3>
            <span className="ks-pill ks-num">{detail.inspections.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="ks-num w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--ks-hair2)] text-[var(--ks-muted)]">
                  <th className="px-4 py-2.5 font-semibold">ID</th>
                  <th className="px-4 py-2.5 font-semibold">Sample</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Measured</th>
                  <th className="px-4 py-2.5 font-semibold">Result</th>
                  <th className="px-4 py-2.5 font-semibold">Details</th>
                  <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                  {canInspect && <th className="px-4 py-2.5 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ks-hair)]">
                {detail.inspections.map((i) => (
                  <tr key={i.inspection_id} className={i.is_voided ? 'opacity-60' : 'hover:bg-[var(--ks-well)]/60'}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[var(--ks-ink)]">
                      {i.inspection_id}
                      {i.corrects_inspection_id && (
                        <div className="text-[10px] text-[var(--ks-brand)]">
                          Corrects {i.corrects_inspection_id}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono">#{i.sample_number}</td>
                    <td className="px-4 py-2.5 text-[var(--ks-muted)]">{i.inspection_type}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[var(--ks-ink)]">
                      {i.raw_measurement_text} mm
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge value={i.is_voided ? 'VOIDED' : i.classification} />
                    </td>
                    <td className="px-4 py-2.5 max-w-xs text-[var(--ks-muted)]">
                      <div>{i.explanation}</div>
                      {i.void_reason && (
                        <div className="text-[var(--ks-bad)] mt-0.5">Void: {i.void_reason}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--ks-faint)] whitespace-nowrap">
                      {i.inspected_at}
                    </td>
                    {canInspect && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {!i.is_voided ? (
                          <div className="inline-flex gap-1.5">
                            {i.review_status === 'NEEDS_REVIEW' && (
                              <button
                                type="button"
                                onClick={() => handleConfirmSuspicious(i.inspection_id)}
                                className="ks-btn ks-btn--warn ks-btn--sm h-7 px-2.5 text-[11px]"
                              >
                                Confirm
                              </button>
                            )}
                            {i.locked_by_containment_id ? (
                              <span className="ks-badge ks-badge--bad text-[10.5px]">Trigger Locked</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setVoidTarget(i.inspection_id)}
                                className="ks-pill h-7 px-2.5 text-[11px]"
                              >
                                Void
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setCorrectsId(i.inspection_id)}
                            className="ks-btn ks-btn--soft ks-btn--sm h-7 px-2.5 text-[11px]"
                          >
                            Enter Correction
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Land>
      )}

      {voidTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <form onSubmit={handleVoid} className="ks-card w-full max-w-md space-y-4">
            <h3 className="text-base font-semibold text-[var(--ks-ink)]">Void Inspection {voidTarget}</h3>
            <p className="text-xs text-[var(--ks-muted)]">
              Voiding preserves the original record permanently in audit history. A mandatory reason is required.
            </p>
            <div>
              <label className="block text-xs font-medium text-[var(--ks-muted)] mb-1">
                Mandatory Void Reason
              </label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Decimal entry typo: entered 250.04 instead of 25.004"
                className="ks-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidTarget(null)} className="ks-btn ks-btn--ghost ks-btn--sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || voidReason.trim().length < 3}
                className="ks-btn ks-btn--danger ks-btn--sm"
              >
                Confirm Void
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
