import crypto from 'crypto';
import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, InventoryBucket, LotRow, LotStatus } from '../../types';
import { recordAudit } from '../audit/audit.service';

export interface InventorySummary {
  root_lot_id: string;
  original_quantity: number;
  total_accounted: number;
  conserved: boolean;
  buckets: Record<InventoryBucket, number>;
  lots: Array<{
    lot_id: string;
    parent_lot_id: string | null;
    original_quantity: number;
    available_quantity: number;
    inventory_bucket: InventoryBucket;
    status: LotStatus;
    rework_cycle_count: number;
  }>;
}

export function getRootInventorySummary(db: Db, rootLotId: string): InventorySummary {
  const root = db
    .prepare('SELECT lot_id, original_quantity FROM lots WHERE lot_id = ?')
    .get(rootLotId) as { lot_id: string; original_quantity: number } | undefined;

  if (!root) {
    throw new AppError(404, 'LOT_NOT_FOUND', `Root lot ${rootLotId} not found`);
  }

  const familyLots = db
    .prepare(
      `SELECT lot_id, parent_lot_id, original_quantity, available_quantity, inventory_bucket, status, rework_cycle_count
       FROM lots WHERE root_lot_id = ? ORDER BY created_at ASC, rowid ASC`
    )
    .all(rootLotId) as InventorySummary['lots'];

  const buckets: Record<InventoryBucket, number> = {
    IN_PROCESS: 0,
    GOOD: 0,
    REWORK: 0,
    SCRAP: 0,
    QUARANTINED: 0,
    RELEASED: 0,
  };

  let totalAccounted = 0;
  for (const l of familyLots) {
    buckets[l.inventory_bucket] += l.available_quantity;
    totalAccounted += l.available_quantity;
  }

  return {
    root_lot_id: root.lot_id,
    original_quantity: root.original_quantity,
    total_accounted: totalAccounted,
    conserved: totalAccounted === root.original_quantity,
    buckets,
    lots: familyLots,
  };
}

export function assertRootConservation(db: Db, rootLotId: string): void {
  const root = db
    .prepare('SELECT original_quantity FROM lots WHERE lot_id = ?')
    .get(rootLotId) as { original_quantity: number } | undefined;
  if (!root) {
    throw new AppError(500, 'CONSERVATION_ERROR', `Missing root lot ${rootLotId} during conservation check`);
  }

  const sumRow = db
    .prepare('SELECT COALESCE(SUM(available_quantity), 0) AS total FROM lots WHERE root_lot_id = ?')
    .get(rootLotId) as { total: number };

  if (sumRow.total !== root.original_quantity) {
    throw new AppError(
      500,
      'QUANTITY_CONSERVATION_VIOLATION',
      `Quantity conservation violated for ${rootLotId}: accounted ${sumRow.total} != original ${root.original_quantity}`
    );
  }
}

export function nextChildLotId(db: Db, parentLotId: string, prefix: 'GD' | 'RW' | 'SC'): string {
  const existing = db
    .prepare('SELECT lot_id FROM lots WHERE parent_lot_id = ? AND lot_id LIKE ?')
    .all(parentLotId, `${parentLotId}-${prefix}%`) as Array<{ lot_id: string }>;

  let maxIdx = 0;
  const re = new RegExp(`^${parentLotId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-${prefix}(\\d+)$`);
  for (const row of existing) {
    const m = re.exec(row.lot_id);
    if (m) {
      const n = Number(m[1]);
      if (n > maxIdx) maxIdx = n;
    }
  }
  return `${parentLotId}-${prefix}${maxIdx + 1}`;
}

export function recordLotMovement(
  db: Db,
  params: {
    rootLotId: string;
    fromLotId: string | null;
    toLotId: string;
    quantity: number;
    movementType: string;
    fromBucket: string | null;
    toBucket: string;
    actorId: string | null;
    referenceId?: string | null;
    notes?: string | null;
    timestamp?: string;
  }
): string {
  const movementId = `MOV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = params.timestamp ?? new Date().toISOString();
  db.prepare(`
    INSERT INTO lot_movements (
      movement_id, root_lot_id, from_lot_id, to_lot_id, quantity,
      movement_type, from_bucket, to_bucket, actor_id, reference_id, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    movementId,
    params.rootLotId,
    params.fromLotId,
    params.toLotId,
    params.quantity,
    params.movementType,
    params.fromBucket,
    params.toBucket,
    params.actorId,
    params.referenceId ?? null,
    params.notes ?? null,
    now
  );
  return movementId;
}

export interface SplitLotInput {
  parentLotId: string;
  goodQuantity: number;
  reworkQuantity: number;
  scrapQuantity: number;
  notes?: string;
  actor: AuthUser;
}

export function splitLot(db: Db, input: SplitLotInput) {
  const { parentLotId, goodQuantity, reworkQuantity, scrapQuantity, notes, actor } = input;

  if (
    !Number.isInteger(goodQuantity) ||
    !Number.isInteger(reworkQuantity) ||
    !Number.isInteger(scrapQuantity) ||
    goodQuantity < 0 ||
    reworkQuantity < 0 ||
    scrapQuantity < 0
  ) {
    throw new AppError(400, 'INVALID_SPLIT_QUANTITY', 'Split quantities must be non-negative integers');
  }

  const totalRequested = goodQuantity + reworkQuantity + scrapQuantity;
  if (totalRequested <= 0) {
    throw new AppError(400, 'INVALID_SPLIT_QUANTITY', 'Total split quantity must be greater than zero');
  }

  const tx = db.transaction(() => {
    const parent = db
      .prepare('SELECT * FROM lots WHERE lot_id = ?')
      .get(parentLotId) as LotRow | undefined;

    if (!parent) {
      throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${parentLotId} not found`);
    }

    if (parent.status === 'QUARANTINED' || parent.inventory_bucket === 'QUARANTINED' || parent.active_containment_id) {
      throw new AppError(
        409,
        'LOT_QUARANTINED',
        `Cannot split quarantined lot ${parentLotId}. Use 100% containment sort instead.`
      );
    }

    if (parent.status === 'SCRAPPED' || parent.inventory_bucket === 'SCRAP') {
      throw new AppError(409, 'LOT_SCRAPPED', `Cannot split scrapped lot ${parentLotId}`);
    }

    if (parent.status === 'RELEASED' || parent.inventory_bucket === 'RELEASED') {
      throw new AppError(409, 'LOT_ALREADY_RELEASED', `Cannot split already released lot ${parentLotId}`);
    }

    // Check if any ancestor has an active unresolved containment event that blocks unreleased splits
    let ancestorId = parent.parent_lot_id;
    let depth = 0;
    while (ancestorId && depth < 50) {
      const activeContainment = db
        .prepare(
          `SELECT ce.containment_id
           FROM containment_events ce
           JOIN containment_affected_lots cal ON cal.containment_id = ce.containment_id
           WHERE cal.lot_id = ? AND ce.status != 'CLOSED'
           LIMIT 1`
        )
        .get(ancestorId) as { containment_id: string } | undefined;
      if (activeContainment) {
        throw new AppError(
          409,
          'ANCESTOR_QUARANTINED',
          `Cannot split lot ${parentLotId}: ancestor ${ancestorId} has unresolved containment ${activeContainment.containment_id}`
        );
      }
      const anc = db
        .prepare('SELECT parent_lot_id FROM lots WHERE lot_id = ?')
        .get(ancestorId) as { parent_lot_id: string | null } | undefined;
      ancestorId = anc?.parent_lot_id ?? null;
      depth++;
    }

    if (totalRequested > parent.available_quantity) {
      throw new AppError(
        409,
        'INSUFFICIENT_QUANTITY',
        `Requested split quantity (${totalRequested}) exceeds available quantity (${parent.available_quantity}) on ${parentLotId}`
      );
    }

    // Enforce max 2 rework cycles: cannot allocate parts to a 3rd rework cycle!
    if (reworkQuantity > 0 && parent.rework_cycle_count >= 2) {
      throw new AppError(
        400,
        'MAX_REWORK_CYCLES_EXCEEDED',
        `Lot ${parentLotId} has already reached the maximum of 2 rework cycles. Non-conforming parts must be allocated to SCRAP.`
      );
    }

    const now = new Date().toISOString();
    const createdChildren: LotRow[] = [];

    const insertChild = db.prepare(`
      INSERT INTO lots (
        lot_id, root_lot_id, parent_lot_id, part_number, machine_id,
        original_quantity, available_quantity, inventory_bucket, status,
        rework_cycle_count, active_containment_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `);

    if (goodQuantity > 0) {
      const childId = nextChildLotId(db, parent.lot_id, 'GD');
      // Splitting preserves parent's rework_cycle_count — never resets rework history!
      // Splitting alone NEVER grants RELEASED status; Quality Head must explicitly release.
      insertChild.run(
        childId,
        parent.root_lot_id,
        parent.lot_id,
        parent.part_number,
        parent.machine_id,
        goodQuantity,
        goodQuantity,
        'GOOD',
        'VERIFIED_GOOD',
        parent.rework_cycle_count,
        now,
        now
      );

      recordLotMovement(db, {
        rootLotId: parent.root_lot_id,
        fromLotId: parent.lot_id,
        toLotId: childId,
        quantity: goodQuantity,
        movementType: 'SPLIT_GOOD',
        fromBucket: parent.inventory_bucket,
        toBucket: 'GOOD',
        actorId: actor.id,
        notes,
        timestamp: now,
      });

      createdChildren.push(
        db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(childId) as LotRow
      );
    }

    if (reworkQuantity > 0) {
      const childId = nextChildLotId(db, parent.lot_id, 'RW');
      const nextReworkCycle = parent.rework_cycle_count + 1;

      insertChild.run(
        childId,
        parent.root_lot_id,
        parent.lot_id,
        parent.part_number,
        parent.machine_id,
        reworkQuantity,
        reworkQuantity,
        'REWORK',
        'IN_REWORK',
        nextReworkCycle,
        now,
        now
      );

      const cycleId = `RWK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      db.prepare(`
        INSERT INTO rework_cycles (
          cycle_id, lot_id, root_lot_id, source_lot_id, cycle_number,
          quantity, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?)
      `).run(
        cycleId,
        childId,
        parent.root_lot_id,
        parent.lot_id,
        nextReworkCycle,
        reworkQuantity,
        actor.id,
        now
      );

      recordLotMovement(db, {
        rootLotId: parent.root_lot_id,
        fromLotId: parent.lot_id,
        toLotId: childId,
        quantity: reworkQuantity,
        movementType: 'SPLIT_REWORK',
        fromBucket: parent.inventory_bucket,
        toBucket: 'REWORK',
        actorId: actor.id,
        referenceId: cycleId,
        notes,
        timestamp: now,
      });

      createdChildren.push(
        db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(childId) as LotRow
      );
    }

    if (scrapQuantity > 0) {
      const childId = nextChildLotId(db, parent.lot_id, 'SC');
      insertChild.run(
        childId,
        parent.root_lot_id,
        parent.lot_id,
        parent.part_number,
        parent.machine_id,
        scrapQuantity,
        scrapQuantity,
        'SCRAP',
        'SCRAPPED',
        parent.rework_cycle_count,
        now,
        now
      );

      recordLotMovement(db, {
        rootLotId: parent.root_lot_id,
        fromLotId: parent.lot_id,
        toLotId: childId,
        quantity: scrapQuantity,
        movementType: 'SPLIT_SCRAP',
        fromBucket: parent.inventory_bucket,
        toBucket: 'SCRAP',
        actorId: actor.id,
        notes,
        timestamp: now,
      });

      createdChildren.push(
        db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(childId) as LotRow
      );
    }

    const remainingQty = parent.available_quantity - totalRequested;
    const newParentStatus: LotStatus = remainingQty === 0 ? 'SPLIT_COMPLETE' : parent.status;

    db.prepare(`
      UPDATE lots
      SET available_quantity = ?, status = ?, updated_at = ?
      WHERE lot_id = ?
    `).run(remainingQty, newParentStatus, now, parent.lot_id);

    // Strictly verify root quantity conservation before commit
    assertRootConservation(db, parent.root_lot_id);

    recordAudit(db, {
      actor,
      action: 'LOT_SPLIT',
      entityType: 'lot',
      entityId: parent.lot_id,
      reason: notes ?? `Split ${totalRequested} parts from ${parent.lot_id}`,
      metadata: {
        goodQuantity,
        reworkQuantity,
        scrapQuantity,
        remainingQuantity: remainingQty,
        children: createdChildren.map((c) => c.lot_id),
      },
      timestamp: now,
    });

    const updatedParent = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(parent.lot_id) as LotRow;
    const inventorySummary = getRootInventorySummary(db, parent.root_lot_id);

    return {
      parent: updatedParent,
      children: createdChildren,
      inventory: inventorySummary,
    };
  }).immediate;

  return tx();
}
