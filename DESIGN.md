# System Design — Quality Inspection & Scrap Containment Desk

## 1. Architecture Overview

The **Quality Inspection & Scrap Containment Desk** for Plant Unit-2 is built as a **single-origin modular monolith** running on `0.0.0.0:8080` so both local operators and LAN workstations (including the dispatch gate PC) can access it reliably without microservices, message brokers, or external database infrastructure.

- **Backend**: Node.js + TypeScript + Express.js
- **Database**: SQLite via `better-sqlite3` with WAL mode (`PRAGMA journal_mode = WAL`), strict foreign keys (`PRAGMA foreign_keys = ON`), and `PRAGMA busy_timeout = 5000`
- **Validation**: Zod schemas on all incoming API payloads and query parameters
- **Frontend**: React + TypeScript + Vite + Tailwind CSS (served directly by Express from `dist/client` in production on port 8080, and proxied cleanly in local development)
- **Testing**: Vitest + Supertest for unit, API integration, concurrency, and latency benchmark tests

### Request & Serving Architecture

```
Browser (LAN / Localhost:8080) ──┐
                                 ├──► Express Server (0.0.0.0:8080)
Dispatch Gate PC (X-API-Key) ────┘       ├─ Static SPA (dist/client, hash-routed #/...)
                                         ├─ Auth & RBAC Middleware (HttpOnly Session Cookie / API Key)
                                         ├─ Domain Modules (Routes → Services → SQLite Transactions)
                                         └─ SQLite (WAL Mode, BEGIN IMMEDIATE write serialization)
```

Using hash-based SPA navigation (`#/dashboard`, `#/lots`, `#/inspection`, etc.) ensures REST API endpoints (`/lots`, `/containment`, `/dispatch/check/:lot_id`, `/health`) never collide with browser navigation or refreshes on the single origin.

---

## 2. Backend Module Responsibilities

The backend (`src/server/modules/`) is organized by manufacturing domain:

| Module | Responsibility |
|---|---|
| `auth` | PIN authentication using salted `crypto.scryptSync` hashes, HttpOnly session cookies stored in `sessions`, timing-safe API-key verification for the dispatch scanner, and RBAC middleware. |
| `users` | User lookup and profile queries (`inspector`, `production_lead`, `quality_head`). |
| `parts` / `specifications` | Centralized specification repository (`part_specs`) and `classifyMeasurement()` engine using exact integer micrometer (`µm`) arithmetic. |
| `lots` | Production lot CRUD queries, lot filtering, status transitions, and genealogy tree resolution. |
| `inspections` | Recording hourly/final/rework inspections, suspicious-measurement review flags, explicit confirmation, controlled voiding with containment-trigger lock, and automatic quarantine triggers. |
| `inventory` | Atomic lot splitting (`BEGIN IMMEDIATE`), inventory ledger (`lot_movements`), bucket balance reporting, and strict root-lot quantity conservation checks. |
| `rework` | Rework cycle lineage tracking (`rework_cycles`), reinspection processing, and strict enforcement of the 2-cycle maximum (forcing terminal SCRAP on a 3rd failed cycle). |
| `containment` | Automatic containment creation, 100% containment sort disposition recording, completion reconciliation, and Quality Head-only release approval (pre-quarantine and post-containment). |
| `dispatch` | Indexed, fail-closed `GET /dispatch/check/:lot_id` authorization engine and internal read-only verification route. |
| `audit` | Immutable append-only `audit_logs` writer and query service covering every critical operation. |

---

## 3. Database Schema & Entity Relationships

All tables use `STRICT`-style constraints, primary keys, foreign keys, `CHECK` constraints, and indexes on hot lookup columns.

### Core Entities

1. **`users`**: `id` (PK), `username` (UNIQUE), `display_name`, `role` (`inspector`, `production_lead`, `quality_head`), `pin_hash` (`salt:scryptHex`), `created_at`.
2. **`sessions`**: `session_id` (PK), `user_id` (FK → `users.id`), `created_at`, `expires_at`, `revoked_at`.
3. **`part_specs`**: `part_number` (PK), `spec_version` (INTEGER, default 1), `name`, `dimension_name`, `target_um`, `tolerance_um`, `pass_min_um`, `pass_max_um`, `rework_min_um`, `rework_max_um`, `plausible_min_um`, `plausible_max_um`, `allow_negative` (0/1), `updated_at`.
4. **`lots`**:
   - `lot_id` (PK), `root_lot_id` (FK → `lots.lot_id`), `parent_lot_id` (FK → `lots.lot_id`, NULL for root)
   - `part_number` (FK → `part_specs.part_number`), `machine_id`
   - `original_quantity` (`> 0`), `available_quantity` (`>= 0`)
   - `inventory_bucket` (`IN_PROCESS`, `GOOD`, `REWORK`, `SCRAP`, `QUARANTINED`, `RELEASED`)
   - `status` (`IN_PRODUCTION`, `VERIFIED_GOOD`, `IN_REWORK`, `QUARANTINED`, `RELEASED`, `SCRAPPED`, `SPLIT_COMPLETE`, `CONTAINMENT_RESOLVED`)
   - `rework_cycle_count` (`CHECK >= 0 AND <= 2`) — inherited from parent on every split
   - `active_containment_id` (FK → `containment_events.containment_id`, NULL when not quarantined)
   - `created_at`, `updated_at`
5. **`inspections`**:
   - `inspection_id` (PK), `lot_id` (FK → `lots.lot_id`), `sample_number`, `seq_num` (monotonic per-lot sequence)
   - `inspection_type` (`HOURLY`, `FINAL`, `REWORK`)
   - `part_number` (FK → `part_specs.part_number`), `spec_version`
   - `raw_measurement_text`, `measurement_um` (INTEGER)
   - `classification` (`PASS`, `REWORK`, `SCRAP`, `PENDING_REVIEW`), `provisional_classification`
   - `explanation`, `is_suspicious` (0/1), `review_status` (`CONFIRMED`, `NEEDS_REVIEW`, `VOIDED`)
   - `corrects_inspection_id` (FK → `inspections.inspection_id`)
   - `inspector_id` (FK → `users.id`), `inspected_at` (ISO-8601 with timezone preserved)
   - `is_voided` (0/1), `voided_by` (FK → `users.id`), `voided_at`, `void_reason`
6. **`lot_movements`**: Immutable ledger of every quantity transfer or bucket transition (`movement_id`, `root_lot_id`, `from_lot_id`, `to_lot_id`, `quantity`, `movement_type`, `from_bucket`, `to_bucket`, `actor_id`, `reference_id`, `notes`, `created_at`).
7. **`rework_cycles`**: Traceable rework lineage records (`cycle_id`, `lot_id`, `root_lot_id`, `source_lot_id`, `cycle_number` `CHECK 1..2`, `quantity`, `status`, `reinspection_id`, `outcome`, `created_by`, `created_at`, `completed_at`).
8. **`containment_events`**: `containment_id` (PK), `root_lot_id`, `trigger_lot_id`, `trigger_type` (`CONSECUTIVE_SCRAP`, `FAILED_FINAL_INSPECTION`, `INITIAL_QUARANTINE`, `MANUAL`), `trigger_reason`, `status` (`OPEN`, `SORTING`, `PENDING_APPROVAL`, `CLOSED`), `affected_quantity`, `sorted_good_quantity`, `sorted_rework_quantity`, `sorted_scrap_quantity`, `triggered_by`, `triggered_at`, `approved_by`, `approved_at`, `approval_notes`.
9. **`containment_trigger_inspections`**: Join table (`containment_id`, `inspection_id`) linking a containment event to its triggering inspection(s) to preserve immutable evidence and block inspector voiding of active triggers.
10. **`containment_affected_lots`**: Tracks every lot quarantined under a containment event (`id`, `containment_id`, `lot_id`, `affected_quantity`, `previous_bucket`, `previous_status`, `status`).
11. **`containment_dispositions`**: Traceable sort batch entries (`disposition_id`, `containment_id`, `lot_id`, `good_quantity`, `rework_quantity`, `scrap_quantity`, `sorted_by`, `notes`, `sorted_at`).
12. **`release_records`**: Immutable Quality Head release approvals (`release_id`, `lot_id`, `root_lot_id`, `release_type` (`STANDARD_RELEASE`, `CONTAINMENT_RELEASE`), `containment_id`, `released_quantity`, `decision` (`APPROVED`, `REVOKED`), `packed_verified` (0/1), `approved_by` (FK → `users.id`), `approved_at`, `notes`).
13. **`dispatch_records`**: Audit history of dispatch checks (`dispatch_id`, `lot_id`, `decision`, `reason`, `checked_by_type`, `checked_at`, `latency_ms`).
14. **`audit_logs`**: Append-only operational audit log (`audit_id`, `actor_id`, `actor_name`, `actor_role`, `action`, `entity_type`, `entity_id`, `reason`, `metadata_json`, `created_at`).

### Key Indexes

- `lots(lot_id)` (PK), `lots(root_lot_id)`, `lots(parent_lot_id)`, `lots(part_number)`, `lots(status)`, `lots(active_containment_id)`
- `inspections(lot_id, seq_num)`, `inspections(lot_id, inspected_at)`
- `lot_movements(root_lot_id)`, `lot_movements(from_lot_id)`, `lot_movements(to_lot_id)`
- `rework_cycles(lot_id)`, `rework_cycles(root_lot_id)`
- `containment_events(status)`, `containment_events(root_lot_id)`, `containment_events(trigger_lot_id)`
- `containment_affected_lots(containment_id)`, `containment_affected_lots(lot_id)`
- `containment_trigger_inspections(inspection_id)`
- `release_records(lot_id, decision)`
- `dispatch_records(lot_id, checked_at)`
- `audit_logs(entity_type, entity_id)`, `audit_logs(created_at)`

---

## 4. Inventory Accounting & Quantity Conservation Model

To prevent parent/child double-counting, each lot stores two distinct quantities:
- `original_quantity`: immutable quantity assigned to that lot at creation.
- `available_quantity`: current physical quantity **still residing in that lot node** (excluding parts already transferred to child lots).

When a parent lot `LOT-901` (`available_quantity = 100`) splits 40 parts into `LOT-901-GD1`:
- `LOT-901.available_quantity` becomes `60`
- `LOT-901-GD1.original_quantity = 40`, `LOT-901-GD1.available_quantity = 40`
- A `lot_movements` ledger row records `LOT-901 -> LOT-901-GD1 (40)`

**Conservation Invariant** (verified inside every mutating transaction before commit):

$$\sum_{x \in \text{family}(R)} x.\text{available\_quantity} = R.\text{original\_quantity}$$

Grouped by `inventory_bucket`, this guarantees:

$$\text{IN\_PROCESS} + \text{GOOD} + \text{RELEASED} + \text{REWORK} + \text{SCRAP} + \text{QUARANTINED} = \text{ORIGINAL LOT QUANTITY}$$

---

## 5. Measurement Classification & Precision Policy

- All measurements are parsed as exact decimal strings with up to 3 decimal places (`0.001 mm = 1 µm`) into integer micrometers (`um`).
- Inputs with more than 3 decimal places are **rejected** (`400 Bad Request`) rather than silently rounded into or out of tolerance.
- Negative values are rejected unless `part_specs.allow_negative = 1`.
- Plausibility bounds (`plausible_min_um` .. `plausible_max_um`) are configured per part specification. Out-of-plausibility values (e.g. `250.04 mm` for `PN-20417`) are stored verbatim with `review_status = 'NEEDS_REVIEW'` and `classification = 'PENDING_REVIEW'`. They never count as confirmed SCRAP until explicitly confirmed, and can be voided with a mandatory reason and linked to a new corrected inspection (`corrects_inspection_id`).

---

## 6. Rework Lineage & 2-Cycle Limit

- Every lot inherits its parent's `rework_cycle_count` during any split, so splitting a rework lot never resets its rework count.
- Entering rework increments `rework_cycle_count` by 1 (database constraint enforces `rework_cycle_count <= 2`) and writes an immutable `rework_cycles` record.
- Completing a rework cycle (`POST /lots/:id/rework/complete`) runs a backend reinspection:
  - `PASS` → lot moves to `GOOD` (`VERIFIED_GOOD`), preserving `rework_cycle_count` in history.
  - `REWORK` when `rework_cycle_count < 2` → increments `rework_cycle_count` to `2` and opens cycle 2.
  - `REWORK` when `rework_cycle_count >= 2` → **3rd cycle forbidden**; automatically forces terminal `SCRAP` (`status = 'SCRAPPED'`).
  - `SCRAP` → terminal `SCRAP`.

---

## 7. Quarantine, Containment & The 40/60 Pre-Release Policy

### Automatic Triggers
1. **Two consecutive confirmed SCRAP readings** on a lot (evaluated in deterministic `(inspected_at ASC, seq_num ASC)` order over non-voided, confirmed inspections; any confirmed `PASS` or `REWORK` breaks the streak).
2. **Any confirmed non-PASS result (`REWORK` or `SCRAP`) on a `FINAL` inspection**.

### Quarantine Propagation & 40/60 Protection
When containment event `C` triggers on lot `L` at timestamp `T_c`:
1. All lots in `{L} ∪ descendants(L)` with `available_quantity > 0` and `inventory_bucket != 'SCRAP'` are inspected.
2. **Exempt (Protected) Lot**: A child lot `X` that ALREADY has an approved `release_records` entry with `approved_at < T_c`, `packed_verified = 1`, `inventory_bucket = 'RELEASED'`, and `X != L` remains `RELEASED` and dispatch-eligible.
3. **Quarantined Lot**: Lot `L` itself and every unreleased descendant (including child lots created by splitting before `T_c` that were never approved by the Quality Head) are atomically transitioned to `QUARANTINED`, linked to `C`, and recorded in `containment_affected_lots`.
4. **Post-Containment Splits Blocked**: Normal lot splits on quarantined lots are rejected (`409 Conflict`). Even if a child lot is inspected during dispatch, any lineage where `lot.created_at >= T_c` or `release.approved_at >= T_c` while an ancestor containment `C` is unresolved is unconditionally denied.

### 100% Containment Sort & Release
- Inspectors or Quality Head submit sorting dispositions (`POST /lots/:id/containment-sort`) recording `good_quantity`, `rework_quantity`, and `scrap_quantity`.
- Cumulative sorted quantity cannot exceed `affected_quantity`. Only when `total_sorted === affected_quantity` does the containment event advance to `PENDING_APPROVAL`.
- Only `quality_head` can call `POST /lots/:id/release`:
  - **Pre-quarantine good release**: requires `GOOD` bucket, no active quarantine on lot or ancestors, creates immutable `STANDARD_RELEASE` record.
  - **Post-containment release**: requires `PENDING_APPROVAL` status and 100% reconciliation, atomically closes the containment event, creates `CONTAINMENT_RELEASE` record, and transitions/splits sorted quantities into `RELEASED` good, `REWORK` (or `SCRAP` if max rework reached), and `SCRAP` buckets while conserving total quantity.

---

## 8. Fail-Closed Dispatch Authorization Algorithm

`GET /dispatch/check/:lot_id` (authenticated via `X-API-Key` header against `DISPATCH_API_KEY`, read-only):

1. Authenticate API key using `crypto.timingSafeEqual`. Failure → `401` + `decision: "DENY"`.
2. Wrap entire evaluation in `try / catch`. Any database or unexpected error → `503` + `decision: "DENY"`.
3. Indexed primary-key lookup on `lots(lot_id)`. Missing → `DENY`.
4. Verify `available_quantity > 0`, `inventory_bucket === 'RELEASED'`, `status === 'RELEASED'`, `active_containment_id === null`. Otherwise → `DENY`.
5. Verify an active `APPROVED` row in `release_records` for `lot_id` signed by a `quality_head` user covering `available_quantity`. Missing/ambiguous → `DENY`.
6. Verify root-lot quantity conservation (`SUM(available_quantity) === root.original_quantity`). Mismatch → `DENY`.
7. Walk full parent chain up to `root_lot_id` (with cycle guard):
   - Lot itself must have zero unresolved containment events (`status != 'CLOSED'`).
   - For every ancestor with an unresolved containment event `C`: allow **only** if `lot.created_at < C.triggered_at` AND `release.approved_at < C.triggered_at` AND `lot_id` is not in `containment_affected_lots` for `C`. Otherwise → `DENY`.
8. Persist lightweight dispatch check log and return `200 OK` with `decision: "ALLOW"`.

---

## 9. Transaction & Concurrency Strategy

- Every multi-table write (lot split, inspection + quarantine trigger, rework completion, containment sort, release approval) executes inside `db.transaction(...).immediate()` (`BEGIN IMMEDIATE`).
- In SQLite WAL mode, `BEGIN IMMEDIATE` acquires the reserved write lock at transaction start rather than upgrading mid-transaction, eliminating write-upgrade deadlocks and serializing concurrent split requests cleanly.
- `PRAGMA busy_timeout = 5000` ensures concurrent writers wait briefly and then re-read the committed `available_quantity`, guaranteeing zero overselling and full rollback on any constraint or conservation error.

---

## 10. Security Design

- PINs are salted with 16 random bytes and hashed with `crypto.scryptSync` (never stored plaintext).
- Sessions are stored server-side in SQLite and referenced via `HttpOnly`, `SameSite=Lax` cookies (never `localStorage`).
- Role-based authorization middleware (`requireAuth`, `requireRole(...)`) enforces every endpoint server-side.
- The dispatch scanner authenticates with `X-API-Key` and is restricted exclusively to `GET /dispatch/check/:lot_id`; dispatch credentials cannot access any session-authenticated or write route.
- All SQL queries use prepared statements with bound parameters; all request bodies are validated with Zod; stack traces and secrets are never exposed in responses.
