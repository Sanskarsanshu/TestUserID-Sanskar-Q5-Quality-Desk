import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db, openDatabase } from '../src/server/db/connection';
import { initializeSchema } from '../src/server/db/schema';
import { seedDatabase } from '../src/server/db/seed';
import {
  classifyMeasurement,
  parseMeasurementToMicrometers,
} from '../src/server/modules/specifications/classification.service';

describe('Measurement Classification Engine (Exact Micrometer Boundaries)', () => {
  let db: Db;

  beforeEach(() => {
    db = openDatabase(':memory:');
    initializeSchema(db);
    seedDatabase(db);
  });

  afterEach(() => {
    db.close();
  });

  it('classifies every PN-20417 boundary accurately', () => {
    const cases: Array<[string, string]> = [
      ['24.959', 'SCRAP'],
      ['24.960', 'REWORK'],
      ['24.972', 'REWORK'],
      ['24.984', 'REWORK'],
      ['24.985', 'PASS'],
      ['25.000', 'PASS'],
      ['25.015', 'PASS'],
      ['25.016', 'SCRAP'],
      ['25.028', 'SCRAP'],
    ];

    for (const [val, expected] of cases) {
      const res = classifyMeasurement(db, 'PN-20417', val);
      expect(res.classification, `PN-20417 @ ${val}`).toBe(expected);
      expect(res.is_suspicious).toBe(false);
      expect(res.spec_version).toBe(1);
    }
  });

  it('classifies every PN-20533 boundary accurately including assumed upper SCRAP > 42.080', () => {
    const cases: Array<[string, string]> = [
      ['41.979', 'SCRAP'],
      ['41.980', 'PASS'],
      ['42.000', 'PASS'],
      ['42.020', 'PASS'],
      ['42.021', 'REWORK'],
      ['42.080', 'REWORK'],
      ['42.081', 'SCRAP'],
    ];

    for (const [val, expected] of cases) {
      const res = classifyMeasurement(db, 'PN-20533', val);
      expect(res.classification, `PN-20533 @ ${val}`).toBe(expected);
      expect(res.is_suspicious).toBe(false);
    }
  });

  it('classifies every PN-20901 flatness boundary accurately', () => {
    const cases: Array<[string, string]> = [
      ['0.000', 'PASS'],
      ['0.030', 'PASS'],
      ['0.031', 'REWORK'],
      ['0.060', 'REWORK'],
      ['0.061', 'SCRAP'],
    ];

    for (const [val, expected] of cases) {
      const res = classifyMeasurement(db, 'PN-20901', val);
      expect(res.classification, `PN-20901 @ ${val}`).toBe(expected);
    }
  });

  it('rejects negative values, unsupported parts, and excessive precision without silent rounding', () => {
    expect(() => classifyMeasurement(db, 'PN-20901', '-0.001')).toThrow(/Negative measurement/i);
    expect(() => classifyMeasurement(db, 'PN-20417', '-25.000')).toThrow(/Negative measurement/i);
    expect(() => classifyMeasurement(db, 'PN-UNKNOWN', '25.000')).toThrow(/Unsupported part number/i);

    // Must NOT silently round 25.0154 into 25.015 (PASS) or 24.9846 into 24.985 (PASS)
    expect(() => classifyMeasurement(db, 'PN-20417', '25.0154')).toThrow(/Silent rounding is prohibited/i);
    expect(() => classifyMeasurement(db, 'PN-20417', '24.9846')).toThrow(/Silent rounding is prohibited/i);

    expect(parseMeasurementToMicrometers('25.004').um).toBe(25004);
    expect(parseMeasurementToMicrometers('0').um).toBe(0);
  });

  it('flags suspicious typo 250.04 for review without auto-correcting it to 25.004', () => {
    const res = classifyMeasurement(db, 'PN-20417', '250.04');
    expect(res.is_suspicious).toBe(true);
    expect(res.classification).toBe('PENDING_REVIEW');
    expect(res.review_status).toBe('NEEDS_REVIEW');
    expect(res.raw_measurement_text).toBe('250.04');
    expect(res.measurement_um).toBe(250040);
  });
});
