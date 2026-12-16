import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { Classification, ConfirmedClassification, PartSpecRow } from '../../types';

export interface ClassificationResult {
  part_number: string;
  spec_version: number;
  part_name: string;
  dimension_name: string;
  raw_measurement_text: string;
  measurement_um: number;
  measurement_mm: string;
  classification: Classification;
  provisional_classification: ConfirmedClassification;
  is_suspicious: boolean;
  review_status: 'CONFIRMED' | 'NEEDS_REVIEW';
  explanation: string;
  applicable_range: {
    pass_min_mm: string;
    pass_max_mm: string;
    rework_min_mm: string | null;
    rework_max_mm: string | null;
    plausible_min_mm: string;
    plausible_max_mm: string;
  };
}

export function formatUmToMm(um: number): string {
  const sign = um < 0 ? '-' : '';
  const abs = Math.abs(um);
  const whole = Math.floor(abs / 1000);
  const frac = String(abs % 1000).padStart(3, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Exact decimal string/number -> integer micrometers (1 mm = 1000 um).
 * Rejects invalid formats and rejects >3 decimal places so no measurement is
 * ever silently rounded into or out of a passing tolerance band.
 */
export function parseMeasurementToMicrometers(input: string | number): {
  rawText: string;
  um: number;
} {
  if (input === null || input === undefined) {
    throw new AppError(400, 'INVALID_MEASUREMENT', 'Measurement value is required');
  }

  let rawText: string;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new AppError(400, 'INVALID_MEASUREMENT', 'Measurement must be a finite number');
    }
    rawText = String(input);
  } else if (typeof input === 'string') {
    rawText = input.trim();
  } else {
    throw new AppError(400, 'INVALID_MEASUREMENT', 'Measurement must be a number or numeric string');
  }

  if (rawText.length === 0) {
    throw new AppError(400, 'INVALID_MEASUREMENT', 'Measurement cannot be empty');
  }

  // Reject scientific notation or non-decimal strings
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(rawText);
  if (!match) {
    throw new AppError(
      400,
      'INVALID_MEASUREMENT',
      `Invalid decimal measurement format: "${rawText}"`
    );
  }

  const sign = match[1] === '-' ? -1 : 1;
  const wholeStr = match[2];
  const fracStr = match[3] ?? '';

  if (fracStr.length > 3) {
    throw new AppError(
      400,
      'EXCESSIVE_PRECISION',
      `Measurement "${rawText}" exceeds 0.001 mm (1 µm) precision. Silent rounding is prohibited.`
    );
  }

  const wholeNum = Number(wholeStr);
  if (!Number.isSafeInteger(wholeNum) || wholeNum > 1_000_000) {
    throw new AppError(400, 'INVALID_MEASUREMENT', 'Measurement magnitude out of representable bounds');
  }

  const fracPadded = Number(fracStr.padEnd(3, '0'));
  const um = sign * (wholeNum * 1000 + fracPadded);

  return { rawText, um };
}

export function getPartSpec(db: Db, partNumber: string): PartSpecRow {
  const spec = db
    .prepare('SELECT * FROM part_specs WHERE part_number = ?')
    .get(partNumber) as PartSpecRow | undefined;

  if (!spec) {
    throw new AppError(400, 'UNSUPPORTED_PART_NUMBER', `Unsupported part number: ${partNumber}`);
  }
  return spec;
}

export function listPartSpecs(db: Db): PartSpecRow[] {
  return db.prepare('SELECT * FROM part_specs ORDER BY part_number ASC').all() as PartSpecRow[];
}

export function classifyMeasurement(
  db: Db,
  partNumber: string,
  measurementInput: string | number
): ClassificationResult {
  if (!partNumber || typeof partNumber !== 'string') {
    throw new AppError(400, 'INVALID_PART_NUMBER', 'Part number is required');
  }

  const spec = getPartSpec(db, partNumber.trim());
  const { rawText, um } = parseMeasurementToMicrometers(measurementInput);

  if (um < 0 && spec.allow_negative === 0) {
    throw new AppError(
      400,
      'NEGATIVE_MEASUREMENT_REJECTED',
      `Negative measurement (${rawText} mm) is not permitted for ${spec.part_number} (${spec.dimension_name}).`
    );
  }

  const mmFormatted = formatUmToMm(um);
  const passRangeStr = `[${formatUmToMm(spec.pass_min_um)} mm, ${formatUmToMm(spec.pass_max_um)} mm]`;
  const reworkRangeStr =
    spec.rework_min_um !== null && spec.rework_max_um !== null
      ? `[${formatUmToMm(spec.rework_min_um)} mm, ${formatUmToMm(spec.rework_max_um)} mm]`
      : null;

  let provisional: ConfirmedClassification;
  let baseExplanation: string;

  if (um >= spec.pass_min_um && um <= spec.pass_max_um) {
    provisional = 'PASS';
    baseExplanation = `Measurement ${mmFormatted} mm is within PASS tolerance ${passRangeStr} for ${spec.part_number} v${spec.spec_version}.`;
  } else if (
    spec.rework_min_um !== null &&
    spec.rework_max_um !== null &&
    um >= spec.rework_min_um &&
    um <= spec.rework_max_um
  ) {
    provisional = 'REWORK';
    baseExplanation = `Measurement ${mmFormatted} mm falls in REWORK range ${reworkRangeStr} for ${spec.part_number} v${spec.spec_version}.`;
  } else {
    provisional = 'SCRAP';
    if (um < spec.pass_min_um) {
      const lowerLimit =
        spec.rework_min_um !== null && spec.rework_min_um < spec.pass_min_um
          ? spec.rework_min_um
          : spec.pass_min_um;
      baseExplanation = `Measurement ${mmFormatted} mm is below minimum acceptable limit ${formatUmToMm(lowerLimit)} mm for ${spec.part_number} v${spec.spec_version} (SCRAP).`;
    } else {
      const upperLimit =
        spec.rework_max_um !== null && spec.rework_max_um > spec.pass_max_um
          ? spec.rework_max_um
          : spec.pass_max_um;
      baseExplanation = `Measurement ${mmFormatted} mm exceeds upper limit ${formatUmToMm(upperLimit)} mm for ${spec.part_number} v${spec.spec_version} (SCRAP).`;
    }
  }

  const isSuspicious = um < spec.plausible_min_um || um > spec.plausible_max_um;
  const classification: Classification = isSuspicious ? 'PENDING_REVIEW' : provisional;
  const reviewStatus: 'CONFIRMED' | 'NEEDS_REVIEW' = isSuspicious ? 'NEEDS_REVIEW' : 'CONFIRMED';

  const explanation = isSuspicious
    ? `SUSPICIOUS MEASUREMENT FLAGGED FOR REVIEW: Entered value ${rawText} mm is outside plausibility bounds [${formatUmToMm(spec.plausible_min_um)} mm, ${formatUmToMm(spec.plausible_max_um)} mm] for ${spec.part_number}. Value preserved verbatim without auto-correction; does not count as confirmed SCRAP until reviewed.`
    : baseExplanation;

  return {
    part_number: spec.part_number,
    spec_version: spec.spec_version,
    part_name: spec.name,
    dimension_name: spec.dimension_name,
    raw_measurement_text: rawText,
    measurement_um: um,
    measurement_mm: mmFormatted,
    classification,
    provisional_classification: provisional,
    is_suspicious: isSuspicious,
    review_status: reviewStatus,
    explanation,
    applicable_range: {
      pass_min_mm: formatUmToMm(spec.pass_min_um),
      pass_max_mm: formatUmToMm(spec.pass_max_um),
      rework_min_mm: spec.rework_min_um !== null ? formatUmToMm(spec.rework_min_um) : null,
      rework_max_mm: spec.rework_max_um !== null ? formatUmToMm(spec.rework_max_um) : null,
      plausible_min_mm: formatUmToMm(spec.plausible_min_um),
      plausible_max_mm: formatUmToMm(spec.plausible_max_um),
    },
  };
}
