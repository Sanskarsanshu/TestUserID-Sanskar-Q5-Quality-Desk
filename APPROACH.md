# Candidate Approach Document

> **Note:** This document is intentionally left as a structured template to be written personally by the candidate in their own words, per assessment instructions.

## 1. Problem Framing & Initial Reading
<!-- Describe how you interpreted the Unit-2 Quality Inspection & Scrap Containment problem, what you identified as the highest-risk failure modes, and why you prioritized specific invariants first. -->

## 2. Key Architecture & Modeling Tradeoffs
<!-- Explain why you chose the modular monolith, SQLite WAL + BEGIN IMMEDIATE transactions, integer micrometer arithmetic, and the available_quantity ledger model. -->

## 3. Resolving the Stakeholder Conflict (40/60 Pre-Release Scenario)
<!-- Explain your reasoning for reconciling Sanjay's production continuity needs with Vikram's containment mandate, and how lineage + immutable release timestamps enforce it. -->

## 4. Handling Edge Cases & Quality Controls
<!-- Reflect on suspicious typo detection (250.04 mm), void locking for containment-triggering inspections, the 2-cycle rework limit across splits, and fail-closed dispatch authorization. -->

## 5. Verification, Testing & What You Would Improve With More Time
<!-- Summarize what you verified, any gaps or tradeoffs made under time constraints, and what you would harden next for a multi-plant production rollout. -->
