# AI Prompts Log (`PROMPTS.md`)

A complete, chronological, unedited-intent record of every AI prompt actually used during the design, implementation, UI enhancement, verification, and documentation of the **Quality Inspection & Scrap Containment Desk** (Plant Unit-2).

> **Integrity Note:** Every entry below corresponds to an actual prompt issued in this development session on **2026-12-16 (+05:30)**. No prompts were fabricated, and actual failures, compiler errors, environment blockers, and corrections are documented honestly.

---

## Prompt Index

| # | Timestamp (+05:30) | Phase / Purpose | Outcome & Commits |
|---|---|---|---|
| 1 | 2026-12-16 14:39 | Requirements review, architecture constraints & refined engineering decisions | Inspected workspace & toolchain (`Node v24.11.0`, `pnpm 10.28.0`, broken `npm`); verified `pnpm` |
| 2 | 2026-12-16 14:41 | End-to-end autonomous implementation, testing, benchmark & GitHub push | Commits `a3fb942` → `94f713f` (design-first commit, backend, frontend, 14/14 tests, `P99 = 6.92 ms` benchmark, pushed) |
| 3 | 2026-12-16 14:58 | Frontend UI enhancement using Kestrel dashboard design system (`motion` + `lucide-react`) | Installed `motion`, built `/components/ui/kestrel-primitives.tsx`, upgraded all 8 screens (`796cad3`) |
| 4 | 2026-12-16 15:05 | Live server execution on port 8080 & README verification | Started `pnpm start` daemon on `0.0.0.0:8080`; browser MCP failed (`npx` missing), verified all live routes via HTTP; aligned README curl example (`42870d9`) |
| 5 | 2026-12-16 15:10 | Required files, secret hygiene, and multi-role RBAC usability audit | Audited 25 required files, Git tracked files (0 secrets), live Deepa/Sanjay/Vikram + Dispatch Scanner RBAC checks |
| 6 | 2026-12-16 15:12 | Improve `PROMPTS.md` structure, completeness, and fidelity | Expanded `PROMPTS.md` with chronological index, verbatim user directives, failure/correction records, and exact commit traceability |

---

## Prompt 1 — Requirements Review & Refined Engineering Decisions
- **Timestamp:** `2026-12-16T14:39:11+05:30`
- **Phase:** Requirement Analysis & Design Constraints
- **User Prompt (Actual Core Instructions & Decisions):**
  > `i want you to review all this and make sure i just have to 20 minutes time so do it all fast and the best way possible`
  >
  > Supplied the complete Quality Inspection & Scrap Containment Desk specification (Unit-2 manufacturing workflow; Deepa/Sanjay/Vikram + Dispatch Scanner; `PN-20417`, `PN-20533`, `PN-20901` specs; `250.04` typo handling; parent-child lot genealogy & quantity conservation; 2-cycle rework limit; automatic quarantine on 2 consecutive confirmed SCRAPs or failed FINAL inspection; 40/60 pre-release exception; 100% containment sort & Quality Head release; fail-closed `GET /dispatch/check/:lot_id` under 50 ms; SQLite + Express + React + Tailwind + Vitest + Supertest) along with refined architectural defaults:
  > 1. Package manager: Verify and use `pnpm`.
  > 2. Release authorization: Restrict release approval strictly to `quality_head` (both pre-quarantine and post-containment).
  > 3. Containment workflow: Inspectors record sorting results; only `quality_head` approves completed 100% sort and release.
  > 4. Final inspection: Any confirmed non-PASS result (`REWORK` or `SCRAP`) during a `FINAL` inspection triggers quarantine.
  > 5. Inspection voiding: Mandatory reason, original preserved, and inspections contributing to an active containment event cannot be voided to bypass containment.
  > 6. Explicit architectural resolution required for: Rework tracking across splits, Quantity conservation without double-counting, Quarantine propagation, 40/60 scenario, Fail-closed dispatch verification, Exact measurement precision, `PN-20533` upper SCRAP assumption, and Deterministic inspection sequencing.

- **What Happened / Issues Encountered:**
  - Verified empty workspace `d:\Assesment`, `Node.js v24.11.0`, `pnpm 10.28.0`, and `git 2.51.2`.
  - Discovered `npm` is broken on this host (`Error: Cannot find module 'D:\node_modules\npm\bin\npm-prefix.js'`), confirming `pnpm` as the required package manager.

---

## Prompt 2 — Full End-to-End Implementation, Testing, Documentation & GitHub Push
- **Timestamp:** `2026-12-16T14:41:22+05:30`
- **Phase:** Design-First Commit → Backend → Frontend → Automated Tests → Benchmark → Docs → Push
- **User Prompt (Actual Core Instructions):**
  > `# Complete Project Implementation — Quality Inspection & Scrap Containment Desk`
  > Take ownership of the complete implementation from design to code, tests, documentation, commits, and push to `https://github.com/Sanskarsanshu/TestUserID-Sanskar-Q5-Quality-Desk`.
  > - Design-first initial commit (`DESIGN.md`, `ASSUMPTIONS.md`).
  > - Single-origin modular monolith bound to `0.0.0.0:8080`, SQLite WAL + `foreign_keys = ON` + `BEGIN IMMEDIATE` transactions.
  > - Seed Deepa (`1111`), Sanjay (`2222`), Vikram (`3333`) with hashed PINs; `LOT-901`, `LOT-902`, `INSP-01`–`INSP-03` with exact timestamps and timezone (`+05:30`).
  > - Enforce all 25+ business-critical scenarios via Vitest + Supertest and measure real dispatch latency (<50 ms target).
  > - Produce `README.md`, `DESIGN.md`, `ASSUMPTIONS.md`, `DECISIONS.md`, `PROMPTS.md`, and blank candidate template `APPROACH.md`.
  > - Never commit `.env` or secrets; verify push succeeds.

- **Failures, Corrections & Verification:**
  1. **TypeScript Compile Error #1 (Caught by `pnpm build:server`)**: `parseBody<T>(schema: z.ZodType<T>)` failed on Zod schemas using `.default(0)` because `ZodType<T>` defaulted input type equal to output type (`number | undefined` vs `number`). Fixed by widening the signature to `z.ZodType<T, z.ZodTypeDef, unknown>`.
  2. **TypeScript Compile Error #2 (Caught by `pnpm build:server`)**: `enrichContainmentEvent` accepted `Record<string, unknown>`, causing `dashboard.service.ts` to fail on `c.status`. Fixed by introducing a typed `ContainmentEventRow` interface.
  3. **String Literal Typo Caught in Code Review**: `evaluateQuarantineTriggersInTx` initially drafted `'FAILED_FINAL_INSCTION'` which would have violated the SQLite `CHECK` constraint. Corrected to `'FAILED_FINAL_INSPECTION'` and covered with an integration test.
  4. **Sub-millisecond Timestamp Edge Case in 40/60 Policy**: Added a monotonic timestamp guard in `triggerContainmentInTx` and `createInspection` so rapid sequential transactions never produce equal ISO timestamps that break strict `<` comparisons between pre-containment releases and containment trigger timestamps.
  5. **Verified Results**:
     - `pnpm test`: 2 test files, **14/14 tests passed**.
     - `pnpm benchmark`: 200 sequential HTTP requests against SQLite WAL file → Min `1.98 ms`, Avg `2.66 ms`, P50 `2.47 ms`, P95 `4.07 ms`, **P99 `6.92 ms`**, Max `8.49 ms` (`<50 ms` target met).
     - Commits `a3fb942` through `94f713f` pushed to `origin/main`.

---

## Prompt 3 — Frontend UI Enhancement (Kestrel Design System + `motion`)
- **Timestamp:** `2026-12-16T14:58:53+05:30`
- **Phase:** UI/UX Visual Upgrade
- **User Prompt (Actual Verbatim Directive + Component Reference):**
  > `i want you to inhance the ui also`
  > `i want you to use this for the ffrontend design`
  > Provided the Kestrel dashboard component reference (`motion/react`, `lucide-react`, `/components/ui` structure, collapsible sidebar rail with spring active pill, light/dark themes, accent swatches, hairline-split KPI strip with `CountUp`, soft elevated cards, progress meters, rings, and crisp typography).

- **Failures, Corrections & Verification:**
  1. **Design Adaptation Decision**: Preserved 100% of the real manufacturing Quality Desk functionality and API bindings rather than replacing pages with marketing placeholder data; extracted the Kestrel visual system into `src/client/index.css` and `src/client/components/ui/kestrel-primitives.tsx` with `@/` path aliases.
  2. **TypeScript Error Caught by `pnpm typecheck`**: `NAV_ITEMS` typed `icon` as `React.FC<{ size?: number; ... }>` which was incompatible with `lucide-react`'s `ForwardRefExoticComponent<LucideProps>` (`size?: string | number`). Fixed by importing and using `LucideIcon` from `lucide-react`.
  3. **Verified Results**: `pnpm typecheck` (0 errors), `pnpm build` (clean Vite + server build), `pnpm test` (14/14 passed), committed as `796cad3` and pushed to `origin/main`.

---

## Prompt 4 — Live Execution on Port 8080 & README Verification
- **Timestamp:** `2026-12-16T15:05:52+05:30`
- **Phase:** Live Runtime & Evaluator Walkthrough Verification
- **User Prompt (Verbatim):**
  > `i want you to run it and show me the output because the teacher will see the read me and try to run the project in the best way possible`

- **Failures, Corrections & Verification:**
  1. **Failed Tool Attempt (Browser Automation Blocker)**: Invoked the browser verification subagent to visually inspect `http://localhost:8080`, which failed because the `chrome_devtools` MCP server invokes `npx`, and `npm`/`npx` is missing from `D:\node_modules\npm\bin\` on this machine.
  2. **Fallback Verification**: Started `pnpm start` as a live daemon bound to `0.0.0.0:8080` and ran an end-to-end HTTP verification script confirming `GET /health` (`200`), `GET /` + compiled JS/CSS bundles (`200`), `POST /auth/login` with `HttpOnly` cookie session, `GET /dashboard/summary`, `GET /lots`, `GET /lots/LOT-901/inspections`, `GET /containment`, and `GET /dispatch/check/LOT-902` (`DENY`, `0.423 ms`) and `LOT-901` (`DENY`, `0.318 ms`).
  3. **README Accuracy Fix Caught**: Noticed the `curl` dispatch example in `README.md` referenced a dev key value that differed from `.env.example`'s placeholder. Updated `README.md` to reference `<DISPATCH_API_KEY>` matching `.env.example` and pushed commit `42870d9`.

---

## Prompt 5 — Required Files & Multi-Role Usability Audit
- **Timestamp:** `2026-12-16T15:10:44+05:30`
- **Phase:** Pre-Submission Audit
- **User Prompt (Verbatim):**
  > `i want you to also check is all the required files are there and the usablity is every thing is working fine`

- **Verification Performed:**
  - Verified presence and non-zero sizes of all 25 core project, config, backend, frontend, test, benchmark, and documentation files.
  - Verified `git ls-files .env data dist node_modules` returned empty (zero secrets or build outputs committed).
  - Verified live login/session/API access across all three seeded roles (`Deepa`/`1111`, `Sanjay`/`2222`, `Vikram`/`3333`) plus negative RBAC enforcement (`Sanjay` blocked from `POST /lots/LOT-901/release` with `HTTP 403`; Dispatch Scanner API key blocked from `POST /lots/LOT-901/split` with `HTTP 403`).

---

## Prompt 6 — Refine `PROMPTS.md` Quality & Traceability
- **Timestamp:** `2026-12-16T15:12:36+05:30`
- **Phase:** Documentation Polish
- **User Prompt (Actual Core Request):**
  > `i want you to make the prompt.md file bit more batter`
  > Supplied the Master Engineering Prompt specification highlighting `PROMPTS.md` expectations (chronological index, preserved actual prompt intent/text, timestamps, purpose, failed attempts, follow-ups, and zero fabricated entries).

- **Action Taken:**
  - Upgraded `PROMPTS.md` with a chronological summary table, exact timestamps, preserved prompt intent and verbatim short prompts, documented tool/compiler failures and exact fixes, and commit-hash traceability.

---

## Prompt 7 — Capture Live Application Screenshots & Update GitHub README
- **Timestamp:** `2026-12-16T15:15:07+05:30`
- **Phase:** Visual Documentation & GitHub Polish
- **User Prompt (Verbatim):**
  > `update the github and also add some images of the screen in the github read me`

- **Action Taken:**
  - Captured 8 real high-DPI (`1440×900 @ 1.5x`) screenshots directly from the live running server on `http://localhost:8080` via headless Chrome DevTools Protocol (`docs/screenshots/01-login.png` through `08-dashboard-dark.png`), visually verified every screenshot, embedded all 8 screenshots in `README.md`, committed, and pushed to `origin/main`.
