import crypto from 'crypto';
import { Db } from './connection';

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(pin, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function seedDatabase(db: Db): void {
  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get('deepa');
  if (existingUser) {
    return;
  }

  const seedTx = db.transaction(() => {
    const seedTime = '2026-11-10T06:00:00+05:30';

    const insertUser = db.prepare(`
      INSERT INTO users (id, username, display_name, role, pin_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertUser.run('USR-DEEPA', 'deepa', 'Deepa', 'inspector', hashPin('1111'), seedTime);
    insertUser.run('USR-SANJAY', 'sanjay', 'Sanjay', 'production_lead', hashPin('2222'), seedTime);
    insertUser.run('USR-VIKRAM', 'vikram', 'Vikram', 'quality_head', hashPin('3333'), seedTime);

    const insertSpec = db.prepare(`
      INSERT INTO part_specs (
        part_number, spec_version, name, dimension_name, unit,
        target_um, tolerance_um, pass_min_um, pass_max_um,
        rework_min_um, rework_max_um, plausible_min_um, plausible_max_um,
        allow_negative, notes, updated_at
      ) VALUES (?, ?, ?, ?, 'mm', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // PN-20417: Hydraulic Valve Body Bore Diameter
    // Target 25.000 ± 0.015 mm => PASS 24.985–25.015, REWORK 24.960–24.984, SCRAP <24.960 or >25.015
    insertSpec.run(
      'PN-20417',
      1,
      'Hydraulic Valve Body Bore Diameter',
      'Bore Diameter',
      25000,
      15,
      24985,
      25015,
      24960,
      24984,
      20000,
      30000,
      0,
      'PASS: 24.985–25.015 mm | REWORK: 24.960–24.984 mm | SCRAP: <24.960 or >25.015 mm',
      seedTime
    );

    // PN-20533: Drive Shaft Pinion Outer Diameter
    // Target 42.000 ± 0.020 mm => PASS 41.980–42.020, REWORK 42.021–42.080, SCRAP <41.980 or >42.080 (assumed upper scrap)
    insertSpec.run(
      'PN-20533',
      1,
      'Drive Shaft Pinion Outer Diameter',
      'Outer Diameter',
      42000,
      20,
      41980,
      42020,
      42021,
      42080,
      35000,
      50000,
      0,
      'PASS: 41.980–42.020 mm | REWORK: 42.021–42.080 mm | SCRAP: <41.980 or >42.080 mm (upper scrap per ASSUMPTIONS.md)',
      seedTime
    );

    // PN-20901: Flange Housing Flatness
    // PASS 0.000–0.030, REWORK 0.031–0.060, SCRAP >0.060, negative rejected
    insertSpec.run(
      'PN-20901',
      1,
      'Flange Housing Flatness',
      'Flatness',
      0,
      30,
      0,
      30,
      31,
      60,
      0,
      5000,
      0,
      'PASS: 0.000–0.030 mm | REWORK: 0.031–0.060 mm | SCRAP: >0.060 mm | Negative values rejected',
      seedTime
    );

    // Seed Lots
    const insertLot = db.prepare(`
      INSERT INTO lots (
        lot_id, root_lot_id, parent_lot_id, part_number, machine_id,
        original_quantity, available_quantity, inventory_bucket, status,
        rework_cycle_count, active_containment_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertLot.run(
      'LOT-901',
      'LOT-901',
      null,
      'PN-20417',
      'M05',
      100,
      100,
      'IN_PROCESS',
      'IN_PRODUCTION',
      0,
      null,
      '2026-11-10T06:30:00+05:30',
      '2026-11-10T09:00:00+05:30'
    );

    insertLot.run(
      'LOT-902',
      'LOT-902',
      null,
      'PN-20533',
      'M09',
      50,
      50,
      'QUARANTINED',
      'QUARANTINED',
      0,
      'CONT-INIT-902',
      '2026-11-10T06:30:00+05:30',
      '2026-11-10T07:00:00+05:30'
    );

    // Seed initial containment event for already-quarantined LOT-902
    db.prepare(`
      INSERT INTO containment_events (
        containment_id, root_lot_id, trigger_lot_id, trigger_type, trigger_reason,
        status, affected_quantity, sorted_good_quantity, sorted_rework_quantity, sorted_scrap_quantity,
        triggered_by, triggered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
    `).run(
      'CONT-INIT-902',
      'LOT-902',
      'LOT-902',
      'INITIAL_QUARANTINE',
      'Pre-existing quarantine on LOT-902 pending 100% containment sort and Quality Head approval',
      'OPEN',
      50,
      'USR-VIKRAM',
      '2026-11-10T07:00:00+05:30'
    );

    db.prepare(`
      INSERT INTO containment_affected_lots (
        id, containment_id, lot_id, affected_quantity, previous_bucket, previous_status, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('CAL-INIT-902', 'CONT-INIT-902', 'LOT-902', 50, 'IN_PROCESS', 'IN_PRODUCTION', 'QUARANTINED');

    // Seed exact historical inspections for LOT-901 (timestamps & timezone preserved!)
    const insertInsp = db.prepare(`
      INSERT INTO inspections (
        inspection_id, lot_id, sample_number, seq_num, inspection_type,
        part_number, spec_version, raw_measurement_text, measurement_um,
        classification, provisional_classification, explanation,
        is_suspicious, review_status, corrects_inspection_id,
        inspector_id, inspected_at, is_voided
      ) VALUES (?, ?, ?, ?, 'HOURLY', ?, 1, ?, ?, ?, ?, ?, 0, 'CONFIRMED', NULL, ?, ?, 0)
    `);

    insertInsp.run(
      'INSP-01',
      'LOT-901',
      1,
      1,
      'PN-20417',
      '25.004',
      25004,
      'PASS',
      'PASS',
      'Measurement 25.004 mm is within PASS tolerance [24.985 mm, 25.015 mm] for PN-20417 v1.',
      'USR-DEEPA',
      '2026-11-10T07:10:00+05:30'
    );

    insertInsp.run(
      'INSP-02',
      'LOT-901',
      2,
      2,
      'PN-20417',
      '24.972',
      24972,
      'REWORK',
      'REWORK',
      'Measurement 24.972 mm falls in REWORK range [24.960 mm, 24.984 mm] for PN-20417 v1.',
      'USR-DEEPA',
      '2026-11-10T08:15:00+05:30'
    );

    insertInsp.run(
      'INSP-03',
      'LOT-901',
      3,
      3,
      'PN-20417',
      '25.028',
      25028,
      'SCRAP',
      'SCRAP',
      'Measurement 25.028 mm exceeds upper PASS limit 25.015 mm for PN-20417 v1 (SCRAP).',
      'USR-DEEPA',
      '2026-11-10T09:00:00+05:30'
    );

    // Seed audit log for initial seed
    db.prepare(`
      INSERT INTO audit_logs (
        audit_id, actor_id, actor_name, actor_role, action,
        entity_type, entity_id, reason, metadata_json, created_at
      ) VALUES (?, NULL, 'SYSTEM', 'system', 'DATABASE_SEEDED', 'system', 'INIT', ?, ?, ?)
    `).run(
      'AUD-SEED-001',
      'Initialized Unit-2 Quality Desk with baseline users, part specs, LOT-901, LOT-902, and INSP-01..03',
      JSON.stringify({ lots: ['LOT-901', 'LOT-902'], inspections: ['INSP-01', 'INSP-02', 'INSP-03'] }),
      seedTime
    );
  }).immediate;

  seedTx();
}
