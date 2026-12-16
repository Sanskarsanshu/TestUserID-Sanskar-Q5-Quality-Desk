import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, LotRow } from '../../types';
import { recordAudit } from '../audit/audit.service';
import { formatInspectionResponse } from '../inspections/inspections.service';
import { getRootInventorySummary, recordLotMovement } from '../inventory/inventory.service';
import { getPartSpec } from '../specifications/classification.service';

export function listLots(
  db: Db,
  filters: { search?: string; status?: string; partNumber?: string; bucket?: string } = {}
) {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.search && filters.search.trim().length > 0) {
    const q = `%${filters.search.trim()}%`;
    clauses.push('(l.lot_id LIKE ? OR l.part_number LIKE ? OR l.machine_id LIKE ? OR l.root_lot_id LIKE ?)');
    params.push(q, q, q, q);
  }
  if (filters.status) {
    clauses.push('l.status = ?');
    params.push(filters.status);
  }
  if (filters.partNumber) {
    clauses.push('l.part_number = ?');
    params.push(filters.partNumber);
  }
  if (filters.bucket) {
    clauses.push('l.inventory_bucket = ?');
    params.push(filters.bucket);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT
        l.*,
        ps.name AS part_name,
        (SELECT MAX(i.inspected_at) FROM inspections i WHERE i.lot_id = l.lot_id AND i.is_voided = 0) AS last_inspection_at,
        (SELECT COUNT(*) FROM inspections i WHERE i.lot_id = l.lot_id AND i.is_voided = 0) AS inspection_count,
        (SELECT rr.release_id FROM release_records rr WHERE rr.lot_id = l.lot_id AND rr.decision = 'APPROVED' ORDER BY rr.approved_at DESC LIMIT 1) AS active_release_id
      FROM lots l
      JOIN part_specs ps ON ps.part_number = l.part_number
      ${where}
      ORDER BY l.root_lot_id ASC, l.created_at ASC, l.lot_id ASC
    `)
    .all(...params);

  return rows;
}

export function getLotDetail(db: Db, lotId: string) {
  const lot = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lotId) as LotRow | undefined;
  if (!lot) {
    throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${lotId} not found`);
  }

  const spec = getPartSpec(db, lot.part_number);
  const children = db
    .prepare('SELECT * FROM lots WHERE parent_lot_id = ? ORDER BY created_at ASC')
    .all(lot.lot_id) as LotRow[];
  const inspections = db
    .prepare('SELECT * FROM inspections WHERE lot_id = ? ORDER BY inspected_at ASC, seq_num ASC')
    .all(lot.lot_id)
    .map((r) => formatInspectionResponse(db, r as never));
  const reworkCycles = db
    .prepare('SELECT * FROM rework_cycles WHERE lot_id = ? ORDER BY cycle_number ASC, created_at ASC')
    .all(lot.lot_id);
  const releases = db
    .prepare(`
      SELECT rr.*, u.display_name AS approved_by_name
      FROM release_records rr
      JOIN users u ON u.id = rr.approved_by
      WHERE rr.lot_id = ?
      ORDER BY rr.approved_at DESC
    `)
    .all(lot.lot_id);
  const containments = db
    .prepare(`
      SELECT ce.*
      FROM containment_events ce
      JOIN containment_affected_lots cal ON cal.containment_id = ce.containment_id
      WHERE cal.lot_id = ?
      ORDER BY ce.triggered_at DESC
    `)
    .all(lot.lot_id);
  const inventory = getRootInventorySummary(db, lot.root_lot_id);

  return {
    lot,
    spec,
    children,
    inspections,
    rework_cycles: reworkCycles,
    releases,
    containments,
    inventory,
  };
}

export interface GenealogyNode {
  lot: LotRow;
  children: GenealogyNode[];
  releases: unknown[];
}

export function getLotGenealogy(db: Db, lotId: string) {
  const target = db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(lotId) as LotRow | undefined;
  if (!target) {
    throw new AppError(404, 'LOT_NOT_FOUND', `Lot ${lotId} not found`);
  }

  const rootLotId = target.root_lot_id;
  const familyLots = db
    .prepare('SELECT * FROM lots WHERE root_lot_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(rootLotId) as LotRow[];

  const releasesByLot = new Map<string, unknown[]>();
  const allReleases = db
    .prepare(`
      SELECT rr.*, u.display_name AS approved_by_name
      FROM release_records rr
      JOIN users u ON u.id = rr.approved_by
      WHERE rr.root_lot_id = ?
      ORDER BY rr.approved_at ASC
    `)
    .all(rootLotId) as Array<Record<string, unknown>>;

  for (const r of allReleases) {
    const id = String(r.lot_id);
    if (!releasesByLot.has(id)) releasesByLot.set(id, []);
    releasesByLot.get(id)!.push(r);
  }

  const childrenMap = new Map<string | null, LotRow[]>();
  for (const l of familyLots) {
    const p = l.parent_lot_id;
    if (!childrenMap.has(p)) childrenMap.set(p, []);
    childrenMap.get(p)!.push(l);
  }

  const buildNode = (lot: LotRow): GenealogyNode => ({
    lot,
    releases: releasesByLot.get(lot.lot_id) ?? [],
    children: (childrenMap.get(lot.lot_id) ?? []).map(buildNode),
  });

  const rootLot = familyLots.find((l) => l.lot_id === rootLotId)!;
  const tree = buildNode(rootLot);

  const familyLotIds = familyLots.map((l) => l.lot_id);
  const placeholders = familyLotIds.map(() => '?').join(',');

  const inspections = db
    .prepare(`SELECT * FROM inspections WHERE lot_id IN (${placeholders}) ORDER BY inspected_at ASC, seq_num ASC`)
    .all(...familyLotIds)
    .map((r) => formatInspectionResponse(db, r as never));

  const movements = db
    .prepare(`
      SELECT lm.*, u.display_name AS actor_name
      FROM lot_movements lm
      LEFT JOIN users u ON u.id = lm.actor_id
      WHERE lm.root_lot_id = ?
      ORDER BY lm.created_at ASC, lm.rowid ASC
    `)
    .all(rootLotId);

  const reworkHistory = db
    .prepare(`
      SELECT rc.*, u.display_name AS created_by_name
      FROM rework_cycles rc
      LEFT JOIN users u ON u.id = rc.created_by
      WHERE rc.root_lot_id = ?
      ORDER BY rc.created_at ASC, rc.cycle_number ASC
    `)
    .all(rootLotId);

  const containments = db
    .prepare('SELECT * FROM containment_events WHERE root_lot_id = ? ORDER BY triggered_at ASC')
    .all(rootLotId);

  const dispatches = db
    .prepare(`SELECT * FROM dispatch_records WHERE lot_id IN (${placeholders}) ORDER BY checked_at DESC LIMIT 50`)
    .all(...familyLotIds);

  const inventory = getRootInventorySummary(db, rootLotId);

  return {
    requested_lot_id: lotId,
    root_lot_id: rootLotId,
    tree,
    inventory,
    inspections,
    movements,
    rework_history: reworkHistory,
    containments,
    releases: allReleases,
    dispatches,
  };
}

export function createProductionLot(
  db: Db,
  params: { lotId: string; partNumber: string; machineId: string; quantity: number; actor: AuthUser }
) {
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT lot_id FROM lots WHERE lot_id = ?').get(params.lotId);
    if (existing) {
      throw new AppError(409, 'LOT_ALREADY_EXISTS', `Lot ${params.lotId} already exists`);
    }
    getPartSpec(db, params.partNumber);
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new AppError(400, 'INVALID_QUANTITY', 'Quantity must be a positive integer');
    }

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO lots (
        lot_id, root_lot_id, parent_lot_id, part_number, machine_id,
        original_quantity, available_quantity, inventory_bucket, status,
        rework_cycle_count, active_containment_id, created_at, updated_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'IN_PROCESS', 'IN_PRODUCTION', 0, NULL, ?, ?)
    `).run(
      params.lotId,
      params.lotId,
      params.partNumber,
      params.machineId,
      params.quantity,
      params.quantity,
      now,
      now
    );

    recordLotMovement(db, {
      rootLotId: params.lotId,
      fromLotId: null,
      toLotId: params.lotId,
      quantity: params.quantity,
      movementType: 'LOT_CREATED',
      fromBucket: null,
      toBucket: 'IN_PROCESS',
      actorId: params.actor.id,
      timestamp: now,
    });

    recordAudit(db, {
      actor: params.actor,
      action: 'LOT_CREATED',
      entityType: 'lot',
      entityId: params.lotId,
      metadata: { part_number: params.partNumber, machine_id: params.machineId, quantity: params.quantity },
      timestamp: now,
    });

    return db.prepare('SELECT * FROM lots WHERE lot_id = ?').get(params.lotId) as LotRow;
  }).immediate;

  return tx();
}
