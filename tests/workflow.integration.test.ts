import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app';
import { AppConfig, loadConfig } from '../src/server/config';
import { Db, openDatabase } from '../src/server/db/connection';
import { initializeSchema } from '../src/server/db/schema';
import { seedDatabase } from '../src/server/db/seed';

const TEST_DISPATCH_KEY = 'test-dispatch-secret-key-999';

function createTestEnv() {
  const db = openDatabase(':memory:');
  initializeSchema(db);
  seedDatabase(db);
  const config: AppConfig = loadConfig({
    databasePath: ':memory:',
    dispatchApiKey: TEST_DISPATCH_KEY,
    cookieSecure: false,
    nodeEnv: 'test',
  });
  const app = createApp(db, config);
  return { db, app, config };
}

async function loginAs(app: ReturnType<typeof createApp>, username: string, pin: string) {
  const agent = request.agent(app);
  const res = await agent.post('/auth/login').send({ username, pin }).expect(200);
  expect(res.body.user.username).toBe(username);
  return agent;
}

describe('Quality Inspection & Scrap Containment Desk — Full Business Rules Integration', () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const env = createTestEnv();
    db = env.db;
    app = env.app;
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // already closed in DB failure test
    }
  });

  it('preserves exact seeded data: LOT-901 not quarantined by single SCRAP; LOT-902 quarantined & denied', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');

    const lot901 = await deepa.get('/lots/LOT-901').expect(200);
    expect(lot901.body.lot.status).toBe('IN_PRODUCTION');
    expect(lot901.body.lot.available_quantity).toBe(100);
    expect(lot901.body.inspections).toHaveLength(3);
    expect(lot901.body.inspections[0]).toMatchObject({
      inspection_id: 'INSP-01',
      raw_measurement_text: '25.004',
      classification: 'PASS',
      inspected_at: '2026-11-10T07:10:00+05:30',
    });
    expect(lot901.body.inspections[1]).toMatchObject({
      inspection_id: 'INSP-02',
      raw_measurement_text: '24.972',
      classification: 'REWORK',
      inspected_at: '2026-11-10T08:15:00+05:30',
    });
    expect(lot901.body.inspections[2]).toMatchObject({
      inspection_id: 'INSP-03',
      raw_measurement_text: '25.028',
      classification: 'SCRAP',
      inspected_at: '2026-11-10T09:00:00+05:30',
    });

    // LOT-902 is quarantined and denied dispatch
    const check902 = await request(app)
      .get('/dispatch/check/LOT-902')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(check902.body.decision).toBe('DENY');
    expect(check902.body.reason).toMatch(/quarantine/i);
  });

  it('handles suspicious typo 250.04 without triggering quarantine, allows void with reason, and links correction', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');

    // LOT-901 already has INSP-03 = SCRAP. Submitting 250.04 MUST NOT trigger 2nd consecutive SCRAP quarantine!
    const susRes = await deepa
      .post('/inspections')
      .send({ lot_id: 'LOT-901', measurement: '250.04' })
      .expect(201);

    expect(susRes.body.inspection.classification).toBe('PENDING_REVIEW');
    expect(susRes.body.inspection.is_suspicious).toBe(true);
    expect(susRes.body.inspection.raw_measurement_text).toBe('250.04');
    expect(susRes.body.containment_triggered).toBeNull();

    // Verify LOT-901 is still IN_PRODUCTION
    const lotAfterSus = await deepa.get('/lots/LOT-901').expect(200);
    expect(lotAfterSus.body.lot.status).toBe('IN_PRODUCTION');

    // Void requires a mandatory reason
    const susId = susRes.body.inspection.inspection_id;
    await deepa.post(`/inspections/${susId}/void`).send({ reason: '' }).expect(400);

    const voidRes = await deepa
      .post(`/inspections/${susId}/void`)
      .send({ reason: 'Decimal typo: entered 250.04 instead of 25.004' })
      .expect(200);
    expect(voidRes.body.inspection.is_voided).toBe(true);

    // Record corrected inspection linked to original
    const corrRes = await deepa
      .post('/inspections')
      .send({
        lot_id: 'LOT-901',
        measurement: '25.004',
        corrects_inspection_id: susId,
      })
      .expect(201);
    expect(corrRes.body.inspection.classification).toBe('PASS');
    expect(corrRes.body.inspection.corrects_inspection_id).toBe(susId);

    // Original voided record permanently preserved in DB
    const origCheck = await deepa.get(`/inspections/${susId}`).expect(200);
    expect(origCheck.body.inspection.raw_measurement_text).toBe('250.04');
    expect(origCheck.body.inspection.is_voided).toBe(true);
  });

  it('enforces consecutive SCRAP quarantine, PASS/REWORK reset, voided non-counting, and blocks voiding active trigger', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');
    const vikram = await loginAs(app, 'vikram', '3333');

    await vikram
      .post('/lots')
      .send({ lot_id: 'LOT-SCRAP-TEST', part_number: 'PN-20417', machine_id: 'M01', quantity: 60 })
      .expect(201);

    // 1st SCRAP -> no quarantine
    const s1 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.025' }).expect(201);
    expect(s1.body.containment_triggered).toBeNull();

    // PASS resets consecutive SCRAP streak
    const p1 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.000' }).expect(201);
    expect(p1.body.classification.classification).toBe('PASS');

    // SCRAP -> REWORK resets streak -> SCRAP -> still only 1 consecutive SCRAP
    const s2 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.030' }).expect(201);
    expect(s2.body.containment_triggered).toBeNull();
    await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '24.970' }).expect(201); // REWORK

    const s3 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.030' }).expect(201);
    expect(s3.body.containment_triggered).toBeNull();

    // Void s3 so it does not count as confirmed SCRAP
    await deepa
      .post(`/inspections/${s3.body.inspection.inspection_id}/void`)
      .send({ reason: 'Gauge calibration drift' })
      .expect(200);

    // Next SCRAP is only #1 consecutive because s3 was voided -> no quarantine yet
    const s4 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.031' }).expect(201);
    expect(s4.body.containment_triggered).toBeNull();

    // 2nd consecutive confirmed SCRAP -> AUTOMATIC QUARANTINE!
    const s5 = await deepa.post('/inspections').send({ lot_id: 'LOT-SCRAP-TEST', measurement: '25.032' }).expect(201);
    expect(s5.body.containment_triggered).not.toBeNull();
    expect(s5.body.containment_triggered.trigger_type).toBe('CONSECUTIVE_SCRAP');

    const lotState = await deepa.get('/lots/LOT-SCRAP-TEST').expect(200);
    expect(lotState.body.lot.status).toBe('QUARANTINED');

    // Inspector MUST NOT be able to void containment-triggering inspection s5 or s4!
    const voidBlocked = await deepa
      .post(`/inspections/${s5.body.inspection.inspection_id}/void`)
      .send({ reason: 'Trying to erase trigger' })
      .expect(409);
    expect(voidBlocked.body.error).toBe('CONTAINMENT_TRIGGER_LOCKED');
  });

  it('triggers automatic quarantine on failed FINAL inspection (both REWORK and SCRAP)', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');
    const vikram = await loginAs(app, 'vikram', '3333');

    await vikram
      .post('/lots')
      .send({ lot_id: 'LOT-FINAL-RW', part_number: 'PN-20417', machine_id: 'M02', quantity: 50 })
      .expect(201);

    // REWORK during FINAL inspection triggers quarantine!
    const res = await deepa
      .post('/inspections')
      .send({ lot_id: 'LOT-FINAL-RW', measurement: '24.970', inspection_type: 'FINAL' })
      .expect(201);

    expect(res.body.inspection.classification).toBe('REWORK');
    expect(res.body.containment_triggered).not.toBeNull();
    expect(res.body.containment_triggered.trigger_type).toBe('FAILED_FINAL_INSPECTION');

    const check = await request(app)
      .get('/dispatch/check/LOT-FINAL-RW')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(check.body.decision).toBe('DENY');
  });

  it('enforces atomic lot splitting, quantity conservation, genealogy, and prevents concurrent overselling', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');

    // Invalid splits rejected
    await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 0, rework_quantity: 0, scrap_quantity: 0 })
      .expect(400);
    await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: -5, rework_quantity: 10, scrap_quantity: 0 })
      .expect(400);
    await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 101, rework_quantity: 0, scrap_quantity: 0 })
      .expect(409);

    // Concurrent split attempts requesting 60 each from 100 available -> ONLY ONE succeeds, ZERO overselling!
    const [r1, r2] = await Promise.all([
      deepa.post('/lots/LOT-901/split').send({ good_quantity: 60, rework_quantity: 0, scrap_quantity: 0 }),
      deepa.post('/lots/LOT-901/split').send({ good_quantity: 60, rework_quantity: 0, scrap_quantity: 0 }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // Split remaining 40 into 37 GOOD + 3 REWORK
    await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 37, rework_quantity: 3, scrap_quantity: 0 })
      .expect(201);

    // Verify genealogy & conservation: 0 + 60 + 37 + 3 = 100 (zero double-counting!)
    const gen = await deepa.get('/lots/LOT-901/genealogy').expect(200);
    expect(gen.body.inventory.original_quantity).toBe(100);
    expect(gen.body.inventory.total_accounted).toBe(100);
    expect(gen.body.inventory.conserved).toBe(true);
    expect(gen.body.inventory.buckets.GOOD).toBe(97);
    expect(gen.body.inventory.buckets.REWORK).toBe(3);
    expect(gen.body.inventory.buckets.IN_PROCESS).toBe(0);
    expect(gen.body.tree.children).toHaveLength(3);

    // Splitting alone NEVER makes a child lot dispatchable!
    const dispatchCheck = await request(app)
      .get('/dispatch/check/LOT-901-GD1')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(dispatchCheck.body.decision).toBe('DENY');
    expect(dispatchCheck.body.reason).toMatch(/not explicitly released/i);
  });

  it('enforces max 2 rework cycles, preserves rework history across splits, and forces SCRAP on 3rd failure', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');

    // Split 10 parts into rework (Cycle 1)
    const split1 = await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 0, rework_quantity: 10, scrap_quantity: 0 })
      .expect(201);
    const rwLotId = split1.body.children[0].lot_id;
    expect(split1.body.children[0].rework_cycle_count).toBe(1);

    // Split the rework lot into 4 GOOD (passing check) and 6 still needing another rework (Cycle 2!)
    // Rework history MUST survive splitting!
    const subSplit = await deepa
      .post(`/lots/${rwLotId}/split`)
      .send({ good_quantity: 4, rework_quantity: 6, scrap_quantity: 0 })
      .expect(201);

    const subGood = subSplit.body.children.find((c: { inventory_bucket: string }) => c.inventory_bucket === 'GOOD');
    const subRw2 = subSplit.body.children.find((c: { inventory_bucket: string }) => c.inventory_bucket === 'REWORK');
    expect(subGood.rework_cycle_count).toBe(1); // preserved, NOT reset to 0!
    expect(subRw2.rework_cycle_count).toBe(2); // entered cycle 2!

    // Attempting to split subRw2 into a 3rd rework lot must be BLOCKED!
    await deepa
      .post(`/lots/${subRw2.lot_id}/split`)
      .send({ good_quantity: 0, rework_quantity: 2, scrap_quantity: 0 })
      .expect(400);

    // Failing reinspection after Cycle 2 forces terminal SCRAP!
    const failCycle2 = await deepa
      .post(`/lots/${subRw2.lot_id}/rework/complete`)
      .send({ measurement: '24.970' }) // REWORK range -> but cycle 2 already exhausted!
      .expect(200);

    expect(failCycle2.body.outcome).toBe('FORCED_SCRAP');
    expect(failCycle2.body.classification).toBe('SCRAP');
    expect(failCycle2.body.lot.status).toBe('SCRAPPED');
    expect(failCycle2.body.lot.inventory_bucket).toBe('SCRAP');

    // Also test a successful reinspection on a fresh cycle-1 rework lot -> moves to VERIFIED_GOOD
    const split2 = await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 0, rework_quantity: 5, scrap_quantity: 0 })
      .expect(201);
    const rwPassId = split2.body.children[0].lot_id;

    const passRework = await deepa
      .post(`/lots/${rwPassId}/rework/complete`)
      .send({ measurement: '25.002' })
      .expect(200);
    expect(passRework.body.outcome).toBe('PASSED');
    expect(passRework.body.lot.status).toBe('VERIFIED_GOOD');
    expect(passRework.body.lot.rework_cycle_count).toBe(1);
  });

  it('implements the critical 40/60 pre-release scenario and blocks post-containment child lots', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');
    const sanjay = await loginAs(app, 'sanjay', '2222');
    const vikram = await loginAs(app, 'vikram', '3333');

    // Start with LOT-901 (100 parts, already has 1 SCRAP INSP-03).
    // Split 40 verified good parts (LOT-901-GD1) and also split 10 good parts (LOT-901-GD2) that stay UNRELEASED.
    const split40 = await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 40, rework_quantity: 0, scrap_quantity: 0, notes: 'First 40 good parts packed' })
      .expect(201);
    const lot40Id = split40.body.children[0].lot_id; // LOT-901-GD1

    const split10Unreleased = await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 10, rework_quantity: 0, scrap_quantity: 0, notes: '10 good parts not yet released' })
      .expect(201);
    const lot10Id = split10Unreleased.body.children[0].lot_id; // LOT-901-GD2

    // Inspector & Production Lead CANNOT release LOT-901-GD1!
    await deepa.post(`/lots/${lot40Id}/release`).send({ packed_verified: true }).expect(403);
    await sanjay.post(`/lots/${lot40Id}/release`).send({ packed_verified: true }).expect(403);

    // Quality Head (Vikram) explicitly releases & packs LOT-901-GD1 BEFORE defect containment!
    await vikram
      .post(`/lots/${lot40Id}/release`)
      .send({ packed_verified: true, notes: '40 verified good parts packed for shipment' })
      .expect(200);

    // Now a 2nd consecutive SCRAP occurs on LOT-901 -> triggers automatic quarantine!
    const triggerRes = await deepa
      .post('/inspections')
      .send({ lot_id: 'LOT-901', measurement: '25.035' })
      .expect(201);

    expect(triggerRes.body.containment_triggered).not.toBeNull();
    expect(triggerRes.body.containment_triggered.exempt_released_lots).toContain(lot40Id);
    expect(triggerRes.body.containment_triggered.affected_lots).toContain('LOT-901');
    expect(triggerRes.body.containment_triggered.affected_lots).toContain(lot10Id);
    // Affected quantity = 50 remaining on LOT-901 + 10 unreleased on LOT-901-GD2 = 60 parts!
    expect(triggerRes.body.containment_triggered.affected_quantity).toBe(60);

    // Previously released & packed 40 parts -> ALLOW!
    const check40 = await request(app)
      .get(`/dispatch/check/${lot40Id}`)
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(check40.body.decision).toBe('ALLOW');
    expect(check40.body.quantity).toBe(40);

    // Remaining 50 on LOT-901 -> DENY!
    const checkParent = await request(app)
      .get('/dispatch/check/LOT-901')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(checkParent.body.decision).toBe('DENY');

    // Unreleased child LOT-901-GD2 (10 parts) inherited quarantine -> DENY!
    const check10 = await request(app)
      .get(`/dispatch/check/${lot10Id}`)
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(check10.body.decision).toBe('DENY');

    // Splitting quarantined LOT-901 post-containment is BLOCKED
    await deepa
      .post('/lots/LOT-901/split')
      .send({ good_quantity: 5, rework_quantity: 0, scrap_quantity: 0 })
      .expect(409);

    // Even if a rogue post-containment child lot existed with a release record after containment trigger,
    // dispatch MUST still fail closed with DENY!
    const nowPlus = new Date(Date.now() + 5000).toISOString();
    db.prepare(`
      INSERT INTO lots (
        lot_id, root_lot_id, parent_lot_id, part_number, machine_id,
        original_quantity, available_quantity, inventory_bucket, status,
        rework_cycle_count, active_containment_id, created_at, updated_at
      ) VALUES ('LOT-901-BYPASS', 'LOT-901', 'LOT-901', 'PN-20417', 'M05', 5, 5, 'RELEASED', 'RELEASED', 0, NULL, ?, ?)
    `).run(nowPlus, nowPlus);
    db.prepare('UPDATE lots SET available_quantity = available_quantity - 5 WHERE lot_id = ?').run('LOT-901');
    db.prepare(`
      INSERT INTO release_records (
        release_id, lot_id, root_lot_id, release_type, containment_id,
        released_quantity, decision, packed_verified, approved_by, approved_at
      ) VALUES ('REL-ROGUE', 'LOT-901-BYPASS', 'LOT-901', 'STANDARD_RELEASE', NULL, 5, 'APPROVED', 1, 'USR-VIKRAM', ?)
    `).run(nowPlus);

    const checkBypass = await request(app)
      .get('/dispatch/check/LOT-901-BYPASS')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(checkBypass.body.decision).toBe('DENY');
    expect(checkBypass.body.reason).toMatch(/unresolved ancestor containment/i);
  });

  it('enforces 100% containment sort reconciliation and Quality Head-only release without affecting unrelated quarantined lots', async () => {
    const deepa = await loginAs(app, 'deepa', '1111');
    const vikram = await loginAs(app, 'vikram', '3333');

    // Create another quarantined lot to confirm releasing LOT-902 never touches unrelated quarantine
    await vikram
      .post('/lots')
      .send({ lot_id: 'LOT-OTHER-Q', part_number: 'PN-20417', machine_id: 'M07', quantity: 20 })
      .expect(201);
    await deepa
      .post('/inspections')
      .send({ lot_id: 'LOT-OTHER-Q', measurement: '25.050', inspection_type: 'FINAL' })
      .expect(201);

    // Partial sort on LOT-902 (30 of 50)
    await deepa
      .post('/lots/LOT-902/containment-sort')
      .send({ good_quantity: 25, rework_quantity: 3, scrap_quantity: 2 })
      .expect(201);

    // Incomplete sort CANNOT be released even by Quality Head!
    await vikram.post('/lots/LOT-902/release').send({}).expect(409);

    // Over-sorting (21 more when only 20 remain) is rejected!
    await deepa
      .post('/lots/LOT-902/containment-sort')
      .send({ good_quantity: 21, rework_quantity: 0, scrap_quantity: 0 })
      .expect(400);

    // Complete remaining 20 parts (total 40 good, 5 rework, 5 scrap = 50/50 = 100%)
    const sortDone = await deepa
      .post('/lots/LOT-902/containment-sort')
      .send({ good_quantity: 15, rework_quantity: 2, scrap_quantity: 3 })
      .expect(201);
    expect(sortDone.body.containment.status).toBe('PENDING_APPROVAL');
    expect(sortDone.body.containment.remaining_to_sort).toBe(0);

    // Inspector cannot approve release!
    await deepa.post('/lots/LOT-902/release').send({}).expect(403);

    // Quality Head approves release!
    const relRes = await vikram
      .post('/lots/LOT-902/release')
      .send({ notes: '100% sort verified' })
      .expect(200);

    expect(relRes.body.containment.status).toBe('CLOSED');
    expect(relRes.body.inventory.conserved).toBe(true);
    expect(relRes.body.inventory.buckets.RELEASED).toBe(40);
    expect(relRes.body.inventory.buckets.REWORK).toBe(5);
    expect(relRes.body.inventory.buckets.SCRAP).toBe(5);

    const releasedChildId = relRes.body.releases[0].lot_id;
    const allowRes = await request(app)
      .get(`/dispatch/check/${releasedChildId}`)
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(allowRes.body.decision).toBe('ALLOW');
    expect(allowRes.body.quantity).toBe(40);

    // Unrelated LOT-OTHER-Q remains QUARANTINED and DENIED
    const otherCheck = await request(app)
      .get('/dispatch/check/LOT-OTHER-Q')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(otherCheck.body.decision).toBe('DENY');
  });

  it('enforces dispatch API key auth, read-only scanner restrictions, unknown lot DENY, and DB failure fail-closed DENY', async () => {
    // Missing or wrong API key -> 401 + DENY
    const noKey = await request(app).get('/dispatch/check/LOT-901').expect(401);
    expect(noKey.body.decision).toBe('DENY');

    const badKey = await request(app)
      .get('/dispatch/check/LOT-901')
      .set('X-API-Key', 'wrong-key')
      .expect(401);
    expect(badKey.body.decision).toBe('DENY');

    // Unknown lot -> DENY
    const unknown = await request(app)
      .get('/dispatch/check/LOT-DOES-NOT-EXIST')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(200);
    expect(unknown.body.decision).toBe('DENY');

    // Dispatch scanner CANNOT call write endpoints or non-dispatch routes
    await request(app)
      .post('/dispatch/check/LOT-901')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(403);

    await request(app)
      .post('/lots/LOT-901/split')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .send({ good_quantity: 10 })
      .expect(403);

    await request(app)
      .post('/lots/LOT-902/release')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .send({})
      .expect(403);

    // Database failure -> MUST fail closed with 503 + DENY (never ALLOW!)
    db.close();
    const dbDown = await request(app)
      .get('/dispatch/check/LOT-901')
      .set('X-API-Key', TEST_DISPATCH_KEY)
      .expect(503);
    expect(dbDown.body.decision).toBe('DENY');
    expect(dbDown.body.reason).toMatch(/fail-closed/i);
  });
});
