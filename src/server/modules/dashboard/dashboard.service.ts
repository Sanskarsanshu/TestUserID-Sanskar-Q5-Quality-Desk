import { Db } from '../../db/connection';
import { listContainmentEvents } from '../containment/containment.service';
import { formatInspectionResponse } from '../inspections/inspections.service';
import { InspectionRow } from '../../types';

export function getDashboardSummary(db: Db) {
  const counts = db
    .prepare(`
      SELECT
        COUNT(*) AS total_lots,
        SUM(CASE WHEN available_quantity > 0 AND status NOT IN ('SCRAPPED', 'SPLIT_COMPLETE', 'CONTAINMENT_RESOLVED') THEN 1 ELSE 0 END) AS active_lots,
        SUM(CASE WHEN status = 'IN_PRODUCTION' AND available_quantity > 0 THEN 1 ELSE 0 END) AS in_production_lots,
        SUM(CASE WHEN status = 'QUARANTINED' AND available_quantity > 0 THEN 1 ELSE 0 END) AS quarantined_lots,
        SUM(CASE WHEN inventory_bucket = 'IN_PROCESS' THEN available_quantity ELSE 0 END) AS in_process_qty,
        SUM(CASE WHEN inventory_bucket = 'GOOD' THEN available_quantity ELSE 0 END) AS good_qty,
        SUM(CASE WHEN inventory_bucket = 'RELEASED' THEN available_quantity ELSE 0 END) AS released_qty,
        SUM(CASE WHEN inventory_bucket = 'REWORK' THEN available_quantity ELSE 0 END) AS rework_qty,
        SUM(CASE WHEN inventory_bucket = 'SCRAP' THEN available_quantity ELSE 0 END) AS scrap_qty,
        SUM(CASE WHEN inventory_bucket = 'QUARANTINED' THEN available_quantity ELSE 0 END) AS quarantined_qty
      FROM lots
    `)
    .get() as Record<string, number | null>;

  const awaitingInspection = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM lots l
      WHERE l.available_quantity > 0
        AND l.status IN ('IN_PRODUCTION', 'IN_REWORK')
        AND NOT EXISTS (
          SELECT 1 FROM inspections i WHERE i.lot_id = l.lot_id AND i.is_voided = 0
        )
    `)
    .get() as { cnt: number };

  const pendingReviewCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM inspections WHERE review_status = 'NEEDS_REVIEW' AND is_voided = 0`)
    .get() as { cnt: number };

  const recentInspections = (
    db
      .prepare('SELECT * FROM inspections ORDER BY inspected_at DESC, seq_num DESC LIMIT 12')
      .all() as InspectionRow[]
  ).map((r) => formatInspectionResponse(db, r));

  const activeContainments = listContainmentEvents(db).filter((c) => c.status !== 'CLOSED');

  return {
    metrics: {
      total_lots: counts.total_lots ?? 0,
      active_lots: counts.active_lots ?? 0,
      in_production_lots: counts.in_production_lots ?? 0,
      awaiting_inspection_lots: awaitingInspection.cnt ?? 0,
      quarantined_lots: counts.quarantined_lots ?? 0,
      pending_review_inspections: pendingReviewCount.cnt ?? 0,
      in_process_quantity: counts.in_process_qty ?? 0,
      good_quantity: counts.good_qty ?? 0,
      released_quantity: counts.released_qty ?? 0,
      rework_quantity: counts.rework_qty ?? 0,
      scrap_quantity: counts.scrap_qty ?? 0,
      quarantined_quantity: counts.quarantined_qty ?? 0,
    },
    recent_inspections: recentInspections,
    active_containments: activeContainments,
  };
}
