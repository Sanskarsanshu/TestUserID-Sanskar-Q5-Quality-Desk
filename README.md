# Quality Inspection & Scrap Containment Desk (Plant Unit-2)

A production-minded **Quality Inspection & Scrap Containment Desk** built for precision automotive component manufacturing (Plant Unit-2). Enforces specification-driven dimensional classification, atomic lot splitting with strict quantity conservation, parent-child genealogy, maximum 2-cycle rework lineage, automatic scrap/final-inspection quarantine, 40/60 pre-release protection, 100% containment sort reconciliation, Quality Head-only releases, immutable audit trails, and a fail-closed `<50 ms` dispatch authorization API.

---

## Application Screenshots

### Realtime Quality Overview (Light & Dark Themes)

![Realtime Quality Overview — Light Mode](./docs/screenshots/02-dashboard-light.jpg)

![Realtime Quality Overview — Dark Mode](./docs/screenshots/08-dashboard-dark.png)

### Operator PIN Login

![Operator PIN Login](./docs/screenshots/01-login.png)

### Inspection Desk (Specification-Driven Micrometer Classification)

![Inspection Desk](./docs/screenshots/03-inspection-desk.png)

### Lot Management & Rework Control

![Lots & Rework Control](./docs/screenshots/04-lots-rework.png)

### Lot Genealogy & Quantity Conservation

![Lot Genealogy & Quantity Conservation](./docs/screenshots/05-genealogy.png)

### Containment & Quarantine Desk (100% Sort & Quality Head Approval)

![Containment Desk](./docs/screenshots/06-containment-desk.png)

### Fail-Closed Dispatch Gate Verification

![Dispatch Gate Verification](./docs/screenshots/07-dispatch-verify.png)

---

## Architecture & Technology Stack

- **Architecture**: Single-origin modular monolith served on `0.0.0.0:8080` (Express serves both REST APIs and the compiled React SPA in production).
- **Backend**: Node.js (v24+), TypeScript, Express.js, Zod validation
- **Database**: SQLite (`better-sqlite3`) in WAL mode with `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`, and `BEGIN IMMEDIATE` transactions
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Lucide icons
- **Testing**: Vitest + Supertest
- **Package Manager**: `pnpm`

---

## Key Features

- **Exact Integer Micrometer Classification (`1 mm = 1000 µm`)**: Zero floating-point boundary errors; rejects >3 decimal places rather than silently rounding measurements into a passing range.
- **Suspicious Measurement Typo Guard**: Detects implausible values (e.g., `250.04 mm` for `PN-20417`), flags `PENDING_REVIEW` (`NEEDS_REVIEW`) without auto-correcting, excludes unconfirmed entries from consecutive-SCRAP triggers, supports mandatory-reason voiding, and links corrected inspections (`corrects_inspection_id`).
- **Atomic Lot Splitting & Quantity Conservation**: `SUM(available_quantity across root family) == root.original_quantity` verified inside every `BEGIN IMMEDIATE` transaction before commit; concurrent splits cannot oversell parent inventory.
- **Rework Cycle Lineage (Max 2 Cycles)**: `rework_cycle_count` is inherited across all splits (never reset) and backed by `rework_cycles`; failing a 2nd rework cycle forces terminal `SCRAP`.
- **Automatic Quarantine & 40/60 Pre-Release Policy**: Two consecutive confirmed SCRAP readings or any confirmed non-PASS `FINAL` inspection automatically quarantine unreleased lot inventory and descendants while preserving child lots explicitly verified, released by Quality Head, and packed prior to the containment trigger.
- **Containment Trigger Lock**: Inspections that triggered an active containment event cannot be voided by an inspector to bypass quarantine.
- **100% Containment Sort & Quality Head Release**: Inspectors or Quality Head record sorted good/rework/scrap quantities; only `quality_head` can approve release once 100% of affected inventory is reconciled.
- **Fail-Closed Dispatch API (`GET /dispatch/check/:lot_id`)**: Protected by server-side `DISPATCH_API_KEY`, strictly read-only, returns `DENY` on unknown lots, quarantine, missing releases, incomplete containment, post-containment lineage, or database errors.

---

## Prerequisites

- Node.js `>= 20` (tested on Node `v24.11.0`)
- `pnpm` `>= 9` (tested on `pnpm 10.28.0`)

---

## Installation & Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment variables
cp .env.example .env
# Edit .env to set SESSION_SECRET and DISPATCH_API_KEY
```

### Environment Variables (`.env`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP port to listen on | `8080` |
| `HOST` | Network interface bind address (`0.0.0.0` for LAN) | `0.0.0.0` |
| `NODE_ENV` | `development` or `production` | `development` |
| `DATABASE_PATH` | SQLite database file path | `./data/quality-desk.db` |
| `SESSION_SECRET` | Server-side session signing secret | *(required in prod)* |
| `DISPATCH_API_KEY` | Dedicated API key for the Dispatch Gate PC | *(required in prod)* |
| `COOKIE_SECURE` | Set `true` behind HTTPS | `false` |

### Database Initialization & Seed Data

The server automatically creates the SQLite schema and seeds baseline data on first startup if empty. You can also initialize it explicitly:

```bash
pnpm db:init
```

**Seeded Demo Users (PINs stored as salted `scrypt` hashes):**

| Name | Username | PIN | Role |
|---|---|---|---|
| Deepa | `deepa` | `1111` | `inspector` |
| Sanjay | `sanjay` | `2222` | `production_lead` |
| Vikram | `vikram` | `3333` | `quality_head` |

**Seeded Lots & Inspections:**
- `LOT-901` (`PN-20417`, Machine `M05`, 100 pcs, `IN_PRODUCTION`) with `INSP-01` (`25.004`, PASS), `INSP-02` (`24.972`, REWORK), `INSP-03` (`25.028`, SCRAP) — single SCRAP does not trigger quarantine.
- `LOT-902` (`PN-20533`, Machine `M09`, 50 pcs, `QUARANTINED`) with open containment `CONT-INIT-902` — denied dispatch until 100% sorted and released by Vikram.

---

## Running the Application

### Production / Single-Origin Mode (Recommended — Port 8080)

```bash
pnpm build
pnpm start
```

Open:
- Localhost: `http://localhost:8080`
- LAN access (from another workstation or Dispatch PC on the same network): `http://<SERVER_LAN_IP>:8080`

Ensure your host firewall allows inbound TCP traffic on port `8080` for LAN access.

### Development Mode (Hot Reload)

```bash
pnpm dev
```

- Express API runs on `http://0.0.0.0:8080`
- Vite dev server runs on `http://0.0.0.0:5173` and proxies all API routes to port `8080`.

---

## REST API Overview

| Category | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET /auth/demo-users` |
| Specs | `GET /parts` |
| Dashboard & Audit | `GET /dashboard/summary`, `GET /audit` |
| Lots & Inventory | `GET /lots`, `POST /lots`, `GET /lots/:id`, `GET /lots/:id/genealogy`, `GET /lots/:id/inventory`, `POST /lots/:id/split` |
| Inspections | `POST /inspections`, `GET /inspections/:id`, `GET /lots/:id/inspections`, `POST /inspections/:id/void`, `POST /inspections/:id/confirm` |
| Rework | `POST /lots/:id/rework/complete` |
| Containment & Release | `GET /containment`, `GET /containment/:id`, `POST /lots/:id/containment-sort`, `POST /lots/:id/release` |
| Dispatch | `GET /dispatch/check/:lot_id` (requires `X-API-Key`), `GET /dispatch/internal/check/:lot_id` (session auth) |

### Dispatch Gate PC Example

Replace `<DISPATCH_API_KEY>` with the value configured in your `.env` file (default from `.env.example`: `change-me-to-a-secure-dispatch-scanner-key`):

```bash
curl -H "X-API-Key: <DISPATCH_API_KEY>" http://localhost:8080/dispatch/check/LOT-902
```

---

## Running Tests & Dispatch Latency Benchmark

```bash
# Run full Vitest + Supertest suite
pnpm test

# Run live SQLite WAL dispatch latency benchmark (200 requests)
pnpm benchmark

# Run TypeScript typechecks
pnpm typecheck
```

### Measured Dispatch Latency Result (Local SQLite WAL)

Benchmark executed via `pnpm benchmark` against a real WAL SQLite database (`200` HTTP requests after `20` warmups, full `ALLOW` ancestry + conservation + Quality Head release verification):
- **Min**: `1.98 ms`
- **Avg**: `2.66 ms`
- **P50**: `2.47 ms`
- **P95**: `4.07 ms`
- **P99**: `6.92 ms`
- **Max**: `8.49 ms`
- **Target `< 50 ms`**: **Met**

---

## Known Limitations

- Single-node SQLite database suited to a single plant floor server; multi-plant high-availability deployments would migrate to PostgreSQL.
- `COOKIE_SECURE=false` is configured for local HTTP LAN usage; reverse-proxy TLS termination with `COOKIE_SECURE=true` is required for production deployments.
- Spec versioning schema supports multiple versions per part, while admin UI for creating new spec versions is not yet exposed.
- Individual serialized part barcodes are modeled via traceable lot/sub-lot inventory groups rather than per-piece serial number tables.

---

## Documentation Index

- [DESIGN.md](./DESIGN.md) — Architecture, schema, workflows, and concurrency model
- [ASSUMPTIONS.md](./ASSUMPTIONS.md) — Explicit documentation of every engineering assumption
- [DECISIONS.md](./DECISIONS.md) — Implementation status summary, ADRs, and AI correction log
- [PROMPTS.md](./PROMPTS.md) — Chronological record of AI prompts used during development
- [APPROACH.md](./APPROACH.md) — Candidate-authored approach template
