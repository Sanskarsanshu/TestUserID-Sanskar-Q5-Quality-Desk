import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, ShieldAlert, XCircle } from 'lucide-react';
import { apiFetch, User } from '../api';
import { StatusBadge } from '../components/StatusBadge';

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
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Quality Inspection Desk</h2>
        <p className="text-xs text-slate-500">
          Authoritative backend specification engine. Measurements are evaluated in exact integer micrometers (0.001 mm).
        </p>
      </div>

      {/* Lot Selector */}
      <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-wrap gap-4 items-end">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
            Scan or Select Production Lot
          </label>
          <select
            value={selectedLotId}
            onChange={(e) => {
              setSelectedLotId(e.target.value);
              setLastResult(null);
              setCorrectsId(null);
            }}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono bg-white"
          >
            {lots.map((l) => (
              <option key={l.lot_id} value={l.lot_id}>
                {l.lot_id} — {l.part_number} ({l.status})
              </option>
            ))}
          </select>
        </div>
        {detail && (
          <div className="flex items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500 block">Machine</span>
              <span className="font-mono font-semibold">{detail.lot.machine_id}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Available</span>
              <span className="font-mono font-semibold">
                {detail.lot.available_quantity} / {detail.lot.original_quantity}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Status</span>
              <StatusBadge value={detail.lot.status} />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>
      )}

      {detail && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Specification Card */}
          <div className="bg-white rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  {detail.spec.part_number} (Spec v{detail.spec.spec_version})
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{detail.spec.name}</h3>
              </div>
              <span className="text-xs bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono">
                {detail.spec.dimension_name}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded">
                <div className="font-semibold text-emerald-800">PASS</div>
                <div className="font-mono mt-0.5 text-emerald-900">
                  {fmtUm(detail.spec.pass_min_um)} – {fmtUm(detail.spec.pass_max_um)} mm
                </div>
              </div>
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded">
                <div className="font-semibold text-amber-800">REWORK</div>
                <div className="font-mono mt-0.5 text-amber-900">
                  {fmtUm(detail.spec.rework_min_um)} – {fmtUm(detail.spec.rework_max_um)} mm
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                <div className="font-semibold text-slate-700">PLAUSIBILITY</div>
                <div className="font-mono mt-0.5 text-slate-800">
                  {fmtUm(detail.spec.plausible_min_um)} – {fmtUm(detail.spec.plausible_max_um)} mm
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-600">{detail.spec.notes}</p>
          </div>

          {/* Measurement Entry Form */}
          <div className="bg-white rounded-lg border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2 mb-3">
              Record Inspection Measurement
            </h3>
            {!canInspect ? (
              <div className="text-xs text-slate-500 p-3 bg-slate-50 rounded border border-slate-200">
                Read-only view for role <strong>{user.role}</strong>. Only Inspectors and Quality Head can submit inspections.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                {correctsId && (
                  <div className="p-2 bg-blue-50 border border-blue-200 rounded text-xs text-blue-800 flex items-center justify-between">
                    <span>
                      Recording correction linked to <strong>{correctsId}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setCorrectsId(null)}
                      className="underline text-blue-900"
                    >
                      Clear
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Measured Value (mm)
                    </label>
                    <input
                      type="text"
                      required
                      value={measurement}
                      onChange={(e) => setMeasurement(e.target.value)}
                      placeholder="e.g. 25.004"
                      className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Inspection Type
                    </label>
                    <select
                      value={inspectionType}
                      onChange={(e) => setInspectionType(e.target.value as 'HOURLY' | 'FINAL')}
                      className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
                    >
                      <option value="HOURLY">HOURLY Sample</option>
                      <option value="FINAL">FINAL Inspection (Non-PASS quarantines)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !measurement.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-medium rounded"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  {submitting ? 'Classifying on Server...' : 'Submit Measurement'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Backend Decision Banner */}
      {lastResult && (
        <div
          className={`rounded-lg border p-4 space-y-2 ${
            lastResult.classification.classification === 'PASS'
              ? 'bg-emerald-50 border-emerald-300'
              : lastResult.classification.classification === 'REWORK'
              ? 'bg-amber-50 border-amber-300'
              : lastResult.classification.classification === 'PENDING_REVIEW'
              ? 'bg-orange-50 border-orange-300'
              : 'bg-red-50 border-red-300'
          }`}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {lastResult.classification.classification === 'PASS' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              ) : lastResult.classification.classification === 'SCRAP' ? (
                <XCircle className="w-5 h-5 text-red-700" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-700" />
              )}
              <span className="font-mono font-bold text-sm">
                {lastResult.inspection.inspection_id} — {lastResult.inspection.raw_measurement_text} mm
              </span>
              <StatusBadge value={lastResult.classification.classification} />
            </div>
            <span className="text-xs font-mono text-slate-600">
              PASS Range: {lastResult.classification.applicable_range.pass_min_mm}–
              {lastResult.classification.applicable_range.pass_max_mm} mm
            </span>
          </div>
          <p className="text-xs text-slate-800">{lastResult.classification.explanation}</p>
          {lastResult.containment_triggered && (
            <div className="mt-2 p-3 bg-red-100 border border-red-400 rounded flex items-start gap-2 text-xs text-red-900">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>AUTOMATIC QUARANTINE TRIGGERED:</strong> Containment{' '}
                <span className="font-mono">{lastResult.containment_triggered.containment_id}</span>{' '}
                quarantined {lastResult.containment_triggered.affected_quantity} unreleased parts (
                {lastResult.containment_triggered.affected_lots.join(', ')}).
                {lastResult.containment_triggered.exempt_released_lots.length > 0 && (
                  <span>
                    {' '}
                    Previously released &amp; packed lots preserved:{' '}
                    <strong>{lastResult.containment_triggered.exempt_released_lots.join(', ')}</strong>.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lot Inspection History */}
      {detail && (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Inspection History — {detail.lot.lot_id} ({detail.inspections.length} records)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Sample</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Measured</th>
                  <th className="px-3 py-2">Result</th>
                  <th className="px-3 py-2">Explanation / Notes</th>
                  <th className="px-3 py-2">Timestamp</th>
                  {canInspect && <th className="px-3 py-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.inspections.map((i) => (
                  <tr key={i.inspection_id} className={i.is_voided ? 'bg-slate-50 opacity-70' : ''}>
                    <td className="px-3 py-2 font-mono font-medium">
                      {i.inspection_id}
                      {i.corrects_inspection_id && (
                        <div className="text-[10px] text-blue-700">Corrects {i.corrects_inspection_id}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono">#{i.sample_number}</td>
                    <td className="px-3 py-2">{i.inspection_type}</td>
                    <td className="px-3 py-2 font-mono font-semibold">{i.raw_measurement_text} mm</td>
                    <td className="px-3 py-2">
                      <StatusBadge value={i.is_voided ? 'VOIDED' : i.classification} />
                    </td>
                    <td className="px-3 py-2 max-w-xs text-slate-600">
                      <div>{i.explanation}</div>
                      {i.void_reason && (
                        <div className="text-red-700 mt-0.5">Void reason: {i.void_reason}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                      {i.inspected_at}
                    </td>
                    {canInspect && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {!i.is_voided && (
                          <div className="inline-flex gap-1.5">
                            {i.review_status === 'NEEDS_REVIEW' && (
                              <button
                                onClick={() => handleConfirmSuspicious(i.inspection_id)}
                                className="px-2 py-0.5 text-[11px] bg-orange-100 text-orange-900 border border-orange-300 rounded"
                              >
                                Confirm
                              </button>
                            )}
                            {i.locked_by_containment_id ? (
                              <span
                                title={`Locked by active containment ${i.locked_by_containment_id}`}
                                className="text-[11px] text-red-700 font-mono"
                              >
                                Trigger Locked
                              </span>
                            ) : (
                              <button
                                onClick={() => setVoidTarget(i.inspection_id)}
                                className="px-2 py-0.5 text-[11px] bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-300 rounded"
                              >
                                Void
                              </button>
                            )}
                          </div>
                        )}
                        {i.is_voided && (
                          <button
                            onClick={() => setCorrectsId(i.inspection_id)}
                            className="px-2 py-0.5 text-[11px] bg-blue-50 text-blue-700 border border-blue-200 rounded"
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
        </div>
      )}

      {/* Void Modal */}
      {voidTarget && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleVoid}
            className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Void Inspection {voidTarget}
            </h3>
            <p className="text-xs text-slate-600">
              Voiding preserves the original record permanently in audit history. A mandatory reason is required.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mandatory Void Reason
              </label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Decimal entry typo: entered 250.04 instead of 25.004"
                className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || voidReason.trim().length < 3}
                className="px-3 py-1.5 text-xs bg-red-600 text-white rounded hover:bg-red-700 disabled:bg-slate-400"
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
