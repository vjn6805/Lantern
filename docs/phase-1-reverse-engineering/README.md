# Phase 1 — Reverse Engineering & Technical Research (Turnitin)

This directory contains the Phase 1 research deliverables for building an independent, open-source academic originality platform.

## Read in this order

1. [EXECUTIVE_SUMMARY.md](EXECUTIVE_SUMMARY.md) — one-page overview of everything.
2. [PRODUCT_ANALYSIS.md](PRODUCT_ANALYSIS.md) — products, workflows, roles.
3. [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) — public evidence + inferred architecture.
4. [SIMILARITY_ENGINE.md](SIMILARITY_ENGINE.md) — plagiarism detection methodology.
5. [AI_DETECTION_ENGINE.md](AI_DETECTION_ENGINE.md) — AI writing & paraphrasing detection.
6. [DOCUMENT_PROCESSING.md](DOCUMENT_PROCESSING.md) — upload, parsing, limits.
7. [DATABASE_AND_INDEXING.md](DATABASE_AND_INDEXING.md) — data and index design.
8. [API_AND_INTEGRATIONS.md](API_AND_INTEGRATIONS.md) — TCA, webhooks, LTI/LMS.
9. [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md) — compliance, permissions, privacy.
10. [UI_UX_ANALYSIS.md](UI_UX_ANALYSIS.md) — screens, reports, interactions.
11. [COMPETITIVE_GAP_ANALYSIS.md](COMPETITIVE_GAP_ANALYSIS.md) — limitations and opportunities.
12. [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md) — every source and evidence ID.
13. [RESEARCH_LOG.md](RESEARCH_LOG.md) — what was investigated and what stays open.
14. [PHASE_1_FINAL_ASSESSMENT.md](PHASE_1_FINAL_ASSESSMENT.md) — final verdict and Phase 2 roadmap.
15. [diagrams/](diagrams/) — Mermaid source files + [diagrams/ALL_DIAGRAMS.md](diagrams/ALL_DIAGRAMS.md) combined view.
16. [dashboard.html](dashboard.html) — visual HTML research dashboard (opens in a browser; loads Mermaid from CDN).
17. [rea-evidence/](rea-evidence/) — REA scenario and saved evidence bundle.

## Evidence tags used everywhere

| Tag | Meaning |
|-----|---------|
| **VERIFIED** | Stated by official Turnitin documentation / API contract / whitepaper, or directly observed in this project (e.g., REA capture). |
| **INFERRED** | A technically plausible deduction from the evidence. Not a Turnitin statement. |
| **UNKNOWN** | Proprietary or not publicly available. Not guessed. |

## Tooling note (REA)

- The `reverse-engineer-anything` skill was read and used as the investigation frame.
- REA MCP tools were not exposed in the active session; the installed REA CLI (`rea-agents@7.2.0`) was used directly.
- REA capability applied: `capture-browser-scenario` (controlled headless Chromium) against the public Turnitin website, saved with full Evidence IDs in `rea-evidence/rea-public-web-capture.json`.
- Turnitin's product application is login-gated and no account was supplied; no authentication or access control was bypassed. Product behaviour was therefore researched through official guides, the official OpenAPI contract, the official AI whitepaper, peer-reviewed literature, and the REA public-web capture.
