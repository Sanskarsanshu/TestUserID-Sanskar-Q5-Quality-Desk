import crypto from 'crypto';
import { Db } from '../../db/connection';
import { LotRow } from '../../types';

export interface DispatchDecision {
  lot_id: string;
  decision: 'ALLOW' | 'DENY';
  reason: string;
  checked_at: string;
  quantity?: number;
  part_number?: string;
  release_id?: string;
  latency_ms?: number;
}

/**
 * Fail-closed dispatch authorization engine.
 * Guarantees DENY for unknown lots, quarantined lots, unreleased lots,
 * missing/invalid Quality Head release records, incomplete containment,
 * post-containment child lots, lineage/conservation anomalies, or ANY DB error.
 */
export function evaluateDispatchEligibility(
  db: Db,
  lotId: string,
  checkedByType: 'DISPATCH_SCANNER' | 'INTERNAL_USER',
  actorId: string | null = null
): { statusCode: number; payload: DispatchDecision } {
  const startHr = process.hrtime.bigint();
  const checkedAt = new Date().toISOString();

  const finish = (
    statusCode: number,
    decision: 'ALLOW' | 'DENY',
    reason: string,
    extra: Partial<DispatchDecision> = {},
    skipLog = false
  ): { statusCode: number; payload: DispatchDecision } => {
    const latencyMs = Number(process.hrtime.bigint() - startHr) / 1_000_000;
    const roundedLatency = Math.round(latencyMs * 1000) / 1000;

    if (!skipLog) {
      try {
        db.prepare(`
          INSERT INTO dispatch_records (
            dispatch_id, lot_id, decision, reason, checked_by_type, actor_id, checked_at, latency_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          `DSP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          lotId,
          decision,
          reason,
          checkedByType,
          actorId,
          checkedAt,
          roundedLatency
        );
      } catch {
        // If database logging fails during an ALLOW, fail closed!
        if (decision === 'ALLOW') {
          return {
            statusCode: 503,
            payload: {
              lot_id: lotId,
              decision: 'DENY',
              reason: 'Database error while recording dispatch authorization; failing closed',
              checked_at: checkedAt,
              latency_ms: roundedLatency,
            },
          };
        }
      }
    }

    return {
      statusCode,
      payload: {
        lot_id: lotId,
        decision,
        reason,
        checked_at: checkedAt,
        latency_ms: roundedLatency,
        ...extra,
      },
    };
  };

  try {
    if (!lotId || lotId.trim().length === 0) {
      return finish(200, 'DENY', 'Invalid lot ID');
    }

    // 1. Fast indexed primary-key lookup
    const lot = db
      .prepare('SELECT * FROM lots WHERE lot_id = ?')
      .get(lotId.trim()) as LotRow | undefined;

    if (!lot) {
      return finish(200, 'DENY', `Unknown lot: ${lotId}`);
    }

    // 2. Active quarantine check on the lot itself
    if (lot.status === 'QUARANTINED' || lot.inventory_bucket === 'QUARANTINED' || lot.active_containment_id !== null) {
      return finish(200, 'DENY', 'Lot is under active quarantine');
    }

    // 3. Available quantity balance check
    if (!Number.isInteger(lot.available_quantity) || lot.available_quantity <= 0) {
      return finish(200, 'DENY', `Lot has no dispatchable inventory balance (available: ${lot.available_quantity})`);
    }

    // 4. Verified & released bucket/status check (splitting alone NEVER counts as released!)
    if (lot.inventory_bucket !== 'RELEASED' || lot.status !== 'RELEASED') {
      return finish(
        200,
        'DENY',
        `Lot is not explicitly released good inventory (status: ${lot.status}, bucket: ${lot.inventory_bucket})`
      );
    }

    // 5. Verify explicit immutable Quality Head release record
    const releaseRecord = db
      .prepare(`
        SELECT rr.release_id, rr.release_type, rr.containment_id, rr.released_quantity,
               rr.decision, rr.packed_verified, rr.approved_at, u.role AS approver_role
        FROM release_records rr
        JOIN users u ON u.id = rr.approved_by
        WHERE rr.lot_id = ? AND rr.decision = 'APPROVED'
        ORDER BY rr.approved_at DESC
        LIMIT 1
      `)
      .get(lot.lot_id) as
      | {
          release_id: string;
          release_type: string;
          containment_id: string | null;
          released_quantity: number;
          decision: string;
          packed_verified: number;
          approved_at: string;
          approver_role: string;
        }
      | undefined;

    if (!releaseRecord) {
      return finish(200, 'DENY', 'Missing explicit quality release record');
    }

    if (releaseRecord.approver_role !== 'quality_head') {
      return finish(200, 'DENY', 'Release record was not approved by Quality Head');
    }

    if (releaseRecord.released_quantity < lot.available_quantity) {
      return finish(200, 'DENY', 'Ambiguous release quantity: released quantity does not cover available inventory');
    }

    // If this was a containment release, verify that containment event is actually CLOSED
    if (releaseRecord.containment_id) {
      const ce = db
        .prepare('SELECT status FROM containment_events WHERE containment_id = ?')
        .get(releaseRecord.containment_id) as { status: string } | undefined;
      if (!ce || ce.status !== 'CLOSED') {
        return finish(200, 'DENY', 'Associated containment event is not closed');
      }
    }

    // 6. Check if lot itself is listed in ANY unresolved containment event
    const selfUnresolved = db
      .prepare(`
        SELECT ce.containment_id, ce.status
        FROM containment_affected_lots cal
        JOIN containment_events ce ON ce.containment_id = cal.containment_id
        WHERE cal.lot_id = ? AND ce.status != 'CLOSED'
        LIMIT 1
      `)
      .get(lot.lot_id) as { containment_id: string; status: string } | undefined;

    if (selfUnresolved) {
      return finish(
        200,
        'DENY',
        `Lot is blocked by unresolved containment event ${selfUnresolved.containment_id} (${selfUnresolved.status})`
      );
    }

    // 7. Root-lot quantity conservation sanity check (fast indexed query on root_lot_id)
    const rootLot = db
      .prepare('SELECT lot_id, original_quantity FROM lots WHERE lot_id = ?')
      .get(lot.root_lot_id) as { lot_id: string; original_quantity: number } | undefined;

    if (!rootLot) {
      return finish(200, 'DENY', 'Invalid genealogy: missing root lot');
    }

    const totalFamily = db
      .prepare('SELECT COALESCE(SUM(available_quantity), 0) AS total FROM lots WHERE root_lot_id = ?')
      .get(lot.root_lot_id) as { total: number };

    if (totalFamily.total !== rootLot.original_quantity) {
      return finish(200, 'DENY', 'Ambiguous inventory state: root lot quantity conservation mismatch');
    }

    // 8. Walk ancestry up to root_lot_id to enforce quarantine propagation & 40/60 pre-release exception
    const visited = new Set<string>([lot.lot_id]);
    let currentParentId = lot.parent_lot_id;
    let reachedRoot = lot.lot_id === lot.root_lot_id;
    let depth = 0;

    const releaseApprovedMs = Date.parse(releaseRecord.approved_at);
    const lotCreatedMs = Date.parse(lot.created_at);
    if (!Number.isFinite(releaseApprovedMs) || !Number.isFinite(lotCreatedMs)) {
      return finish(200, 'DENY', 'Ambiguous release or lot creation timestamp');
    }

    const getParentStmt = db.prepare('SELECT lot_id, parent_lot_id, root_lot_id FROM lots WHERE lot_id = ?');
    const getUnresolvedContainmentsStmt = db.prepare(`
      SELECT DISTINCT ce.containment_id, ce.triggered_at, ce.status
      FROM containment_events ce
      LEFT JOIN containment_affected_lots cal ON cal.containment_id = ce.containment_id
      WHERE (ce.trigger_lot_id = ? OR cal.lot_id = ?)
        AND ce.status != 'CLOSED'
    `);

    while (currentParentId !== null) {
      if (visited.has(currentParentId) || depth > 50) {
        return finish(200, 'DENY', 'Invalid lineage: cycle or excessive depth detected');
      }
      visited.add(currentParentId);
      depth++;

      const ancestor = getParentStmt.get(currentParentId) as
        | { lot_id: string; parent_lot_id: string | null; root_lot_id: string }
        | undefined;

      if (!ancestor) {
        return finish(200, 'DENY', `Invalid lineage: missing ancestor lot ${currentParentId}`);
      }
      if (ancestor.root_lot_id !== lot.root_lot_id) {
        return finish(200, 'DENY', 'Invalid lineage: inconsistent root_lot_id across ancestry');
      }

      const ancestorContainments = getUnresolvedContainmentsStmt.all(
        ancestor.lot_id,
        ancestor.lot_id
      ) as Array<{ containment_id: string; triggered_at: string; status: string }>;

      for (const c of ancestorContainments) {
        const triggeredMs = Date.parse(c.triggered_at);
        if (!Number.isFinite(triggeredMs)) {
          return finish(200, 'DENY', `Ambiguous containment timestamp on ${c.containment_id}`);
        }

        // Pre-quarantine 40/60 exception ONLY holds when:
        // - Child lot existed strictly BEFORE containment trigger
        // - Quality Head release occurred strictly BEFORE containment trigger
        // - Inventory was explicitly packed & verified
        const qualifiesForPreContainmentException =
          releaseRecord.packed_verified === 1 &&
          lotCreatedMs < triggeredMs &&
          releaseApprovedMs < triggeredMs;

        if (!qualifiesForPreContainmentException) {
          return finish(
            200,
            'DENY',
            `Blocked by unresolved ancestor containment ${c.containment_id} (lot was not released and packed before containment trigger)`
          );
        }
      }

      if (ancestor.lot_id === lot.root_lot_id) {
        reachedRoot = true;
      }
      currentParentId = ancestor.parent_lot_id;
    }

    if (!reachedRoot) {
      return finish(200, 'DENY', 'Invalid lineage: ancestry chain does not terminate at root lot');
    }

    return finish(200, 'ALLOW', 'Verified good inventory with valid Quality Head release', {
      quantity: lot.available_quantity,
      part_number: lot.part_number,
      release_id: releaseRecord.release_id,
    });
  } catch {
    // Fail-closed: NEVER return ALLOW on database or unexpected runtime error
    return finish(
      503,
      'DENY',
      'System unavailable: database or internal error during dispatch verification (fail-closed)',
      {},
      true
    );
  }
}
