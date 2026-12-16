# Engineering Assumptions — Quality Inspection & Scrap Containment Desk

This document explicitly records every assumption made where the assessment brief was ambiguous or silent. None of these assumptions are presented as explicitly mandated requirements.

---

## 1. PN-20533 Upper SCRAP Boundary

- **Observation**: The assignment specifies `PN-20533` (Drive Shaft Pinion Outer Diameter, Target `42.000 mm ± 0.020 mm`) as:
  - `PASS`: `41.980 mm` to `42.020 mm` inclusive
  - `REWORK`: `42.021 mm` to `42.080 mm` inclusive
  - `SCRAP`: Below `41.980 mm`
  - Values strictly above `42.080 mm` are not explicitly stated in the original brief (though referenced in extended boundary examples).
- **Assumption**: Any measurement strictly above `42.080 mm` (i.e., `>= 42.081 mm` / `42081 µm`) is classified as **`SCRAP`** because excess material beyond the reworkable oversize limit (`42.080 mm`) cannot be economically or safely reworked within process limits.

---

## 2. Measurement Resolution & Precision Policy

- **Observation**: All specified boundaries use 3 decimal places in millimeters (`0.001 mm` = `1 µm`), such as `24.984` vs `24.985` and `42.020` vs `42.021`.
- **Assumption**:
  - Dimensional metrology resolution is **0.001 mm (1 micrometer)**, represented internally as exact signed integers (`measurement_um`).
  - Inputs with up to 3 decimal places (e.g., `25`, `25.0`, `25.004`) are parsed cleanly without floating-point arithmetic.
  - Inputs with **more than 3 decimal places** (e.g., `25.0154` or `24.9846`) are **rejected with HTTP 400** rather than silently rounded. Silent rounding could erroneously convert an out-of-tolerance part into a `PASS` or mask a defect.

---

## 3. Negative Measurement Handling

- **Observation**: `PN-20901` (Flange Housing Flatness) defines `PASS` from `0.000 mm` to `0.030 mm` and states negative values should be rejected unless explicitly allowed by a specification.
- **Assumption**: All three seeded specifications (`PN-20417`, `PN-20533`, `PN-20901`) have `allow_negative = 0`. Any negative measurement (and `0.000 mm` or negative for physical bore/outer diameters `PN-20417` and `PN-20533`, though `0.000` is below plausibility for diameters and rejected/flagged) is strictly rejected for negative values (`< 0`) with HTTP `400 Bad Request`.

---

## 4. Configurable Plausibility Thresholds (Suspicious Typo Detection)

- **Observation**: The brief cites entering `250.04 mm` instead of `25.004 mm` as a decimal-shift typo that must be flagged for review rather than immediately triggering quarantine, without prescribing a universal numeric formula.
- **Assumption**: Plausibility limits are stored per part specification in `part_specs` (`plausible_min_um`, `plausible_max_um`) and can be updated without code changes:
  - `PN-20417` (Target `25.000 mm`): plausible range `20.000 mm` – `30.000 mm` (`±5 mm`). `250.04 mm` falls far outside and is flagged `NEEDS_REVIEW`.
  - `PN-20533` (Target `42.000 mm`): plausible range `35.000 mm` – `50.000 mm`.
  - `PN-20901` (Flatness `0.000–0.060 mm`): plausible range `0.000 mm` – `5.000 mm`.
- Unconfirmed suspicious readings are stored verbatim with `classification = 'PENDING_REVIEW'` and `review_status = 'NEEDS_REVIEW'`. They do **not** increment or reset the consecutive-SCRAP counter until explicitly confirmed (`POST /inspections/:id/confirm`) or voided (`POST /inspections/:id/void`).

---

## 5. Seeded Data & Initial Inventory Accounting

- **Observation**: The seed data defines `LOT-901` (`100` parts, `IN_PRODUCTION`) with three hourly sample inspections (`INSP-01` PASS, `INSP-02` REWORK, `INSP-03` SCRAP) and `LOT-902` (`50` parts, `QUARANTINED`), and instructs not to invent unsupported inventory movements.
- **Assumption**:
  - `LOT-901` starts with `original_quantity = 100`, `available_quantity = 100`, `inventory_bucket = 'IN_PROCESS'`, `status = 'IN_PRODUCTION'`. The three seeded sample inspections are recorded as quality sampling measurements without fabricating unrequested lot splits.
  - `LOT-902` starts with `original_quantity = 50`, `available_quantity = 50`, `inventory_bucket = 'QUARANTINED'`, `status = 'QUARANTINED'`, linked to a single seeded open containment event (`CONT-INIT-902`, `affected_quantity = 50`, `status = 'OPEN'`) so that `LOT-902` is immediately visible in the Containment Desk, denied by dispatch, and can be sorted and released by Vikram through the standard workflow.

---

## 6. Previously Released Good Inventory Exception (40/60 Policy)

- **Observation**: Production Lead Sanjay expects already-verified, released, and packed parts (40 parts) to ship even if a later defect quarantines the remaining 60 parts, whereas Quality Head Vikram requires quarantining all affected remaining inventory.
- **Assumption**:
  - A child lot is exempt from a parent/ancestor containment event `C` (triggered at `T_c`) **if and only if**:
    1. It was explicitly split out **before** `T_c` (`lot.created_at < T_c`),
    2. It has an immutable, approved `release_records` entry signed by a `quality_head` with `approved_at < T_c` and `packed_verified = 1`,
    3. Its current bucket/status is `RELEASED`, and
    4. It is not itself listed in `containment_affected_lots` for `C`.
  - Simply splitting a lot into a `GOOD` child lot **never** grants dispatch eligibility without explicit Quality Head release approval.
  - Any unreleased child lot created before `T_c` inherits quarantine immediately when `C` triggers.
  - Any missing, revoked, or post-containment release record fails closed with `DENY`.

---

## 7. Release Authorization Scope

- **Assumption** (per project specification): Only the `quality_head` role (Vikram) can approve lot releases — covering both ordinary pre-quarantine good inventory releases (`STANDARD_RELEASE`) and post-containment releases (`CONTAINMENT_RELEASE`). Inspectors (`Deepa`) and Production Leads (`Sanjay`) cannot call `POST /lots/:id/release`.

---

## 8. Final Inspection Quarantine Rule

- **Assumption** (per project specification): Any confirmed non-`PASS` classification (`REWORK` or `SCRAP`) recorded with `inspection_type = 'FINAL'` automatically triggers a containment event and quarantines the lot and its unreleased descendants.

---

## 9. Containment-Triggering Inspection Void Protection

- **Assumption** (per project specification): While inspectors can void mistaken inspections with a mandatory reason, any inspection linked to an **active** containment event (`status != 'CLOSED'`) cannot be voided by an inspector (`409 Conflict`). This prevents bypassing quarantine by retroactively erasing triggering evidence.

---

## 10. Post-Containment Sort Disposition Structure

- **Assumption**: When a Quality Head approves a completed 100% containment sort for a quarantined lot `L`:
  - If **100% of sorted parts are GOOD** (`rework == 0` and `scrap == 0`), lot `L` transitions directly to `RELEASED` with an immutable `CONTAINMENT_RELEASE` record so `L` itself becomes dispatchable.
  - If sorted parts include **mixed dispositions** (good + rework and/or scrap), `L` atomically splits its `available_quantity` to `0` (`status = 'CONTAINMENT_RESOLVED'`) and creates traceable child lots (`-GD#` as `RELEASED` with `CONTAINMENT_RELEASE`, `-RW#` as `REWORK` incrementing `rework_cycle_count` — or terminal `SCRAP` if `rework_cycle_count >= 2`, and `-SC#` as `SCRAP`). Quantity conservation (`SUM(available_quantity) == root.original_quantity`) holds identically in both cases.

---

## 11. Dispatch Verification in the Internal UI vs. Dispatch Gate PC

- **Observation**: The Dispatch Gate PC authenticates via a server-side `DISPATCH_API_KEY` on `GET /dispatch/check/:lot_id`, and secrets must never be exposed to frontend code.
- **Assumption**: The internal web UI's Dispatch Verification screen calls a session-authenticated read-only endpoint (`GET /dispatch/internal/check/:lot_id`) backed by the **exact same** fail-closed authorization service function, keeping `DISPATCH_API_KEY` strictly on the server while giving Sanjay, Vikram, and Deepa live dispatch checks.
