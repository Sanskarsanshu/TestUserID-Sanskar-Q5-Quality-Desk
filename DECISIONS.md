# Engineering Decisions & Status Summary

## 1. Implementation Status Summary

### What Works
- **Specification-driven measurement classification** using exact integer micrometers (`1 mm = 1000 µm`) across all boundaries of `PN-20417`, `PN-20533`, and `PN-20901`, rejecting negative measurements and >3 decimal places without silent rounding.
- **Suspicious typo detection (`250.04 mm`)** preserving entered text verbatim, excluding unconfirmed entries from consecutive-SCRAP triggers, mandatory-reason voiding, confirmation flow, and linked correction inspections.
- **Atomic lot splitting & quantity conservation** using SQLite `BEGIN IMMEDIATE` transactions with zero parent/child double-counting and verified concurrency safety against overselling.
- **Lot genealogy API & visual parent-child tree** showing movements, inspections, rework cycles, containments, releases, and dispatch checks.
- **Maximum 2 rework cycles** preserved across lot splits via inherited `rework_cycle_count` + `rework_cycles` lineage table, forcing terminal `SCRAP` on a 3rd failure.
- **Automatic quarantine triggers** on 2 consecutive confirmed SCRAP readings (with PASS/REWORK reset and voided/suspicious exclusion) and on any confirmed non-PASS `FINAL` inspection, plus containment-trigger void locking.
- **Critical 40/60 pre-release protection** keeping explicitly Quality Head-released & packed pre-containment child lots `ALLOW` while blocking remaining unreleased inventory, unreleased pre-containment children, and post-containment child lots.
- **100% containment sort reconciliation & Quality Head-only release** for both standard pre-quarantine and post-containment releases.
- **Fail-closed `GET /dispatch/check/:lot_id`** protected by server-side `DISPATCH_API_KEY`, read-only enforcement, DB-failure `DENY`, and measured `P99 = 6.92 ms` (`< 50 ms` target).
- **Industrial React + Tailwind dashboard** covering Login, Dashboard, Lots & Rework, Inspection Desk, Genealogy, Containment Desk, Dispatch Verification, and Audit Log.
- **Automated Vitest + Supertest suite** (14 comprehensive unit & end-to-end integration tests passing).

### What Partly Works
- **Part specification versioning**: `part_specs.spec_version` is persisted on every inspection record for historical reproducibility, but adding/editing part specifications is currently managed via database schema/seed rather than a dedicated admin UI form.
- **Containment sort for multi-lot containment events**: Backend validates per-lot and aggregate 100% reconciliation across all affected lots in a containment event; the UI modal submits sort batches one affected lot at a time.

### What I Did Not Implement
- Individual piece-level serial number tracking (modeled via traceable lot/sub-lot inventory groups instead).
- Hardware barcode scanner WebHID integration (standard keyboard-wedge barcode input works via the lot ID input fields).
- HTTPS/TLS termination (left to a local reverse proxy such as Caddy/Nginx in production).
- Docker / Docker Compose (omitted intentionally per the brief because native Node + SQLite + `pnpm` is simpler and faster locally).

---

## 2. Architecture Decision Records (ADRs)

### ADR-01: Single-Origin Modular Monolith on Port 8080
- **Decision**: Build a single Express + TypeScript backend serving REST endpoints and the compiled React Vite frontend from `0.0.0.0:8080` with hash-routed UI views.
- **Alternatives**: Separate frontend/backend production servers; microservices per domain.
- **Why**: Eliminates cross-origin cookie friction on plant LANs, simplifies deployment to a single `pnpm build && pnpm start` command, and prevents SPA routes from colliding with REST paths like `/lots` or `/containment`.
- **Revisit if**: Different subsystems require independent scaling across multiple factory sites.

### ADR-02: SQLite (`better-sqlite3`) in WAL Mode with `BEGIN IMMEDIATE`
- **Decision**: Use synchronous `better-sqlite3` with WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`, and `db.transaction(...).immediate()`.
- **Alternatives**: PostgreSQL server; async SQLite driver with default deferred transactions.
- **Why**: Zero external database infrastructure to configure on a single plant server, sub-millisecond indexed dispatch lookups (`P99 = 6.92 ms`), and `BEGIN IMMEDIATE` serializes concurrent lot split requests cleanly without `SQLITE_BUSY` mid-transaction upgrade deadlocks.
- **Revisit if**: Multi-node active-active writes or cross-plant replication become necessary.

### ADR-03: Exact Integer Micrometers (`um`) & Precision Rejection
- **Decision**: Parse dimensional inputs via regex decimal string parsing into integer micrometers (`1 mm = 1000 µm`) and reject >3 decimal places with HTTP 400.
- **Alternatives**: IEEE-754 floating-point numbers; silently rounding to 3 decimals.
- **Why**: Avoids floating-point boundary bugs (e.g., `24.985` or `42.020`) and strictly obeys the rule against silently rounding an out-of-spec measurement into a passing tolerance range.
- **Revisit if**: A new metrology instrument requires 0.0001 mm (`0.1 µm`) resolution, in which case internal units can scale to tenths of micrometers or nanometers.

### ADR-04: `available_quantity` Tree Ledger for Quantity Conservation
- **Decision**: Track `original_quantity` (immutable creation size) alongside `available_quantity` (quantity currently residing in that lot node) and assert `SUM(available_quantity WHERE root_lot_id = R) == R.original_quantity` before every transaction commit.
- **Alternatives**: Summing child rows dynamically without decrementing parent; storing aggregate buckets on the root lot only.
- **Why**: Completely eliminates parent/child double-counting, makes every lot's current balance O(1) readable, and enforces strict conservation via both SQLite `CHECK (available_quantity >= 0)` and pre-commit assertions.
- **Revisit if**: Parts begin merging across different root production lots (many-to-many genealogy).

### ADR-05: Fail-Closed Ancestry & Timestamp Verification for Dispatch
- **Decision**: Evaluate `GET /dispatch/check/:lot_id` live against SQLite (no authorization cache), checking lot state, explicit Quality Head `release_records`, root conservation, and full ancestor containment timestamps (`lot.created_at < triggered_at && release.approved_at < triggered_at`), wrapped in a catch-all returning `503 + DENY`.
- **Alternatives**: Checking only `lot.status === 'RELEASED'`; caching dispatch decisions in memory.
- **Why**: Directly enforces the 40/60 pre-release policy while preventing post-containment child lots, missing release approvals, or DB outages from ever failing open.
- **Revisit if**: Read throughput exceeds thousands of requests per second per dispatch gate (still feasible with read-only replicas or PostgreSQL).

---

## 3. Where AI-Generated Suggestions Were Incorrect & How They Were Corrected

1. **Sub-millisecond Timestamp Collision in 40/60 Pre-Release Comparisons**
   - *Issue*: Initial containment trigger code used raw `new Date().toISOString()` when evaluating `release.approved_at < containment.triggered_at`. In rapid sequential execution (such as automated tests or fast API calls), a pre-containment release and a subsequent containment trigger could fall within the same wall-clock millisecond, causing strict `<` to falsely deny a legitimately pre-released lot.
   - *How identified*: Reviewed timestamp boundary edge cases during service implementation before testing.
   - *How corrected*: Added a monotonic timestamp guard inside `triggerContainmentInTx` and `createInspection` that checks the maximum existing timestamp on the root lot and advances by `+1 ms` when needed, preserving strict chronological ordering.

2. **Zod Generic Variance & Untyped Containment Enricher**
   - *Issue*: Initial `parseBody<T>(schema: z.ZodType<T>)` rejected Zod schemas using `.default(0)` under strict TypeScript (`number | undefined` vs `number`), and `enrichContainmentEvent` returned `Record<string, unknown>`, hiding `.status` from `dashboard.service.ts`.
   - *How identified*: Caught immediately by running `pnpm build:server` (`tsc -p tsconfig.server.json`).
   - *How corrected*: Updated `parseBody` to `z.ZodType<T, z.ZodTypeDef, unknown>` and introduced a typed `ContainmentEventRow` interface.

3. **Typo in `triggerType` String Literal Inside `evaluateQuarantineTriggersInTx`**
   - *Issue*: Drafted `'FAILED_FINAL_INSCTION'` inside the helper branch (which would have violated the SQLite `CHECK (trigger_type IN (...))` constraint if reached).
   - *How identified*: Caught during pre-compile code review of `inspections.service.ts`.
   - *How corrected*: Corrected to `'FAILED_FINAL_INSPECTION'` and verified with an explicit integration test (`triggers automatic quarantine on failed FINAL inspection`).
