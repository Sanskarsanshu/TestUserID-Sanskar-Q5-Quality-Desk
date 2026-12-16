# AI Prompts Log

Chronological record of actual prompts used during development of the Quality Inspection & Scrap Containment Desk.

---

## Prompt 1 — Initial Requirements Analysis & Refined Engineering Decisions (2026-12-16)

Summary of user prompt:
- Requested review of the complete Quality Inspection & Scrap Containment Desk assessment brief (covering Unit-2 manufacturing workflow, stakeholders Deepa/Sanjay/Vikram + Dispatch Scanner, specifications PN-20417 / PN-20533 / PN-20901, suspicious measurement handling for `250.04`, parent-child genealogy and quantity conservation, 2-cycle rework limit, automatic quarantine on 2 consecutive confirmed SCRAPs or failed FINAL inspection, 40/60 pre-release protection, 100% containment sort & Quality Head release, fail-closed `GET /dispatch/check/:lot_id` under 50 ms, database design, REST APIs, frontend, testing, and documentation).
- Supplied refined engineering defaults:
  1. Use `pnpm` after verifying it works in the local environment.
  2. Restrict release approval strictly to `quality_head` (both pre-quarantine and post-containment).
  3. Allow inspectors to record containment sort results while reserving release approval for `quality_head`.
  4. Treat any confirmed non-PASS result (`REWORK` or `SCRAP`) during a `FINAL` inspection as a quarantine trigger.
  5. Preserve voided records permanently and prevent voiding inspections that have already triggered an active containment event.
  6. Address rework lineage across splits, quantity conservation without double-counting, quarantine propagation, the 40/60 scenario, fail-closed dispatch verification, exact measurement precision without silent rounding, PN-20533 upper SCRAP assumption, and deterministic inspection sequence ordering.

Result:
- Inspected empty workspace `d:\Assesment`, verified Node `v24.11.0`, `pnpm 10.28.0`, and `git 2.51.2`.

---

## Prompt 2 — End-to-End Autonomous Implementation & GitHub Push (2026-12-16)

Summary of user prompt:
- Instructed full autonomous end-to-end implementation without stopping between phases.
- Specified target GitHub repository remote: `https://github.com/Sanskarsanshu/TestUserID-Sanskar-Q5-Quality-Desk`.
- Required design-first initial commit (`DESIGN.md` and `ASSUMPTIONS.md`), modular monolith served on `0.0.0.0:8080`, full SQLite WAL + transactional backend, React + TypeScript + Vite + Tailwind frontend, comprehensive Vitest + Supertest suite covering all 25+ business-critical scenarios, actual measured dispatch latency benchmark, complete documentation (`README.md`, `DESIGN.md`, `ASSUMPTIONS.md`, `DECISIONS.md`, `PROMPTS.md`, and blank candidate template `APPROACH.md`), incremental git commits without secrets, and verified push to `origin/main`.

Result & Corrections During Implementation:
- Caught two TypeScript compiler issues on the first `tsc` pass (`parseBody` Zod schema generic variance with `.default(0)` and untyped `status` field on `enrichContainmentEvent`) and corrected both immediately.
- Added a monotonic millisecond timestamp guard in `triggerContainmentInTx` and `createInspection` after recognizing that sub-millisecond sequential SQLite transactions during fast automated tests could produce identical ISO timestamps and break strict `<` comparisons in the 40/60 pre-release policy.
- Fixed a string literal typo (`'FAILED_FINAL_INSCTION'` → `'FAILED_FINAL_INSPECTION'`) inside `evaluateQuarantineTriggersInTx` before running tests.

---

## Prompt 3 — UI Enhancement with Kestrel Design System (2026-12-16)

Summary of user prompt:
- Requested upgrading the frontend UI using the Kestrel dashboard aesthetic (`motion/react` + `lucide-react`, `/components/ui` primitives, collapsible sidebar rail with spring active pill, light/dark theme switcher, accent color selector, compact density toggle, hairline-split animated KPI strip with `CountUp`, soft elevated cards, progress meters, rings, and crisp industrial polish) while preserving all real manufacturing Quality Desk workflows.

Result:
- Installed `motion`, configured `@/` alias in `vite.config.ts` and `tsconfig.json`, added Kestrel CSS tokens (light + dark mode) to `src/client/index.css`, created `src/client/components/ui/kestrel-primitives.tsx`, and upgraded `App.tsx` and all 8 Quality Desk screens while preserving 100% real backend integration.
