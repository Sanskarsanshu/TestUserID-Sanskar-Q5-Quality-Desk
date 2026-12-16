import crypto from 'crypto';
import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, ContainmentStatus, LotRow } from '../../types';
import { recordAudit } from '../audit/audit.service';
import {
  assertRootConservation,
  getRootInventorySummary,
  nextChildLotId,
  recordLotMovement,
} from '../inventory/inventory.service';

export interface TriggerContainmentInput {
  triggerLotId: string;
  triggerType: 'CONSECUTIVE_SCRAP' | 'FAILED_FINAL_INSPECTION' | 'MANUAL';
  triggerReason: string;
  triggerInspectionIds: string[];
  actor: AuthUser;
  triggeredAt?: string;
}

/**
 * Collects lotId and all its descendant lots in BFS order.
 */
function collectSubtreeLots(db: Db, rootOfSubtree: string): LotRow[] {
  const result: LotRow[] = [];
  const queue: string[] = [rootOfSubtree];
  const visited = new Set<string>();

  const getLot = db.prepare('SELECT * FROM lots WHERE lot_id = ?');
  const getChildren = db.prepare('SELECT lot_id FROM lots WHERE parent_lot_id = ?');

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    const lot = getLot.get(id) as LotRow | undefined;
    if (!lot) continue;
    result.push(lot);

    const children = getChildren.all(id) as Array<{ lot_id: string }>;
    for (const c of children) {
      queue.push(c.lot_id);
    }
  }
  return result;
}

/**
 * Must be called inside an active BEGIN IMMEDIATE transaction (or wrapped in one).
 * Quarantines triggerLot and all unreleased descendants while preserving
 * child lots that were explicitly verified, released, and packed BEFORE triggeredAt.
 */
export function triggerContainmentInTx(db: Db, input: TriggerContainmentInput) {
  const triggerLot = db
    .prepare('SELECT * FROM lots WHERE lot_id = ?')
    .get(input.triggerLotId) as LotRow | undefined;

  if (!triggerLot) {
    throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${input.triggerLotId} not found`);
  }

  let triggeredAt = input.triggeredAt ?? new Date().toISOString();
  if (!input.triggeredAt) {
    const latestRel = db
      .prepare('SELECT MAX(approved_at) AS max_at FROM release_records WHERE root_lot_id = ?')
      .get(triggerLot.root_lot_id) as { max_at: string | null };
    const latestCreated = db
      .prepare('SELECT MAX(created_at) AS max_at FROM lots WHERE root_lot_id = ?')
      .get(triggerLot.root_lot_id) as { max_at: string | null };
    const nowMs = Date.parse(triggeredAt);
    const maxPriorMs = Math.max(
      latestRel?.max_at ? Date.parse(latestRel.max_at) : 0,
      latestCreated?.max_at ? Date.parse(latestCreated.max_at) : 0
    );
    if (maxPriorMs >= nowMs) {
      triggeredAt = new Date(maxPriorMs + 1).toISOString();
    }
  }
  const triggerTimeMs = Date.parse(triggeredAt);
  const containmentId = `CONT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const subtree = collectSubtreeLots(db, triggerLot.lot_id);
  const affectedLots: LotRow[] = [];
  const exemptReleasedLots: string[] = [];

  const findPriorRelease = db.prepare(`
    SELECT rr.release_id, rr.approved_at, rr.packed_verified, u.role
    FROM release_records rr
    JOIN users u ON u.id = rr.approved_by
    WHERE rr.lot_id = ? AND rr.decision = 'APPROVED'
    ORDER BY rr.approved_at DESC
    LIMIT 1
  `);

  for (const lot of subtree) {
    if (lot.available_quantity <= 0) continue;
    if (lot.inventory_bucket === 'SCRAP' || lot.status === 'SCRAPPED') continue;

    // 40/60 protection policy:
    // Child lots explicitly verified, released by Quality Head, and packed strictly BEFORE triggeredAt remain dispatch-eligible.
    if (lot.lot_id !== triggerLot.lot_id && lot.inventory_bucket === 'RELEASED' && lot.status === 'RELEASED') {
      const rel = findPriorRelease.get(lot.lot_id) as
        | { release_id: string; approved_at: string; packed_verified: number; role: string }
        | undefined;
      if (
        rel &&
        rel.role === 'quality_head' &&
        rel.packed_verified === 1 &&
        Date.parse(rel.approved_at) < triggerTimeMs &&
        Date.parse(lot.created_at) < triggerTimeMs
      ) {
        exemptReleasedLots.push(lot.lot_id);
        continue;
      }
    }

    affectedLots.push(lot);
  }

  const totalAffectedQty = affectedLots.reduce((acc, l) => acc + l.available_quantity, 0);

  db.prepare(`
    INSERT INTO containment_events (
      containment_id, root_lot_id, trigger_lot_id, trigger_type, trigger_reason,
      status, affected_quantity, sorted_good_quantity, sorted_rework_quantity, sorted_scrap_quantity,
      triggered_by, triggered_at
    ) VALUES (?, ?, ?, ?, ?, 'OPEN', ?, 0, 0, 0, ?, ?)
  `).run(
    containmentId,
    triggerLot.root_lot_id,
    triggerLot.lot_id,
    input.triggerType,
    input.triggerReason,
    totalAffectedQty,
    input.actor.id,
    triggeredAt
  );

  const insertTriggerInsp = db.prepare(`
    INSERT OR IGNORE INTO containment_trigger_inspections (containment_id, inspection_id)
    VALUES (?, ?)
  `);
  for (const inspId of input.triggerInspectionIds) {
    insertTriggerInsp.run(containmentId, inspId);
  }

  const insertAffected = db.prepare(`
    INSERT INTO containment_affected_lots (
      id, containment_id, lot_id, affected_quantity, previous_bucket, previous_status, status
    ) VALUES (?, ?, ?, ?, ?, ?, 'QUARANTINED')
  `);

  const quarantineLotStmt = db.prepare(`
    UPDATE lots
    SET inventory_bucket = 'QUARANTINED', status = 'QUARANTINED', active_containment_id = ?, updated_at = ?
    WHERE lot_id = ?
  `);

  for (const lot of affectedLots) {
    insertAffected.run(
      `CAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      containmentId,
      lot.lot_id,
      lot.available_quantity,
      lot.inventory_bucket,
      lot.status
    );
    quarantineLotStmt.run(containmentId, triggeredAt, lot.lot_id);

    recordLotMovement(db, {
      rootLotId: lot.root_lot_id,
      fromLotId: lot.lot_id,
      toLotId: lot.lot_id,
      quantity: lot.available_quantity,
      movementType: 'AUTO_QUARANTINE',
      fromBucket: lot.inventory_bucket,
      toBucket: 'QUARANTINED',
      actorId: input.actor.id,
      referenceId: containmentId,
      notes: input.triggerReason,
      timestamp: triggeredAt,
    });
  }

  assertRootConservation(db, triggerLot.root_lot_id);

  recordAudit(db, {
    actor: input.actor,
    action: 'CONTAINMENT_TRIGGERED',
    entityType: 'containment',
    entityId: containmentId,
    reason: input.triggerReason,
    metadata: {
      trigger_lot_id: triggerLot.lot_id,
      trigger_type: input.triggerType,
      trigger_inspection_ids: input.triggerInspectionIds,
      affected_lots: affectedLots.map((l) => ({ lot_id: l.lot_id, quantity: l.available_quantity })),
      exempt_previously_released_lots: exemptReleasedLots,
      total_affected_quantity: totalAffectedQty,
    },
    timestamp: triggeredAt,
  });

  return {
    containment_id: containmentId,
    trigger_lot_id: triggerLot.lot_id,
    trigger_type: input.triggerType,
    affected_quantity: totalAffectedQty,
    affected_lots: affectedLots.map((l) => l.lot_id),
    exempt_released_lots: exemptReleasedLots,
    triggered_at: triggeredAt,
  };
}

export interface ContainmentEventRow {
  containment_id: string;
  root_lot_id: string;
  trigger_lot_id: string;
  trigger_type: string;
  trigger_reason: string;
  status: ContainmentStatus;
  affected_quantity: number;
  sorted_good_quantity: number;
  sorted_rework_quantity: number;
  sorted_scrap_quantity: number;
  triggered_by: string | null;
  triggered_at: string;
  approved_by: string | null;
  approved_at: string | null;
  approval_notes: string | null;
}

export function listContainmentEvents(db: Db, statusFilter?: string) {
  const events = (
    statusFilter
      ? db
          .prepare('SELECT * FROM containment_events WHERE status = ? ORDER BY triggered_at DESC')
          .all(statusFilter)
      : db.prepare('SELECT * FROM containment_events ORDER BY triggered_at DESC').all()
  ) as ContainmentEventRow[];

  return events.map((ev) => enrichContainmentEvent(db, ev));
}

export function getContainmentEventById(db: Db, containmentId: string) {
  const ev = db
    .prepare('SELECT * FROM containment_events WHERE containment_id = ?')
    .get(containmentId) as ContainmentEventRow | undefined;

  if (!ev) {
    throw new AppError(404, 'CONTAINMENT_NOT_FOUND', `Containment event ${containmentId} not found`);
  }
  return enrichContainmentEvent(db, ev);
}

function enrichContainmentEvent(db: Db, ev: ContainmentEventRow) {
  const containmentId = ev.containment_id;
  const triggerInspections = db
    .prepare(
      `SELECT i.inspection_id, i.lot_id, i.sample_number, i.raw_measurement_text, i.classification, i.inspected_at
       FROM containment_trigger_inspections cti
       JOIN inspections i ON i.inspection_id = cti.inspection_id
       WHERE cti.containment_id = ?`
    )
    .all(containmentId);

  const affectedLots = db
    .prepare(
      `SELECT cal.*, l.part_number, l.machine_id, l.available_quantity AS current_available_quantity, l.status AS current_lot_status
       FROM containment_affected_lots cal
       JOIN lots l ON l.lot_id = cal.lot_id
       WHERE cal.containment_id = ?`
    )
    .all(containmentId);

  const dispositions = db
    .prepare(
      `SELECT cd.*, u.display_name AS sorted_by_name
       FROM containment_dispositions cd
       JOIN users u ON u.id = cd.sorted_by
       WHERE cd.containment_id = ?
       ORDER BY cd.sorted_at ASC`
    )
    .all(containmentId);

  const totalSorted =
    Number(ev.sorted_good_quantity) +
    Number(ev.sorted_rework_quantity) +
    Number(ev.sorted_scrap_quantity);

  return {
    ...ev,
    total_sorted_quantity: totalSorted,
    remaining_to_sort: Math.max(0, Number(ev.affected_quantity) - totalSorted),
    trigger_inspections: triggerInspections,
    affected_lots: affectedLots,
    dispositions,
  };
}

export interface RecordContainmentSortInput {
  lotId: string;
  containmentId?: string;
  goodQuantity: number;
  reworkQuantity: number;
  scrapQuantity: number;
  notes?: string;
  actor: AuthUser;
}

export function recordContainmentSort(db: Db, input: RecordContainmentSortInput) {
  const { lotId, goodQuantity, reworkQuantity, scrapQuantity, notes, actor } = input;

  if (
    !Number.isInteger(goodQuantity) ||
    !Number.isInteger(reworkQuantity) ||
    !Number.isInteger(scrapQuantity) ||
    goodQuantity < 0 ||
    reworkQuantity < 0 ||
    scrapQuantity < 0
  ) {
    throw new AppError(400, 'INVALID_SORT_QUANTITY', 'Sort quantities must be non-negative integers');
  }

  const batchTotal = goodQuantity + reworkQuantity + scrapQuantity;
  if (batchTotal <= 0) {
    throw new AppError(400, 'INVALID_SORT_QUANTITY', 'Total sorted quantity must be greater than zero');
  }

  const tx = db.transaction(() => {
    const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lotId) as LotRow | undefined;
    if (!lot) {
      throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${lotId} not found`);
    }

    const containmentId = input.containmentId ?? lot.active_containment_id;
    if (!containmentId) {
      throw new AppError(409, 'NO_ACTIVE_CONTAINMENT', `Lot ${lotId} has no active containment event`);
    }

    const ev = db
      .prepare('SELECT * FROM containment_events WHERE containment_id = ?')
      .get(containmentId) as
      | {
          containment_id: string;
          status: ContainmentStatus;
          affected_quantity: number;
          sorted_good_quantity: number;
          sorted_rework_quantity: number;
          sorted_scrap_quantity: number;
        }
      | undefined;

    if (!ev) {
      throw new AppError(404, 'CONTAINMENT_NOT_FOUND', `Containment event ${containmentId} not found`);
    }

    if (ev.status === 'CLOSED') {
      throw new AppError(409, 'CONTAINMENT_ALREADY_CLOSED', `Containment ${containmentId} is already closed`);
    }

    // Verify lot belongs to this containment event
    const affectedRow = db
      .prepare('SELECT * FROM containment_affected_lots WHERE containment_id = ? AND lot_id = ?')
      .get(containmentId, lotId) as { affected_quantity: number } | undefined;

    if (!affectedRow) {
      throw new AppError(
        400,
        'LOT_NOT_IN_CONTAINMENT',
        `Lot ${lotId} is not an affected lot of containment ${containmentId}`
      );
    }

    // Check per-lot already sorted quantity to prevent over-sorting this specific lot
    const lotSortedRow = db
      .prepare(
        `SELECT COALESCE(SUM(good_quantity + rework_quantity + scrap_quantity), 0) AS sorted
         FROM containment_dispositions WHERE containment_id = ? AND lot_id = ?`
      )
      .get(containmentId, lotId) as { sorted: number };

    if (lotSortedRow.sorted + batchTotal > affectedRow.affected_quantity) {
      throw new AppError(
        400,
        'SORT_QUANTITY_EXCEEDS_AFFECTED',
        `Sorted total (${lotSortedRow.sorted + batchTotal}) exceeds affected quantity (${affectedRow.affected_quantity}) for lot ${lotId}`
      );
    }

    const newGood = ev.sorted_good_quantity + goodQuantity;
    const newRework = ev.sorted_rework_quantity + reworkQuantity;
    const newScrap = ev.sorted_scrap_quantity + scrapQuantity;
    const newTotalSorted = newGood + newRework + newScrap;

    if (newTotalSorted > ev.affected_quantity) {
      throw new AppError(
        400,
        'SORT_QUANTITY_EXCEEDS_CONTAINMENT',
        `Cumulative sorted quantity (${newTotalSorted}) exceeds total containment affected quantity (${ev.affected_quantity})`
      );
    }

    const now = new Date().toISOString();
    const dispositionId = `DISP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    db.prepare(`
      INSERT INTO containment_dispositions (
        disposition_id, containment_id, lot_id, good_quantity, rework_quantity, scrap_quantity,
        sorted_by, notes, sorted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(dispositionId, containmentId, lotId, goodQuantity, reworkQuantity, scrapQuantity, actor.id, notes ?? null, now);

    const nextStatus: ContainmentStatus =
      newTotalSorted === ev.affected_quantity ? 'PENDING_APPROVAL' : 'SORTING';

    db.prepare(`
      UPDATE containment_events
      SET sorted_good_quantity = ?, sorted_rework_quantity = ?, sorted_scrap_quantity = ?, status = ?
      WHERE containment_id = ?
    `).run(newGood, newRework, newScrap, nextStatus, containmentId);

    recordAudit(db, {
      actor,
      action: 'CONTAINMENT_SORT_RECORDED',
      entityType: 'containment',
      entityId: containmentId,
      reason: notes ?? `Recorded containment sort batch of ${batchTotal} parts on ${lotId}`,
      metadata: {
        disposition_id: dispositionId,
        lot_id: lotId,
        good_quantity: goodQuantity,
        rework_quantity: reworkQuantity,
        scrap_quantity: scrapQuantity,
        cumulative_sorted: newTotalSorted,
        affected_quantity: ev.affected_quantity,
        new_status: nextStatus,
      },
      timestamp: now,
    });

    return getContainmentEventById(db, containmentId);
  }).immediate;

  return tx();
}

export interface ReleaseLotInput {
  lotId: string;
  notes?: string;
  packedVerified?: boolean;
  actor: AuthUser;
}

/**
 * Quality Head ONLY (enforced both in middleware and here):
 * 1) Standard pre-quarantine release of verified GOOD inventory (enables 40/60 scenario)
 * 2) Post-containment release after 100% containment sort completion
 */
export function releaseLot(db: Db, input: ReleaseLotInput) {
  const { lotId, notes, actor } = input;
  const packedVerified = input.packedVerified !== false;

  if (actor.role !== 'quality_head') {
    throw new AppError(403, 'FORBIDDEN', 'Only Quality Head can approve lot releases');
  }

  const tx = db.transaction(() => {
    const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lotId) as LotRow | undefined;
    if (!lot) {
      throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${lotId} not found`);
    }

    const now = new Date().toISOString();

    // Case A: Post-containment release (lot is under active containment)
    if (lot.active_containment_id || lot.status === 'QUARANTINED' || lot.inventory_bucket === 'QUARANTINED') {
      const containmentId = lot.active_containment_id;
      if (!containmentId) {
        throw new AppError(
          409,
          'MISSING_CONTAINMENT_EVENT',
          `Lot ${lotId} is quarantined without an associated containment event`
        );
      }

      const ev = db
        .prepare('SELECT * FROM containment_events WHERE containment_id = ?')
        .get(containmentId) as
        | {
            containment_id: string;
            root_lot_id: string;
            status: ContainmentStatus;
            affected_quantity: number;
            sorted_good_quantity: number;
            sorted_rework_quantity: number;
            sorted_scrap_quantity: number;
          }
        | undefined;

      if (!ev) {
        throw new AppError(404, 'CONTAINMENT_NOT_FOUND', `Containment ${containmentId} not found`);
      }

      if (ev.status === 'CLOSED') {
        throw new AppError(409, 'CONTAINMENT_ALREADY_CLOSED', `Containment ${containmentId} is already closed`);
      }

      const totalSorted =
        ev.sorted_good_quantity + ev.sorted_rework_quantity + ev.sorted_scrap_quantity;
      if (totalSorted !== ev.affected_quantity || ev.status !== 'PENDING_APPROVAL') {
        throw new AppError(
          409,
          'INCOMPLETE_CONTAINMENT_SORT',
          `Cannot release: 100% containment sort is incomplete (${totalSorted}/${ev.affected_quantity} parts accounted for).`
        );
      }

      const affectedRows = db
        .prepare('SELECT * FROM containment_affected_lots WHERE containment_id = ?')
        .all(containmentId) as Array<{ lot_id: string; affected_quantity: number }>;

      // Verify every affected lot's dispositions sum to its exact affected quantity
      for (const ar of affectedRows) {
        const sumRow = db
          .prepare(
            `SELECT
               COALESCE(SUM(good_quantity), 0) AS g,
               COALESCE(SUM(rework_quantity), 0) AS r,
               COALESCE(SUM(scrap_quantity), 0) AS s
             FROM containment_dispositions
             WHERE containment_id = ? AND lot_id = ?`
          )
          .get(containmentId, ar.lot_id) as { g: number; r: number; s: number };

        if (sumRow.g + sumRow.r + sumRow.s !== ar.affected_quantity) {
          throw new AppError(
            409,
            'INCOMPLETE_CONTAINMENT_SORT',
            `Lot ${ar.lot_id} has incomplete sort reconciliation (${sumRow.g + sumRow.r + sumRow.s}/${ar.affected_quantity})`
          );
        }
      }

      const releaseRecordsCreated: Array<Record<string, unknown>> = [];
      const createdChildLots: LotRow[] = [];

      const insertChild = db.prepare(`
        INSERT INTO lots (
          lot_id, root_lot_id, parent_lot_id, part_number, machine_id,
          original_quantity, available_quantity, inventory_bucket, status,
          rework_cycle_count, active_containment_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `);

      for (const ar of affectedRows) {
        const affLot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(ar.lot_id) as LotRow;
        const sumRow = db
          .prepare(
            `SELECT
               COALESCE(SUM(good_quantity), 0) AS g,
               COALESCE(SUM(rework_quantity), 0) AS r,
               COALESCE(SUM(scrap_quantity), 0) AS s
             FROM containment_dispositions
             WHERE containment_id = ? AND lot_id = ?`
          )
          .get(containmentId, ar.lot_id) as { g: number; r: number; s: number };

        // If 100% good and zero rework/scrap -> release the lot itself directly
        if (sumRow.g === affLot.available_quantity && sumRow.r === 0 && sumRow.s === 0) {
          db.prepare(`
            UPDATE lots
            SET inventory_bucket = 'RELEASED', status = 'RELEASED', active_containment_id = NULL, updated_at = ?
            WHERE lot_id = ?
          `).run(now, affLot.lot_id);

          const releaseId = `REL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          db.prepare(`
            INSERT INTO release_records (
              release_id, lot_id, root_lot_id, release_type, containment_id,
              released_quantity, decision, packed_verified, approved_by, approved_at, notes
            ) VALUES (?, ?, ?, 'CONTAINMENT_RELEASE', ?, ?, 'APPROVED', ?, ?, ?, ?)
          `).run(
            releaseId,
            affLot.lot_id,
            affLot.root_lot_id,
            containmentId,
            sumRow.g,
            packedVerified ? 1 : 0,
            actor.id,
            now,
            notes ?? 'Approved post-containment 100% sort release'
          );

          recordLotMovement(db, {
            rootLotId: affLot.root_lot_id,
            fromLotId: affLot.lot_id,
            toLotId: affLot.lot_id,
            quantity: sumRow.g,
            movementType: 'CONTAINMENT_RELEASE',
            fromBucket: 'QUARANTINED',
            toBucket: 'RELEASED',
            actorId: actor.id,
            referenceId: releaseId,
            notes,
            timestamp: now,
          });

          releaseRecordsCreated.push({
            release_id: releaseId,
            lot_id: affLot.lot_id,
            released_quantity: sumRow.g,
          });
        } else {
          // Mixed disposition (or 100% scrap/rework): create traceable child lots and zero out quarantined container
          if (sumRow.g > 0) {
            const gdId = nextChildLotId(db, affLot.lot_id, 'GD');
            insertChild.run(
              gdId,
              affLot.root_lot_id,
              affLot.lot_id,
              affLot.part_number,
              affLot.machine_id,
              sumRow.g,
              sumRow.g,
              'RELEASED',
              'RELEASED',
              affLot.rework_cycle_count,
              now,
              now
            );

            const releaseId = `REL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
            db.prepare(`
              INSERT INTO release_records (
                release_id, lot_id, root_lot_id, release_type, containment_id,
                released_quantity, decision, packed_verified, approved_by, approved_at, notes
              ) VALUES (?, ?, ?, 'CONTAINMENT_RELEASE', ?, ?, 'APPROVED', ?, ?, ?, ?)
            `).run(
              releaseId,
              gdId,
              affLot.root_lot_id,
              containmentId,
              sumRow.g,
              packedVerified ? 1 : 0,
              actor.id,
              now,
              notes ?? 'Approved good inventory from 100% containment sort'
            );

            recordLotMovement(db, {
              rootLotId: affLot.root_lot_id,
              fromLotId: affLot.lot_id,
              toLotId: gdId,
              quantity: sumRow.g,
              movementType: 'CONTAINMENT_SORT_GOOD_RELEASE',
              fromBucket: 'QUARANTINED',
              toBucket: 'RELEASED',
              actorId: actor.id,
              referenceId: releaseId,
              notes,
              timestamp: now,
            });

            releaseRecordsCreated.push({
              release_id: releaseId,
              lot_id: gdId,
              released_quantity: sumRow.g,
            });
            createdChildLots.push(db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(gdId) as LotRow);
          }

          let forcedScrapFromRework = 0;
          if (sumRow.r > 0) {
            if (affLot.rework_cycle_count >= 2) {
              forcedScrapFromRework = sumRow.r;
            } else {
              const rwId = nextChildLotId(db, affLot.lot_id, 'RW');
              const nextCycle = affLot.rework_cycle_count + 1;
              insertChild.run(
                rwId,
                affLot.root_lot_id,
                affLot.lot_id,
                affLot.part_number,
                affLot.machine_id,
                sumRow.r,
                sumRow.r,
                'REWORK',
                'IN_REWORK',
                nextCycle,
                now,
                now
              );
              const cycleId = `RWK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
              db.prepare(`
                INSERT INTO rework_cycles (
                  cycle_id, lot_id, root_lot_id, source_lot_id, cycle_number,
                  quantity, status, created_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?)
              `).run(cycleId, rwId, affLot.root_lot_id, affLot.lot_id, nextCycle, sumRow.r, actor.id, now);

              recordLotMovement(db, {
                rootLotId: affLot.root_lot_id,
                fromLotId: affLot.lot_id,
                toLotId: rwId,
                quantity: sumRow.r,
                movementType: 'CONTAINMENT_SORT_REWORK',
                fromBucket: 'QUARANTINED',
                toBucket: 'REWORK',
                actorId: actor.id,
                referenceId: containmentId,
                notes,
                timestamp: now,
              });
              createdChildLots.push(db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(rwId) as LotRow);
            }
          }

          const totalScrap = sumRow.s + forcedScrapFromRework;
          if (totalScrap > 0) {
            const scId = nextChildLotId(db, affLot.lot_id, 'SC');
            insertChild.run(
              scId,
              affLot.root_lot_id,
              affLot.lot_id,
              affLot.part_number,
              affLot.machine_id,
              totalScrap,
              totalScrap,
              'SCRAP',
              'SCRAPPED',
              affLot.rework_cycle_count,
              now,
              now
            );
            recordLotMovement(db, {
              rootLotId: affLot.root_lot_id,
              fromLotId: affLot.lot_id,
              toLotId: scId,
              quantity: totalScrap,
              movementType: 'CONTAINMENT_SORT_SCRAP',
              fromBucket: 'QUARANTINED',
              toBucket: 'SCRAP',
              actorId: actor.id,
              referenceId: containmentId,
              notes: forcedScrapFromRework > 0 ? 'Includes parts forced to scrap due to max rework cycles' : notes,
              timestamp: now,
            });
            createdChildLots.push(db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(scId) as LotRow);
          }

          db.prepare(`
            UPDATE lots
            SET available_quantity = 0, status = 'CONTAINMENT_RESOLVED', active_containment_id = NULL, updated_at = ?
            WHERE lot_id = ?
          `).run(now, affLot.lot_id);
        }

        db.prepare(`
          UPDATE containment_affected_lots SET status = 'RESOLVED' WHERE containment_id = ? AND lot_id = ?
        `).run(containmentId, affLot.lot_id);
      }

      db.prepare(`
        UPDATE containment_events
        SET status = 'CLOSED', approved_by = ?, approved_at = ?, approval_notes = ?
        WHERE containment_id = ?
      `).run(actor.id, now, notes ?? '100% containment sort approved by Quality Head', containmentId);

      assertRootConservation(db, ev.root_lot_id);

      recordAudit(db, {
        actor,
        action: 'CONTAINMENT_RELEASE_APPROVED',
        entityType: 'containment',
        entityId: containmentId,
        reason: notes ?? 'Quality Head approved 100% containment sort and release',
        metadata: {
          releases: releaseRecordsCreated,
          created_children: createdChildLots.map((c) => c.lot_id),
        },
        timestamp: now,
      });

      return {
        release_type: 'CONTAINMENT_RELEASE',
        containment: getContainmentEventById(db, containmentId),
        releases: releaseRecordsCreated,
        created_children: createdChildLots,
        inventory: getRootInventorySummary(db, ev.root_lot_id),
      };
    }

    // Case B: Standard pre-quarantine release of verified GOOD lot
    if (lot.available_quantity <= 0) {
      throw new AppError(409, 'NO_AVAILABLE_QUANTITY', `Lot ${lotId} has zero available quantity to release`);
    }

    if (lot.inventory_bucket === 'RELEASED' && lot.status === 'RELEASED') {
      throw new AppError(409, 'ALREADY_RELEASED', `Lot ${lotId} is already released`);
    }

    if (lot.inventory_bucket !== 'GOOD' || lot.status !== 'VERIFIED_GOOD') {
      throw new AppError(
        409,
        'LOT_NOT_VERIFIED_GOOD',
        `Lot ${lotId} must be in VERIFIED_GOOD status before standard release (current: ${lot.status})`
      );
    }

    // Verify no ancestor has an unresolved containment event!
    // Post-containment child lots CANNOT bypass an earlier unresolved containment event.
    let ancestorId: string | null = lot.parent_lot_id;
    let depth = 0;
    while (ancestorId && depth < 50) {
      const unresolved = db
        .prepare(
          `SELECT ce.containment_id
           FROM containment_events ce
           JOIN containment_affected_lots cal ON cal.containment_id = ce.containment_id
           WHERE cal.lot_id = ? AND ce.status != 'CLOSED'
           LIMIT 1`
        )
        .get(ancestorId) as { containment_id: string } | undefined;

      if (unresolved) {
        throw new AppError(
          409,
          'ANCESTOR_CONTAINMENT_ACTIVE',
          `Cannot release lot ${lotId}: ancestor ${ancestorId} has unresolved containment event ${unresolved.containment_id}`
        );
      }

      const anc = db
        .prepare('SELECT parent_lot_id FROM lots WHERE lot_id = ?')
        .get(ancestorId) as { parent_lot_id: string | null } | undefined;
      ancestorId = anc?.parent_lot_id ?? null;
      depth++;
    }

    const releaseId = `REL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    db.prepare(`
      INSERT INTO release_records (
        release_id, lot_id, root_lot_id, release_type, containment_id,
        released_quantity, decision, packed_verified, approved_by, approved_at, notes
      ) VALUES (?, ?, ?, 'STANDARD_RELEASE', NULL, ?, 'APPROVED', ?, ?, ?, ?)
    `).run(
      releaseId,
      lot.lot_id,
      lot.root_lot_id,
      lot.available_quantity,
      packedVerified ? 1 : 0,
      actor.id,
      now,
      notes ?? 'Verified good inventory explicitly released and packed by Quality Head'
    );

    db.prepare(`
      UPDATE lots
      SET inventory_bucket = 'RELEASED', status = 'RELEASED', updated_at = ?
      WHERE lot_id = ?
    `).run(now, lot.lot_id);

    recordLotMovement(db, {
      rootLotId: lot.root_lot_id,
      fromLotId: lot.lot_id,
      toLotId: lot.lot_id,
      quantity: lot.available_quantity,
      movementType: 'STANDARD_RELEASE',
      fromBucket: 'GOOD',
      toBucket: 'RELEASED',
      actorId: actor.id,
      referenceId: releaseId,
      notes,
      timestamp: now,
    });

    assertRootConservation(db, lot.root_lot_id);

    recordAudit(db, {
      actor,
      action: 'LOT_RELEASED',
      entityType: 'lot',
      entityId: lot.lot_id,
      reason: notes ?? 'Quality Head approved standard good inventory release',
      metadata: {
        release_id: releaseId,
        released_quantity: lot.available_quantity,
        packed_verified: packedVerified,
      },
      timestamp: now,
    });

    const updatedLot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lot.lot_id) as LotRow;
    const releaseRecord = db.prepare('SELECT * FROM release_records WHERE release_id = ?').get(releaseId);

    return {
      release_type: 'STANDARD_RELEASE',
      lot: updatedLot,
      release: releaseRecord,
      inventory: getRootInventorySummary(db, lot.root_lot_id),
    };
  }).immediate;

  return tx();
}
