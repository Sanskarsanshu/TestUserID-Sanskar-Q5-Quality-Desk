import React, { useState } from 'react';
import { CheckCircle2, ScanBarcode, ShieldX } from 'lucide-react';
import { apiFetch } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { Land, PageHead } from '@/components/ui/kestrel-primitives';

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
    <div className="space-y-4 max-w-3xl">
      <PageHead
        title="Dispatch gate verification"
        sub="Fail-closed authorization engine identical to GET /dispatch/check/:lot_id. The dispatch scanner API key remains strictly server-side."
      />

      <Land i={1} className="ks-card">
        <form onSubmit={handleCheck} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <ScanBarcode className="w-4 h-4 text-[var(--ks-faint)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              required
              value={lotId}
              onChange={(e) => setLotId(e.target.value)}
              placeholder="Scan or enter Lot ID (e.g. LOT-901, LOT-901-GD1, LOT-902)"
              className="ks-input pl-10 font-mono"
            />
          </div>
          <button type="submit" disabled={loading} className="ks-btn ks-btn--primary">
            {loading ? 'Verifying...' : 'Check Dispatch Gate'}
          </button>
        </form>
      </Land>

      {error && (
        <div className="rounded-[14px] bg-[var(--ks-bad-bg)] p-4 text-sm text-[var(--ks-bad)]">
          {error}
        </div>
      )}

      {result && (
        <Land
          i={2}
          className={`ks-card border-2 space-y-4 ${
            result.decision === 'ALLOW'
              ? 'border-[var(--ks-good)] bg-[var(--ks-good-bg)]'
              : 'border-[var(--ks-bad)] bg-[var(--ks-bad-bg)]'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {result.decision === 'ALLOW' ? (
                <CheckCircle2 size={32} className="text-[var(--ks-good)]" />
              ) : (
                <ShieldX size={32} className="text-[var(--ks-bad)]" />
              )}
              <div>
                <div className="text-xs font-mono text-[var(--ks-muted)]">LOT: {result.lot_id}</div>
                <div className="text-2xl font-bold tracking-tight text-[var(--ks-ink)]">
                  DISPATCH {result.decision}
                </div>
              </div>
            </div>
            <StatusBadge value={result.decision} className="h-7 px-3 text-xs" />
          </div>

          <div className="rounded-[12px] bg-[var(--ks-card)] p-3.5 text-sm text-[var(--ks-ink)] border border-[var(--ks-hair)]">
            <strong>Reason:</strong> {result.reason}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="ks-well p-2.5">
              <span className="block text-[var(--ks-faint)]">Quantity</span>
              <strong className="text-[var(--ks-ink)]">{result.quantity ?? '—'}</strong>
            </div>
            <div className="ks-well p-2.5">
              <span className="block text-[var(--ks-faint)]">Release ID</span>
              <strong className="text-[var(--ks-ink)]">{result.release_id ?? '—'}</strong>
            </div>
            <div className="ks-well p-2.5">
              <span className="block text-[var(--ks-faint)]">Latency</span>
              <strong className="text-[var(--ks-ink)]">
                {result.latency_ms !== undefined ? `${result.latency_ms} ms` : '—'}
              </strong>
            </div>
            <div className="ks-well p-2.5">
              <span className="block text-[var(--ks-faint)]">Checked At</span>
              <strong className="text-[var(--ks-ink)] truncate block">{result.checked_at}</strong>
            </div>
          </div>
        </Land>
      )}
    </div>
  );
};
