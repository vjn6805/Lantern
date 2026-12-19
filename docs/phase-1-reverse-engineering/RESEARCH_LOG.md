# Research Log — Phase 1

> Chronological record of what was investigated, the evidence found, and what remains open.
> Date: 2026-12-19 · Status: Phase 1 complete (public sources + REA public-web capture).

## 1. Method and tooling

1. **REA skill**: read `reverse-engineer-anything` SKILL.md (v64, tool_count 288) from the user-specified path `C:\Users\Veer Jain\.agents\skills\reverse-engineer-anything`.
2. **REA connection**: the skill is installed and an MCP entry exists in `~/.agents/mcp.json`. The REA MCP server was **not advertised in the active tool list** of this client session, so the REA CLI was used directly from the installed package (`rea-agents@7.2.0`, launcher `scripts/rea.mjs`).
3. **REA capabilities checked**: `rea --version` → `7.2.0`; `rea --help` (231 CLI commands); `rea capture-browser-scenario --schema`; `rea analyze-web-bundle --help`; `rea inspect-api-contract --help`.
4. **REA capture executed**: `rea capture-browser-scenario` in launch mode (headless Edge/Chromium 159) against two public Turnitin pages. Full Evidence saved to `rea-evidence/rea-public-web-capture.json`.
5. **Scope decision**: Turnitin is a closed SaaS product. No installable client binary was available for static reverse engineering in this project, and authenticated product pages are out of scope (no legitimate account was supplied). REA therefore applied to the **public web surface** (client-side scripts, third-party origins, page structure). All other findings come from official documentation, the official OpenAPI contract, the official AI whitepaper, and peer-reviewed literature.
6. **Open-source research**: methods and projects for similarity (winnowing, MinHash/LSH, Dolos, JPlag, textreuse, FindMyText) and AI detection (AIW/AIR public description, Weber-Wulff et al., PARAPHRASUS, false-positive literature).

## 2. Investigation timeline

| Step | Area | Key evidence | Outcome |
|------|------|--------------|---------|
| 1 | Product family | P1–P8, G54 | Mapped products: Feedback Studio, Similarity, Originality add-on, iThenticate, Clarity, Draft Coach, Gradescope, ExamSoft. |
| 2 | Submission intake | G20–G25 | File types, 100 MB, 800 pages, 20-word min, 300-word min for AI report, no default OCR of scanned PDFs. |
| 3 | Similarity methodology | G01–G12, R01, R02, P3 | Score formula verified. "Digital fingerprint" verified at a high level; internals UNKNOWN. Match groups and exclusion filters verified. |
| 4 | AI detection methodology | G30–G43, R07, R12, R13 | Model names AIW-1, AIW-2, AIR-1 verified. Windowing/aggregation described by Turnitin verified. Performance figures are vendor-reported. |
| 5 | AI paraphrase detection | G30, G34, G35, G41–G43 | Launched Jul 2024, merged into single blue category Aug 2026, English only. |
| 6 | Authorship / document metadata | G11, G12, G50–G53 | Metadata fields and dashboard scoring thresholds verified from guides. Algorithm behind prediction score (0.573 cut-off) UNKNOWN. |
| 7 | API and integrations | D01–D14, G80–G85 | TCA REST flow, endpoints, webhook events, EULA, roles enum, viewer URL; LTI 1.3 Advantage Complete; Moodle plugin. |
| 8 | Security and privacy | S01–S04 | SOC 2 Type II, encryption, third-party data centres, FERPA school official, GDPR processor, DPF, retention not quantified. |
| 9 | UI/UX | G01–G12, G30–G33, REA E01 | Report layouts, match groups, source cards, filters, PDF export. Product UI behind login was NOT observed. |
| 10 | Competitive gaps | All | Identified gaps and open-source building blocks; produced final assessment and Phase 2 roadmap. |

## 3. Findings ledger (summary)

| # | Finding | Tag | Confidence | Source |
|---|---------|-----|-----------|--------|
| F1 | Similarity score = matching words ÷ total document words; exclusions recalculate it | VERIFIED | High | G03, G04, R02 |
| F2 | Matches are grouped into 4 citation/quote categories (Not Cited or Quoted, Missing Quotations, Missing Citation, Cited and Quoted) | VERIFIED | High | G01, G05, G59 |
| F3 | Turnitin describes its similarity engine as fingerprint-based, comparing fragments and their sequences; it does not publish the algorithm | VERIFIED (description) / UNKNOWN (algorithm) | Medium | R01, R02, P3 |
| F4 | Similarity matching is lexical/fingerprint-based; Turnitin's own 2016 post says keyword/string methods do not detect paraphrase, and fingerprinting targets "poor paraphrasing" but not semantic equivalence | VERIFIED (statement) | Medium | R01 |
| F5 | TCA exposes explicit repository selectors: INTERNET, PUBLICATION, SUBMITTED_WORK, PRIVATE, CROSSREF, CROSSREF_POSTED_CONTENT | VERIFIED | High | D12 |
| F6 | Exclusions: bibliography, quotes, small matches (default 8 words; license may allow changing) | VERIFIED | High | G07–G09, D11 |
| F7 | Database scale: billions of web pages, ~1.9B student papers, ~190M publication items (vendor figures; vary by page/date) | VERIFIED (vendor-claimed) | Medium | D01, P8, P7 |
| F8 | AI detection uses an overlapping sentence-stride window (~few hundred words) scored 0–1 by a transformer classifier; sentence score = weighted average of windows; doc flagged if >20% sentences exceed threshold; *% shown below 20% | VERIFIED | High | G38, G39 |
| F9 | AI writing models: AIW-1 (Apr 2023), AIW-2 (Dec 2023), AIR-1 paraphrase (Jul 2024); English paraphrase detection only | VERIFIED | High | G38, G30 |
| F10 | AI report preconditions: <100 MB, 300–30,000 words, .docx/.pdf/.txt/.rtf, supported language set | VERIFIED | High | G32 |
| F11 | Vendor-reported AI metrics: AIW-2 doc FPR 0.51% on 719,877 pre-2019 human papers; recall 91.18%; AI+paraphrased recall 78.34%; GPT-4 recall 76.8% | VERIFIED (vendor-reported) | Medium | G38 |
| F12 | Independent research shows AI detectors (including commercial ones) lose accuracy on paraphrased/translated text and produce false positives on some tools; AI scores cannot prove authorship | VERIFIED | High | R06, R07, R12, R13 |
| F13 | Authorship Report exposes file metadata (author, last modified by, page size, software, timestamps) and flags discrepancies | VERIFIED | High | G50–G53 |
| F14 | TCA is a REST API on a per-tenant host `https://{tenantName}.turnitin.com/api/v1`; workflow is create submission → upload → webhook/poll → request report → webhook/poll → viewer URL or PDF | VERIFIED | High | D01, D06, D09, D12 |
| F15 | LTI 1.3 Advantage Complete is certified and live with Canvas, Moodle, Blackboard, D2L; Moodle Direct V2 plugin and plagiarism plugin exist | VERIFIED | High | D02–D04, G80–G84 |
| F16 | Security: SOC 2 Type II annually, encryption, third-party data centres, EU (Germany) storage option, DPF certification | VERIFIED | Medium-High | S01 |
| F17 | Turnitin's public marketing site uses jQuery/Bootstrap, OneTrust, Google Tag Manager, reCAPTCHA, Brightcove, 6sense — observed by REA | VERIFIED (observation) | High | E01 |
| F18 | Internal architecture, database schema, model weights, training corpus size, thresholds, and the Authorship prediction-score formula are not public | UNKNOWN | High | — |

## 4. Unresolved questions (carry into Phase 2 research)

1. Exact fingerprint unit and hash size used by Turnitin (UNKNOWN).
2. How the best-match ranking handles overlapping matches (published tie-break rules only cover equal matches: publication beats internet; newer crawl beats older).
3. Which semantic/NLP components (if any) influence similarity beyond fingerprinting — product page mentions NLP and "strict matching techniques" (VERIFIED statement) but no detail (UNKNOWN).
4. Whether Translated Matching uses machine translation of the submission or of the source (UNKNOWN).
5. Authorship prediction score model and features (UNKNOWN); only the 0.573 dashboard cut-off and displayed fields are documented.
6. How AIW-2 handles mixed human/AI sentences within a window beyond weighted averaging (UNKNOWN).
7. Exact sentence-level threshold values for AIW-2 / AIR-1 (UNKNOWN).
8. AI detector behaviour on adversarially "humanised" text (no official data; independent research shows degradation).
9. Report viewer implementation and storage format (UNKNOWN).
10. Rate limits and quotas for TCA (contract shows HTTP 429 exists; numeric limits not retrieved).

## 5. Limitations of this investigation

- No authenticated access to the Turnitin product UI was used; UI/UX findings come from official guides, screenshots referenced there, and the product pages.
- REA evidence covers only the public marketing/product pages.
- Vendor-reported metrics (AI whitepaper, content-database figures) were not independently reproduced.
- The official OpenAPI YAML could not be downloaded from GitHub raw during this session (404 on raw URL); endpoint details come from indexed excerpts of that file and the developer portal guides. Treat exact field names not quoted in the docs as needing confirmation in Phase 2.
