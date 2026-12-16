export type UserRole = 'inspector' | 'production_lead' | 'quality_head';

export type InventoryBucket =
  | 'IN_PROCESS'
  | 'GOOD'
  | 'REWORK'
  | 'SCRAP'
  | 'QUARANTINED'
  | 'RELEASED';

export type LotStatus =
  | 'IN_PRODUCTION'
  | 'VERIFIED_GOOD'
  | 'IN_REWORK'
  | 'QUARANTINED'
  | 'RELEASED'
  | 'SCRAPPED'
  | 'SPLIT_COMPLETE'
  | 'CONTAINMENT_RESOLVED';

export type InspectionType = 'HOURLY' | 'FINAL' | 'REWORK';

export type Classification = 'PASS' | 'REWORK' | 'SCRAP' | 'PENDING_REVIEW';

export type ConfirmedClassification = 'PASS' | 'REWORK' | 'SCRAP';

export type ReviewStatus = 'CONFIRMED' | 'NEEDS_REVIEW' | 'VOIDED';

export type ContainmentStatus = 'OPEN' | 'SORTING' | 'PENDING_APPROVAL' | 'CLOSED';

export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
}

export interface PartSpecRow {
  part_number: string;
  spec_version: number;
  name: string;
  dimension_name: string;
  unit: string;
  target_um: number | null;
  tolerance_um: number | null;
  pass_min_um: number;
  pass_max_um: number;
  rework_min_um: number | null;
  rework_max_um: number | null;
  plausible_min_um: number;
  plausible_max_um: number;
  allow_negative: number;
  notes: string | null;
  updated_at: string;
}

export interface LotRow {
  lot_id: string;
  root_lot_id: string;
  parent_lot_id: string | null;
  part_number: string;
  machine_id: string;
  original_quantity: number;
  available_quantity: number;
  inventory_bucket: InventoryBucket;
  status: LotStatus;
  rework_cycle_count: number;
  active_containment_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface InspectionRow {
  inspection_id: string;
  lot_id: string;
  sample_number: number;
  seq_num: number;
  inspection_type: InspectionType;
  part_number: string;
  spec_version: number;
  raw_measurement_text: string;
  measurement_um: number;
  classification: Classification;
  provisional_classification: ConfirmedClassification;
  explanation: string;
  is_suspicious: number;
  review_status: ReviewStatus;
  corrects_inspection_id: string | null;
  inspector_id: string;
  inspected_at: string;
  is_voided: number;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
}
