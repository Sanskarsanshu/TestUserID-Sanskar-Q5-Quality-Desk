import crypto from 'crypto';
import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, LotRow } from '../../types';
import { recordAudit } from '../audit/audit.service';
import {
  assertRootConservation,
  getRootInventorySummary,
  recordLotMovement,
} from '../inventory/inventory.service';
import { classifyMeasurement } from '../specifications/classification.service';

export interface CompleteReworkInput {
  lotId: string;
  measurement: string | number;
  notes?: string;
  actor: AuthUser;
}

/**
 * Completes the active rework cycle for a REWORK lot by running an authoritative
 * backend reinspection:
 * - PASS -> moves to GOOD (VERIFIED_GOOD), preserves rework_cycle_count
 * - REWORK & cycle < 2 -> starts cycle 2 (rework_cycle_count -> 2), stays IN_REWORK
 * - REWORK & cycle >= 2 -> 3rd cycle forbidden -> forces terminal SCRAP (SCRAPPED)
 * - SCRAP -> terminal SCRAP (SCRAPPED)
 * - Suspicious measurement -> rejected/flagged without silently changing lot bucket
 */
export function completeRework(db: Db, input: CompleteReworkInput) {
  const tx = db.transaction(() => {
    const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(input.lotId) as
      | LotRow
      | undefined;

    if (!lot) {
      throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${input.lotId} not found`);
    }

    if (lot.status === 'QUARANTINED' || lot.active_containment_id) {
      throw new AppError(409, 'LOT_QUARANTINED', `Cannot complete rework on quarantined lot ${lot.lot_id}`);
    }

    if (lot.inventory_bucket !== 'REWORK' || lot.status !== 'IN_REWORK') {
      throw new AppError(
        409,
        'LOT_NOT_IN_REWORK',
        `Lot ${lot.lot_id} is not currently in rework (status: ${lot.status}, bucket: ${lot.inventory_bucket})`
      );
    }

    if (lot.available_quantity <= 0) {
      throw new AppError(409, 'NO_AVAILABLE_QUANTITY', `Lot ${lot.lot_id} has zero available quantity`);
    }

    if (lot.rework_cycle_count < 1) {
      throw new AppError(409, 'INVALID_REWORK_STATE', `Lot ${lot.lot_id} has no active rework cycle`);
    }

    const classified = classifyMeasurement(db, lot.part_number, input.measurement);
    if (classified.is_suspicious) {
      throw new AppError(
        422,
        'SUSPICIOUS_REWORK_MEASUREMENT',
        classified.explanation,
        { classification: classified }
      );
    }

    const now = new Date().toISOString();
    const seqRow = db
      .prepare(
        'SELECT COALESCE(MAX(seq_num), 0) AS max_seq, COALESCE(MAX(sample_number), 0) AS max_sample FROM inspections WHERE lot_id = ?'
      )
      .get(lot.lot_id) as { max_seq: number; max_sample: number };

    const inspectionId = `INSP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const activeCycle = db
      .prepare(
        `SELECT * FROM rework_cycles WHERE lot_id = ? AND status = 'IN_PROGRESS' ORDER BY cycle_number DESC LIMIT 1`
      )
      .get(lot.lot_id) as { cycle_id: string; cycle_number: number } | undefined;

    // Determine effective outcome under the 2-cycle maximum rule
    const effectiveCycleNumber = lot.rework_cycle_count;
    let finalOutcome: 'PASSED' | 'FAILED_REWORK' | 'FORCED_SCRAP' | 'SCRAPPED';
    let effectiveClassification = classified.provisional_classification;
    let explanation = classified.explanation;

    if (classified.provisional_classification === 'PASS') {
      finalOutcome = 'PASSED';
    } else if (classified.provisional_classification === 'REWORK') {
      if (effectiveCycleNumber >= 2) {
        finalOutcome = 'FORCED_SCRAP';
        effectiveClassification = 'SCRAP';
        explanation = `Reinspection measured ${classified.measurement_mm} mm (REWORK range), but lot ${lot.lot_id} has already exhausted the maximum 2 rework cycles. Third rework attempt is forbidden; forced to terminal SCRAP.`;
      } else {
        finalOutcome = 'FAILED_REWORK';
      }
    } else {
      finalOutcome = 'SCRAPPED';
    }

    db.prepare(`
      INSERT INTO inspections (
        inspection_id, lot_id, sample_number, seq_num, inspection_type,
        part_number, spec_version, raw_measurement_text, measurement_um,
        classification, provisional_classification, explanation,
        is_suspicious, review_status, corrects_inspection_id,
        inspector_id, inspected_at, is_voided
      ) VALUES (?, ?, ?, ?, 'REWORK', ?, ?, ?, ?, ?, ?, ?, 0, 'CONFIRMED', NULL, ?, ?, 0)
    `).run(
      inspectionId,
      lot.lot_id,
      seqRow.max_sample + 1,
      seqRow.max_seq + 1,
      classified.part_number,
      classified.spec_version,
      classified.raw_measurement_text,
      classified.measurement_um,
      effectiveClassification,
      classified.provisional_classification,
      explanation,
      input.actor.id,
      now
    );

    if (activeCycle) {
      db.prepare(`
        UPDATE rework_cycles
        SET status = ?, reinspection_id = ?, outcome = ?, completed_at = ?
        WHERE cycle_id = ?
      `).run(finalOutcome, inspectionId, explanation, now, activeCycle.cycle_id);
    } else {
      // Child lot inherited rework_cycle_count from a split rework parent — record its completion cycle explicitly!
      const cycleId = `RWK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      db.prepare(`
        INSERT INTO rework_cycles (
          cycle_id, lot_id, root_lot_id, source_lot_id, cycle_number,
          quantity, status, reinspection_id, outcome, created_by, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cycleId,
        lot.lot_id,
        lot.root_lot_id,
        lot.parent_lot_id,
        effectiveCycleNumber,
        lot.available_quantity,
        finalOutcome,
        inspectionId,
        explanation,
        input.actor.id,
        now,
        now
      );
    }

    if (finalOutcome === 'PASSED') {
      db.prepare(`
        UPDATE lots
        SET inventory_bucket = 'GOOD', status = 'VERIFIED_GOOD', updated_at = ?
        WHERE lot_id = ?
      `).run(now, lot.lot_id);

      recordLotMovement(db, {
        rootLotId: lot.root_lot_id,
        fromLotId: lot.lot_id,
        toLotId: lot.lot_id,
        quantity: lot.available_quantity,
        movementType: 'REWORK_PASSED',
        fromBucket: 'REWORK',
        toBucket: 'GOOD',
        actorId: input.actor.id,
        referenceId: inspectionId,
        notes: input.notes ?? explanation,
        timestamp: now,
      });
    } else if (finalOutcome === 'FAILED_REWORK') {
      const nextCycleNumber = effectiveCycleNumber + 1; // 1 -> 2
      db.prepare(`
        UPDATE lots
        SET rework_cycle_count = ?, status = 'IN_REWORK', inventory_bucket = 'REWORK', updated_at = ?
        WHERE lot_id = ?
      `).run(nextCycleNumber, now, lot.lot_id);

      const nextCycleId = `RWK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      db.prepare(`
        INSERT INTO rework_cycles (
          cycle_id, lot_id, root_lot_id, source_lot_id, cycle_number,
          quantity, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?)
      `).run(
        nextCycleId,
        lot.lot_id,
        lot.root_lot_id,
        lot.lot_id,
        nextCycleNumber,
        lot.available_quantity,
        input.actor.id,
        now
      );

      recordLotMovement(db, {
        rootLotId: lot.root_lot_id,
        fromLotId: lot.lot_id,
        toLotId: lot.lot_id,
        quantity: lot.available_quantity,
        movementType: 'REWORK_CYCLE_2_STARTED',
        fromBucket: 'REWORK',
        toBucket: 'REWORK',
        actorId: input.actor.id,
        referenceId: nextCycleId,
        notes: input.notes ?? 'Failed cycle 1 reinspection; entered final permitted rework cycle 2',
        timestamp: now,
      });
    } else {
      // FORCED_SCRAP or SCRAPPED
      db.prepare(`
        UPDATE lots
        SET inventory_bucket = 'SCRAP', status = 'SCRAPPED', updated_at = ?
        WHERE lot_id = ?
      `).run(now, lot.lot_id);

      recordLotMovement(db, {
        rootLotId: lot.root_lot_id,
        fromLotId: lot.lot_id,
        toLotId: lot.lot_id,
        quantity: lot.available_quantity,
        movementType: finalOutcome === 'FORCED_SCRAP' ? 'REWORK_MAX_CYCLES_FORCED_SCRAP' : 'REWORK_SCRAPPED',
        fromBucket: 'REWORK',
        toBucket: 'SCRAP',
        actorId: input.actor.id,
        referenceId: inspectionId,
        notes: input.notes ?? explanation,
        timestamp: now,
      });
    }

    assertRootConservation(db, lot.root_lot_id);

    recordAudit(db, {
      actor: input.actor,
      action: `REWORK_${finalOutcome}`,
      entityType: 'lot',
      entityId: lot.lot_id,
      reason: explanation,
      metadata: {
        inspection_id: inspectionId,
        measurement: classified.measurement_mm,
        cycle_number: effectiveCycleNumber,
        outcome: finalOutcome,
        effective_classification: effectiveClassification,
      },
      timestamp: now,
    });

    const updatedLot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lot.lot_id) as LotRow;
    return {
      lot: updatedLot,
      inspection_id: inspectionId,
      outcome: finalOutcome,
      classification: effectiveClassification,
      explanation,
      rework_cycles: getLotReworkHistory(db, lot.lot_id),
      inventory: getRootInventorySummary(db, lot.root_lot_id),
    };
  }).immediate;

  return tx();
}

export function getLotReworkHistory(db: Db, lotId: string) {
  return db
    .prepare(
      `SELECT rc.*, u.display_name AS created_by_name
       FROM rework_cycles rc
       LEFT JOIN users u ON u.id = rc.created_by
       WHERE rc.lot_id = ?
       ORDER BY rc.cycle_number ASC, rc.created_at ASC`
    )
    .all(lotId);
}
