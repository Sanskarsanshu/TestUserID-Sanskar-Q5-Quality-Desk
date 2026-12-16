import crypto from 'crypto';
import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, InspectionRow, InspectionType, LotRow } from '../../types';
import { recordAudit } from '../audit/audit.service';
import { triggerContainmentInTx } from '../containment/containment.service';
import { classifyMeasurement, formatUmToMm } from '../specifications/classification.service';

export interface CreateInspectionInput {
  lotId: string;
  measurement: string | number;
  inspectionType?: InspectionType;
  sampleNumber?: number;
  correctsInspectionId?: string;
  inspectedAt?: string;
  actor: AuthUser;
}

/**
 * Evaluates quarantine triggers after a CONFIRMED inspection is recorded:
 * 1) FINAL inspection with confirmed non-PASS (REWORK or SCRAP) -> automatic quarantine.
 * 2) Two consecutive confirmed SCRAP readings on the lot (ignoring voided & unconfirmed suspicious readings;
 *    any confirmed PASS or REWORK resets the streak) -> automatic quarantine.
 */
function evaluateQuarantineTriggersInTx(
  db: Db,
  lot: LotRow,
  confirmedInsp: InspectionRow,
  actor: AuthUser
) {
  if (confirmedInsp.review_status !== 'CONFIRMED' || confirmedInsp.is_voided === 1) {
    return null;
  }

  // Trigger 1: Failed FINAL inspection (any non-PASS: REWORK or SCRAP)
  if (confirmedInsp.inspection_type === 'FINAL' && confirmedInsp.classification !== 'PASS') {
    return triggerContainmentInTx(db, {
      triggerLotId: lot.lot_id,
      triggerType: 'FAILED_FINAL_INSPECTION',
      triggerReason: `Failed FINAL inspection ${confirmedInsp.inspection_id} (${confirmedInsp.classification}: ${confirmedInsp.raw_measurement_text} mm)`,
      triggerInspectionIds: [confirmedInsp.inspection_id],
      actor,
    });
  }

  // Trigger 2: Two consecutive confirmed SCRAP readings
  if (confirmedInsp.classification === 'SCRAP') {
    // Get the last 2 confirmed, non-voided inspections in deterministic order
    const lastTwo = db
      .prepare(`
        SELECT inspection_id, classification, raw_measurement_text
        FROM inspections
        WHERE lot_id = ?
          AND is_voided = 0
          AND review_status = 'CONFIRMED'
        ORDER BY inspected_at DESC, seq_num DESC
        LIMIT 2
      `)
      .all(lot.lot_id) as Array<{
        inspection_id: string;
        classification: string;
        raw_measurement_text: string;
      }>;

    if (lastTwo.length === 2 && lastTwo[0].classification === 'SCRAP' && lastTwo[1].classification === 'SCRAP') {
      return triggerContainmentInTx(db, {
        triggerLotId: lot.lot_id,
        triggerType: 'CONSECUTIVE_SCRAP',
        triggerReason: `Two consecutive confirmed SCRAP readings detected (${lastTwo[1].inspection_id}: ${lastTwo[1].raw_measurement_text} mm, ${lastTwo[0].inspection_id}: ${lastTwo[0].raw_measurement_text} mm)`,
        triggerInspectionIds: [lastTwo[1].inspection_id, lastTwo[0].inspection_id],
        actor,
      });
    }
  }

  return null;
}

export function createInspection(db: Db, input: CreateInspectionInput) {
  const inspectionType: InspectionType = input.inspectionType ?? 'HOURLY';

  const tx = db.transaction(() => {
    const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(input.lotId) as
      | LotRow
      | undefined;
    if (!lot) {
      throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${input.lotId} not found`);
    }

    if (lot.status === 'SCRAPPED') {
      throw new AppError(409, 'LOT_SCRAPPED', `Cannot record inspection on scrapped lot ${lot.lot_id}`);
    }

    // Verify corrected target exists if provided
    if (input.correctsInspectionId) {
      const orig = db
        .prepare('SELECT inspection_id, lot_id FROM inspections WHERE inspection_id = ?')
        .get(input.correctsInspectionId) as { inspection_id: string; lot_id: string } | undefined;
      if (!orig) {
        throw new AppError(
          404,
          'ORIGINAL_INSPECTION_NOT_FOUND',
          `Original inspection ${input.correctsInspectionId} not found`
        );
      }
      if (orig.lot_id !== lot.lot_id) {
        throw new AppError(
          400,
          'INSPECTION_LOT_MISMATCH',
          `Original inspection ${input.correctsInspectionId} belongs to ${orig.lot_id}, not ${lot.lot_id}`
        );
      }
    }

    // Centralized backend classification (never client-trusted)
    const classified = classifyMeasurement(db, lot.part_number, input.measurement);

    const seqRow = db
      .prepare(
        'SELECT COALESCE(MAX(seq_num), 0) AS max_seq, COALESCE(MAX(sample_number), 0) AS max_sample FROM inspections WHERE lot_id = ?'
      )
      .get(lot.lot_id) as { max_seq: number; max_sample: number };

    const nextSeq = seqRow.max_seq + 1;
    const sampleNumber = input.sampleNumber ?? seqRow.max_sample + 1;
    const inspectionId = `INSP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    let inspectedAt = input.inspectedAt ?? new Date().toISOString();
    if (!input.inspectedAt) {
      const latestInsp = db
        .prepare('SELECT MAX(inspected_at) AS max_at FROM inspections WHERE lot_id = ?')
        .get(lot.lot_id) as { max_at: string | null };
      const nowMs = Date.parse(inspectedAt);
      const maxPrevMs = latestInsp?.max_at ? Date.parse(latestInsp.max_at) : 0;
      if (maxPrevMs >= nowMs) {
        inspectedAt = new Date(maxPrevMs + 1).toISOString();
      }
    }

    db.prepare(`
      INSERT INTO inspections (
        inspection_id, lot_id, sample_number, seq_num, inspection_type,
        part_number, spec_version, raw_measurement_text, measurement_um,
        classification, provisional_classification, explanation,
        is_suspicious, review_status, corrects_inspection_id,
        inspector_id, inspected_at, is_voided
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      inspectionId,
      lot.lot_id,
      sampleNumber,
      nextSeq,
      inspectionType,
      classified.part_number,
      classified.spec_version,
      classified.raw_measurement_text,
      classified.measurement_um,
      classified.classification,
      classified.provisional_classification,
      classified.explanation,
      classified.is_suspicious ? 1 : 0,
      classified.review_status,
      input.correctsInspectionId ?? null,
      input.actor.id,
      inspectedAt
    );

    const saved = db
      .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
      .get(inspectionId) as InspectionRow;

    recordAudit(db, {
      actor: input.actor,
      action: classified.is_suspicious ? 'INSPECTION_FLAGGED_SUSPICIOUS' : 'INSPECTION_RECORDED',
      entityType: 'inspection',
      entityId: inspectionId,
      reason: classified.explanation,
      metadata: {
        lot_id: lot.lot_id,
        sample_number: sampleNumber,
        inspection_type: inspectionType,
        raw_measurement: classified.raw_measurement_text,
        measurement_um: classified.measurement_um,
        classification: classified.classification,
        corrects_inspection_id: input.correctsInspectionId ?? null,
      },
      timestamp: inspectedAt,
    });

    let containmentTriggered = null;
    if (!classified.is_suspicious) {
      // Fix: pass exact triggerType 'FAILED_FINAL_INSPECTION'
      if (saved.inspection_type === 'FINAL' && saved.classification !== 'PASS') {
        containmentTriggered = triggerContainmentInTx(db, {
          triggerLotId: lot.lot_id,
          triggerType: 'FAILED_FINAL_INSPECTION',
          triggerReason: `Failed FINAL inspection ${saved.inspection_id} (${saved.classification}: ${saved.raw_measurement_text} mm)`,
          triggerInspectionIds: [saved.inspection_id],
          actor: input.actor,
        });
      } else if (saved.classification === 'SCRAP') {
        containmentTriggered = evaluateQuarantineTriggersInTx(db, lot, saved, input.actor);
      }
    }

    return {
      inspection: formatInspectionResponse(db, saved),
      classification: classified,
      containment_triggered: containmentTriggered,
    };
  }).immediate;

  return tx();
}

export function confirmSuspiciousInspection(
  db: Db,
  params: { inspectionId: string; reason: string; actor: AuthUser }
) {
  if (!params.reason || params.reason.trim().length < 3) {
    throw new AppError(400, 'REASON_REQUIRED', 'A confirmation reason is required');
  }

  const tx = db.transaction(() => {
    const insp = db
      .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
      .get(params.inspectionId) as InspectionRow | undefined;

    if (!insp) {
      throw new AppError(404, 'INSPECTION_NOT_FOUND', `Inspection ${params.inspectionId} not found`);
    }
    if (insp.is_voided === 1) {
      throw new AppError(409, 'INSPECTION_VOIDED', 'Cannot confirm a voided inspection');
    }
    if (insp.review_status !== 'NEEDS_REVIEW') {
      throw new AppError(409, 'NOT_PENDING_REVIEW', 'Inspection is not pending review');
    }

    const updatedExplanation = `Confirmed extreme reading (${insp.raw_measurement_text} mm) as ${insp.provisional_classification}. Reviewer note: ${params.reason.trim()}`;

    db.prepare(`
      UPDATE inspections
      SET classification = provisional_classification,
          review_status = 'CONFIRMED',
          explanation = ?
      WHERE inspection_id = ?
    `).run(updatedExplanation, insp.inspection_id);

    const updated = db
      .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
      .get(insp.inspection_id) as InspectionRow;

    const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(insp.lot_id) as LotRow;

    recordAudit(db, {
      actor: params.actor,
      action: 'SUSPICIOUS_INSPECTION_CONFIRMED',
      entityType: 'inspection',
      entityId: insp.inspection_id,
      reason: params.reason.trim(),
      metadata: {
        lot_id: insp.lot_id,
        confirmed_classification: updated.classification,
        raw_measurement: insp.raw_measurement_text,
      },
    });

    let containmentTriggered = null;
    if (updated.inspection_type === 'FINAL' && updated.classification !== 'PASS') {
      containmentTriggered = triggerContainmentInTx(db, {
        triggerLotId: lot.lot_id,
        triggerType: 'FAILED_FINAL_INSPECTION',
        triggerReason: `Confirmed failed FINAL inspection ${updated.inspection_id} (${updated.classification}: ${updated.raw_measurement_text} mm)`,
        triggerInspectionIds: [updated.inspection_id],
        actor: params.actor,
      });
    } else if (updated.classification === 'SCRAP') {
      containmentTriggered = evaluateQuarantineTriggersInTx(db, lot, updated, params.actor);
    }

    return {
      inspection: formatInspectionResponse(db, updated),
      containment_triggered: containmentTriggered,
    };
  }).immediate;

  return tx();
}

export function voidInspection(
  db: Db,
  params: { inspectionId: string; reason: string; actor: AuthUser }
) {
  if (!params.reason || params.reason.trim().length < 3) {
    throw new AppError(400, 'VOID_REASON_REQUIRED', 'A mandatory reason (at least 3 characters) is required to void an inspection');
  }

  const tx = db.transaction(() => {
    const insp = db
      .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
      .get(params.inspectionId) as InspectionRow | undefined;

    if (!insp) {
      throw new AppError(404, 'INSPECTION_NOT_FOUND', `Inspection ${params.inspectionId} not found`);
    }

    if (insp.is_voided === 1) {
      throw new AppError(409, 'ALREADY_VOIDED', `Inspection ${params.inspectionId} is already voided`);
    }

    // Prevent voiding any inspection that triggered an ACTIVE containment event!
    const activeTrigger = db
      .prepare(`
        SELECT ce.containment_id, ce.status
        FROM containment_trigger_inspections cti
        JOIN containment_events ce ON ce.containment_id = cti.containment_id
        WHERE cti.inspection_id = ? AND ce.status != 'CLOSED'
        LIMIT 1
      `)
      .get(insp.inspection_id) as { containment_id: string; status: string } | undefined;

    if (activeTrigger) {
      throw new AppError(
        409,
        'CONTAINMENT_TRIGGER_LOCKED',
        `Cannot void inspection ${insp.inspection_id}: it triggered active containment event ${activeTrigger.containment_id} (${activeTrigger.status}). Original evidence must be preserved.`
      );
    }

    const now = new Date().toISOString();

    db.prepare(`
      UPDATE inspections
      SET is_voided = 1,
          review_status = 'VOIDED',
          voided_by = ?,
          voided_at = ?,
          void_reason = ?
      WHERE inspection_id = ?
    `).run(params.actor.id, now, params.reason.trim(), insp.inspection_id);

    recordAudit(db, {
      actor: params.actor,
      action: 'INSPECTION_VOIDED',
      entityType: 'inspection',
      entityId: insp.inspection_id,
      reason: params.reason.trim(),
      metadata: {
        lot_id: insp.lot_id,
        original_measurement: insp.raw_measurement_text,
        original_classification: insp.classification,
      },
      timestamp: now,
    });

    const updated = db
      .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
      .get(insp.inspection_id) as InspectionRow;

    return formatInspectionResponse(db, updated);
  }).immediate;

  return tx();
}

export function getInspectionById(db: Db, inspectionId: string) {
  const row = db
    .prepare('SELECT * FROM inspections WHERE inspection_id = ?')
    .get(inspectionId) as InspectionRow | undefined;

  if (!row) {
    throw new AppError(404, 'INSPECTION_NOT_FOUND', `Inspection ${inspectionId} not found`);
  }
  return formatInspectionResponse(db, row);
}

export function listLotInspections(db: Db, lotId: string) {
  const lot = db.prepare('SELECT lot_id FROM lots WHERE lot_id = ?').get(lotId);
  if (!lot) {
    throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${lotId} not found`);
  }

  const rows = db
    .prepare('SELECT * FROM inspections WHERE lot_id = ? ORDER BY inspected_at ASC, seq_num ASC')
    .all(lotId) as InspectionRow[];

  return rows.map((r) => formatInspectionResponse(db, r));
}

export function formatInspectionResponse(db: Db, row: InspectionRow) {
  const inspector = db
    .prepare('SELECT display_name, role FROM users WHERE id = ?')
    .get(row.inspector_id) as { display_name: string; role: string } | undefined;

  const voidedByUser = row.voided_by
    ? (db.prepare('SELECT display_name FROM users WHERE id = ?').get(row.voided_by) as
        | { display_name: string }
        | undefined)
    : undefined;

  const lockedByContainment = db
    .prepare(`
      SELECT ce.containment_id
      FROM containment_trigger_inspections cti
      JOIN containment_events ce ON ce.containment_id = cti.containment_id
      WHERE cti.inspection_id = ? AND ce.status != 'CLOSED'
      LIMIT 1
    `)
    .get(row.inspection_id) as { containment_id: string } | undefined;

  return {
    ...row,
    measurement_mm: formatUmToMm(row.measurement_um),
    is_suspicious: row.is_suspicious === 1,
    is_voided: row.is_voided === 1,
    inspector_name: inspector?.display_name ?? row.inspector_id,
    voided_by_name: voidedByUser?.display_name ?? null,
    locked_by_containment_id: lockedByContainment?.containment_id ?? null,
  };
}
