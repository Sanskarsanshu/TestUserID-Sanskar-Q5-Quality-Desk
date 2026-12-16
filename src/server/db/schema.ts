import { Db } from './connection';

export function initializeSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('inspector', 'production_lead', 'quality_head')),
      pin_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS part_specs (
      part_number TEXT PRIMARY KEY,
      spec_version INTEGER NOT NULL DEFAULT 1 CHECK (spec_version >= 1),
      name TEXT NOT NULL,
      dimension_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'mm',
      target_um INTEGER,
      tolerance_um INTEGER,
      pass_min_um INTEGER NOT NULL,
      pass_max_um INTEGER NOT NULL,
      rework_min_um INTEGER,
      rework_max_um INTEGER,
      plausible_min_um INTEGER NOT NULL,
      plausible_max_um INTEGER NOT NULL,
      allow_negative INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative IN (0, 1)),
      notes TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lots (
      lot_id TEXT PRIMARY KEY,
      root_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      parent_lot_id TEXT REFERENCES lots(lot_id),
      part_number TEXT NOT NULL REFERENCES part_specs(part_number),
      machine_id TEXT NOT NULL,
      original_quantity INTEGER NOT NULL CHECK (original_quantity > 0),
      available_quantity INTEGER NOT NULL CHECK (available_quantity >= 0),
      inventory_bucket TEXT NOT NULL CHECK (
        inventory_bucket IN ('IN_PROCESS', 'GOOD', 'REWORK', 'SCRAP', 'QUARANTINED', 'RELEASED')
      ),
      status TEXT NOT NULL CHECK (
        status IN (
          'IN_PRODUCTION',
          'VERIFIED_GOOD',
          'IN_REWORK',
          'QUARANTINED',
          'RELEASED',
          'SCRAPPED',
          'SPLIT_COMPLETE',
          'CONTAINMENT_RESOLVED'
        )
      ),
      rework_cycle_count INTEGER NOT NULL DEFAULT 0 CHECK (rework_cycle_count >= 0 AND rework_cycle_count <= 2),
      active_containment_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lots_root_lot_id ON lots(root_lot_id);
    CREATE INDEX IF NOT EXISTS idx_lots_parent_lot_id ON lots(parent_lot_id);
    CREATE INDEX IF NOT EXISTS idx_lots_part_number ON lots(part_number);
    CREATE INDEX IF NOT EXISTS idx_lots_status ON lots(status);
    CREATE INDEX IF NOT EXISTS idx_lots_active_containment ON lots(active_containment_id);

    CREATE TABLE IF NOT EXISTS inspections (
      inspection_id TEXT PRIMARY KEY,
      lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      sample_number INTEGER NOT NULL CHECK (sample_number >= 1),
      seq_num INTEGER NOT NULL CHECK (seq_num >= 1),
      inspection_type TEXT NOT NULL DEFAULT 'HOURLY' CHECK (inspection_type IN ('HOURLY', 'FINAL', 'REWORK')),
      part_number TEXT NOT NULL REFERENCES part_specs(part_number),
      spec_version INTEGER NOT NULL,
      raw_measurement_text TEXT NOT NULL,
      measurement_um INTEGER NOT NULL,
      classification TEXT NOT NULL CHECK (classification IN ('PASS', 'REWORK', 'SCRAP', 'PENDING_REVIEW')),
      provisional_classification TEXT NOT NULL CHECK (provisional_classification IN ('PASS', 'REWORK', 'SCRAP')),
      explanation TEXT NOT NULL,
      is_suspicious INTEGER NOT NULL DEFAULT 0 CHECK (is_suspicious IN (0, 1)),
      review_status TEXT NOT NULL CHECK (review_status IN ('CONFIRMED', 'NEEDS_REVIEW', 'VOIDED')),
      corrects_inspection_id TEXT REFERENCES inspections(inspection_id),
      inspector_id TEXT NOT NULL REFERENCES users(id),
      inspected_at TEXT NOT NULL,
      is_voided INTEGER NOT NULL DEFAULT 0 CHECK (is_voided IN (0, 1)),
      voided_by TEXT REFERENCES users(id),
      voided_at TEXT,
      void_reason TEXT,
      UNIQUE(lot_id, seq_num)
    );
    CREATE INDEX IF NOT EXISTS idx_inspections_lot_seq ON inspections(lot_id, seq_num);
    CREATE INDEX IF NOT EXISTS idx_inspections_lot_time ON inspections(lot_id, inspected_at);
    CREATE INDEX IF NOT EXISTS idx_inspections_corrects ON inspections(corrects_inspection_id);

    CREATE TABLE IF NOT EXISTS lot_movements (
      movement_id TEXT PRIMARY KEY,
      root_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      from_lot_id TEXT REFERENCES lots(lot_id),
      to_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      movement_type TEXT NOT NULL,
      from_bucket TEXT,
      to_bucket TEXT NOT NULL,
      actor_id TEXT REFERENCES users(id),
      reference_id TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_movements_root ON lot_movements(root_lot_id);
    CREATE INDEX IF NOT EXISTS idx_movements_from ON lot_movements(from_lot_id);
    CREATE INDEX IF NOT EXISTS idx_movements_to ON lot_movements(to_lot_id);

    CREATE TABLE IF NOT EXISTS rework_cycles (
      cycle_id TEXT PRIMARY KEY,
      lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      root_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      source_lot_id TEXT REFERENCES lots(lot_id),
      cycle_number INTEGER NOT NULL CHECK (cycle_number >= 1 AND cycle_number <= 2),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'PASSED', 'FAILED_REWORK', 'FORCED_SCRAP', 'SCRAPPED')),
      reinspection_id TEXT REFERENCES inspections(inspection_id),
      outcome TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rework_lot ON rework_cycles(lot_id);
    CREATE INDEX IF NOT EXISTS idx_rework_root ON rework_cycles(root_lot_id);

    CREATE TABLE IF NOT EXISTS containment_events (
      containment_id TEXT PRIMARY KEY,
      root_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      trigger_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      trigger_type TEXT NOT NULL CHECK (
        trigger_type IN ('CONSECUTIVE_SCRAP', 'FAILED_FINAL_INSPECTION', 'INITIAL_QUARANTINE', 'MANUAL')
      ),
      trigger_reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('OPEN', 'SORTING', 'PENDING_APPROVAL', 'CLOSED')),
      affected_quantity INTEGER NOT NULL CHECK (affected_quantity >= 0),
      sorted_good_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sorted_good_quantity >= 0),
      sorted_rework_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sorted_rework_quantity >= 0),
      sorted_scrap_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sorted_scrap_quantity >= 0),
      triggered_by TEXT REFERENCES users(id),
      triggered_at TEXT NOT NULL,
      approved_by TEXT REFERENCES users(id),
      approved_at TEXT,
      approval_notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_containment_status ON containment_events(status);
    CREATE INDEX IF NOT EXISTS idx_containment_root ON containment_events(root_lot_id);
    CREATE INDEX IF NOT EXISTS idx_containment_trigger_lot ON containment_events(trigger_lot_id);

    CREATE TABLE IF NOT EXISTS containment_trigger_inspections (
      containment_id TEXT NOT NULL REFERENCES containment_events(containment_id),
      inspection_id TEXT NOT NULL REFERENCES inspections(inspection_id),
      PRIMARY KEY (containment_id, inspection_id)
    );
    CREATE INDEX IF NOT EXISTS idx_cti_inspection ON containment_trigger_inspections(inspection_id);

    CREATE TABLE IF NOT EXISTS containment_affected_lots (
      id TEXT PRIMARY KEY,
      containment_id TEXT NOT NULL REFERENCES containment_events(containment_id),
      lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      affected_quantity INTEGER NOT NULL CHECK (affected_quantity >= 0),
      previous_bucket TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('QUARANTINED', 'RESOLVED')),
      UNIQUE(containment_id, lot_id)
    );
    CREATE INDEX IF NOT EXISTS idx_cal_containment ON containment_affected_lots(containment_id);
    CREATE INDEX IF NOT EXISTS idx_cal_lot ON containment_affected_lots(lot_id);

    CREATE TABLE IF NOT EXISTS containment_dispositions (
      disposition_id TEXT PRIMARY KEY,
      containment_id TEXT NOT NULL REFERENCES containment_events(containment_id),
      lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      good_quantity INTEGER NOT NULL CHECK (good_quantity >= 0),
      rework_quantity INTEGER NOT NULL CHECK (rework_quantity >= 0),
      scrap_quantity INTEGER NOT NULL CHECK (scrap_quantity >= 0),
      sorted_by TEXT NOT NULL REFERENCES users(id),
      notes TEXT,
      sorted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cdisp_containment ON containment_dispositions(containment_id);

    CREATE TABLE IF NOT EXISTS release_records (
      release_id TEXT PRIMARY KEY,
      lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      root_lot_id TEXT NOT NULL REFERENCES lots(lot_id),
      release_type TEXT NOT NULL CHECK (release_type IN ('STANDARD_RELEASE', 'CONTAINMENT_RELEASE')),
      containment_id TEXT REFERENCES containment_events(containment_id),
      released_quantity INTEGER NOT NULL CHECK (released_quantity > 0),
      decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REVOKED')),
      packed_verified INTEGER NOT NULL DEFAULT 1 CHECK (packed_verified IN (0, 1)),
      approved_by TEXT NOT NULL REFERENCES users(id),
      approved_at TEXT NOT NULL,
      notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_release_lot ON release_records(lot_id, decision);
    CREATE INDEX IF NOT EXISTS idx_release_root ON release_records(root_lot_id);

    CREATE TABLE IF NOT EXISTS dispatch_records (
      dispatch_id TEXT PRIMARY KEY,
      lot_id TEXT NOT NULL,
      decision TEXT NOT NULL CHECK (decision IN ('ALLOW', 'DENY')),
      reason TEXT NOT NULL,
      checked_by_type TEXT NOT NULL CHECK (checked_by_type IN ('DISPATCH_SCANNER', 'INTERNAL_USER')),
      actor_id TEXT,
      checked_at TEXT NOT NULL,
      latency_ms REAL
    );
    CREATE INDEX IF NOT EXISTS idx_dispatch_lot ON dispatch_records(lot_id, checked_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
      audit_id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      reason TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);
}
