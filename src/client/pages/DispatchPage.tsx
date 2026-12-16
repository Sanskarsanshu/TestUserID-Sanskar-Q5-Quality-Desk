import React, { useState } from 'react';
import { CheckCircle2, ScanBarcode, ShieldX } from 'lucide-react';
import { apiFetch } from '../api';
import { StatusBadge } from '../components/StatusBadge';

interface DispatchCheckResult {
  lot_id: string;
  decision: 'ALLOW' | 'DENY';
  reason: string;
  checked_at: string;
  quantity?: number;
  part_number?: string;
  release_id?: string;
  latency_ms?: number;
}

export const DispatchPage: React.FC = () => {
  const [lotId, setLotId] = useState('LOT-901');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DispatchCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotId.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DispatchCheckResult>(
        `/dispatch/internal/check/${encodeURIComponent(lotId.trim())}`
      );
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch check failed');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Dispatch Eligibility Verification</h2>
        <p className="text-xs text-slate-500">
          Fail-closed dispatch gate check backed by the same authorization engine as{' '}
          <code className="font-mono bg-slate-200 px-1 rounded">GET /dispatch/check/:lot_id</code>.
          The dispatch scanner API key remains strictly server-side.
        </p>
      </div>

      <form onSubmit={handleCheck} className="bg-white rounded-lg border border-slate-200 p-4 flex gap-3">
        <div className="relative flex-1">
          <ScanBarcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            required
            value={lotId}
            onChange={(e) => setLotId(e.target.value)}
            placeholder="Scan or enter Lot ID (e.g. LOT-901, LOT-901-GD1, LOT-902)"
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded"
        >
          {loading ? 'Checking...' : 'Check Dispatch'}
        </button>
      </form>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>}

      {result && (
        <div
          className={`rounded-lg border-2 p-5 space-y-3 ${
            result.decision === 'ALLOW'
              ? 'bg-emerald-50 border-emerald-500'
              : 'bg-red-50 border-red-500'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {result.decision === 'ALLOW' ? (
                <CheckCircle2 className="w-8 h-8 text-emerald-600" />
              ) : (
                <ShieldX className="w-8 h-8 text-red-600" />
              )}
              <div>
                <div className="text-xs font-mono text-slate-600">LOT: {result.lot_id}</div>
                <div className="text-2xl font-bold tracking-tight text-slate-900">
                  DISPATCH {result.decision}
                </div>
              </div>
            </div>
            <StatusBadge value={result.decision} className="text-sm px-3 py-1" />
          </div>

          <div className="p-3 bg-white/80 rounded border border-slate-200 text-sm text-slate-800">
            <strong>Reason:</strong> {result.reason}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono text-slate-700">
            <div>
              <span className="block text-slate-500">Quantity</span>
              <strong>{result.quantity ?? '—'}</strong>
            </div>
            <div>
              <span className="block text-slate-500">Release ID</span>
              <strong>{result.release_id ?? '—'}</strong>
            </div>
            <div>
              <span className="block text-slate-500">Latency</span>
              <strong>{result.latency_ms !== undefined ? `${result.latency_ms} ms` : '—'}</strong>
            </div>
            <div>
              <span className="block text-slate-500">Checked At</span>
              <strong>{result.checked_at}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
