# Executive Summary — Turnitin Phase 1 Reverse Engineering & Technical Research

> **Project:** Independent open-source academic originality platform (Phase 2 target)
> **Date:** 2026-12-19
> **Evidence tags:** VERIFIED (official docs / direct observation) · INFERRED (technical deduction) · UNKNOWN (proprietary)
> **Deliverables index:** see [README.md](README.md) and [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).

## 1. What Turnitin is and does

Turnitin is a commercial academic-integrity SaaS platform. Its core product set is:

| Product | Role | Evidence |
|---------|------|----------|
| **Feedback Studio** | Assignment inbox, similarity reports, grading, rubrics, QuickMarks, feedback, peer review (Legacy Classic), writing space | VERIFIED (P4, G54, G57) |
| **Similarity / Originality Check** | Plagiarism checking via the Similarity Report | VERIFIED (P2, P3, G01) |
| **Turnitin Originality** (add-on) | AI writing detection, AI paraphrasing/bypassing detection, Authorship Report, document metadata | VERIFIED (P6, G50–G53) |
| **iThenticate** | Same engine for publishers/researchers (professional similarity check) | VERIFIED (P7, P8) |
| **Clarity** | In-browser writing space with process insights ("Writing Report"), optional AI assistant, grammar check | VERIFIED (P5, G74–G76) |
| **Draft Coach** | Student add-in for Google Docs / Word Online: 3 similarity checks, citation check, grammar guide; drafts are not stored | VERIFIED (G70–G73) |

Turnitin does **not** decide plagiarism. Its own guides state that its job is to compare text with its databases and highlight matches. Interpretations belong to the instructor (G03, R01).

## 2. The working model in one page

```
Student / LMS
   │ upload (file, text, LMS assignment)
   ▼
Submission service ──► text extraction ──► normalised text + word count
   │                                        │
   │                                        ├─► Similarity pipeline
   │                                        │     fingerprint → search repositories (internet, papers, publications)
   │                                        │     → match segments → group → rank best source
   │                                        │     → score = matched words / total words
   │                                        │     → apply exclusions, regenerate report
   │                                        │
   │                                        ├─► AI writing pipeline (if licensed and eligible)
   │                                        │     language classifier → model (AIW-2 family)
   │                                        │     sentence-stride windows → per-window score 0–1
   │                                        │     → sentence weighted average → threshold (>20% doc)
   │                                        │     → AIR-1 paraphrase tagging (English) → overall %
   │                                        │
   │                                        └─► Document metadata (docx/pdf/rtf)
   │
   ▼
Report store → Cloud Viewer (HTML) / PDF export / API viewer URL (60 s) / webhooks
```

All stages above are documented at the **behaviour** level (VERIFIED). Internal implementation (how the fingerprint, index, model and storage actually work) is **UNKNOWN**.

## 3. Key verified findings

1. **Similarity score formula** — overall similarity = matching words ÷ total words in the document. Every exclusion filter recomputes the score. (VERIFIED, G03, G04, R02)
2. **Databases compared** — current and archived internet pages, a global student-paper repository, institutional/private repositories, periodicals/journals/publications, and via API: Crossref and Crossref posted content. (VERIFIED, G55, G56, D12)
3. **Match grouping** — matches are placed in four groups: Not Cited or Quoted, Missing Quotations, Missing Citation, Cited and Quoted. This grouping is heuristic (based on quotation marks and citation patterns). (VERIFIED, G01, G05)
4. **Detection basis** — Turnitin publicly describes a **fingerprint-based** approach over fragments and fragment sequences ("phrases with assigned IDs"), plus natural-language processing and "strict matching". It does not publish the algorithm, hash size, threshold or index. (VERIFIED description, UNKNOWN internals; P3, R01, R02)
5. **What similarity does not catch well** — pure paraphrasing, translation plagiarism, and sources absent from the index. Independent tests show weak paraphrase/translation detection across commercial systems. (VERIFIED, R06, R01)
6. **AI writing detection** — a proprietary transformer classifier (AIW-2 family) scores overlapping windows of a few hundred words (≈5–10 sentences, stride one sentence) 0–1. Sentence scores are weighted averages of windows. A document is labelled AI-generated when more than ~20% of sentence scores exceed a model threshold. Below 20%, the product shows `*%` with no highlights. (VERIFIED, G38, G39, G36)
7. **AI paraphrasing detection (AIR-1)** — originally showed a second purple category; as of 4 Aug 2026 merged into one blue "AI-generated" highlight. Paraphrase/bypasser detection is English-only. (VERIFIED, G34, G35, G42, G43)
8. **Input limits** — 100 MB, 800 pages, ≥20 words for similarity; .doc, .docx, .pdf, .txt, .rtf, .odt, .html, .pptx, .hwp/.hwpx, WordPerfect, Excel/PPT in folder upload; AI report needs <100 MB and 300–30,000 words of prose in a supported language. Scanned PDFs without a text layer are not processed by default. (VERIFIED, G20–G24, G32)
9. **AI report languages (Dec 2026)** — English, Spanish, Japanese, Arabic, German, Dutch, Turkish, French, Greek. (VERIFIED, G32, G34)
10. **Vendor-reported AI metrics** — document false-positive rate 0.51% on 719,877 pre-2019 human papers; document recall 91.18% on a mixed 2,970-document set; AI+paraphrased recall 78.34%; GPT-4 recall 76.8%; no significant L1/L2 gap on their test. These are vendor-reported, on vendor-built datasets. (VERIFIED as claims, not independently replicated; G38)
11. **Independent research** — AI detectors degrade sharply on paraphrased/translated/mixed text; false positives occur and harm is documented, especially for non-native writers. A detector score estimates statistical style patterns; it does **not** prove authorship. (VERIFIED, R06, R07, R12, R13)
12. **Authorship Report / Document Details** — surfaces file metadata (author, last-modified-by, page size, editing software, timestamps, revision count, hidden text, spelling variant, template-like phrases) and a dashboard ranked by a "prediction score" (display cut-off 0.573). The score model is UNKNOWN. (VERIFIED fields, UNKNOWN model; G50–G53)
13. **API** — Turnitin Core API (TCA) is REST/JSON, per-tenant base URL `https://{tenantName}.turnitin.com/api/v1`, API key auth, headers `X-Turnitin-Integration-Name` / `X-Turnitin-Integration-Version`. Flow: create submission → upload file → wait (`SUBMISSION_COMPLETE` webhook or poll) → request similarity report → wait (`SIMILARITY_COMPLETE`) → viewer URL (valid 60 s, session 1 h) or PDF. Webhooks signed with a secret, retried up to 24 h. EULA acceptance is part of the flow. (VERIFIED, D01–D12)
14. **LMS** — LTI 1.3 Advantage Complete certified; live with Canvas, Moodle, Blackboard, D2L; Deep Linking creates assignments in an iframe; grade passback exists. Moodle also has Direct V2 and a plagiarism plugin. (VERIFIED, D02–D04, G80–G85)
15. **Security/privacy** — annual SOC 2 Type II audit, encryption, third-party data centres, EU data residency option (Germany), GDPR processor role, FERPA "school official", EU-US/UK/Swiss Data Privacy Framework, no sale of personal data, de-identified data may be used to improve ML. Retention periods are not fixed publicly. (VERIFIED, S01)
16. **Public web surface (REA)** — public marketing pages load jQuery/Bootstrap static scripts, OneTrust consent, Google Tag Manager, reCAPTCHA, Brightcove video and 6sense. This is evidence about the marketing site only, not the product application. (VERIFIED observation, E01)

## 4. What can realistically be replicated with open-source technology

| Capability | Feasibility | Approach |
|-----------|-------------|----------|
| Text extraction (DOCX/PDF/TXT/RTF/HTML/PPTX/ODT) | High | Apache Tika, python-docx, PyMuPDF, mammoth, LibreOffice headless |
| Exact + near-exact matching | High | k-gram hashing + winnowing; inverted index (OpenSearch/PostgreSQL GIN); MinHash + LSH for candidate retrieval |
| Source matching against web/paper corpus | Medium | Needs a corpus and crawler; start with institutional repository + Common Crawl subset + open scholarly metadata (OpenAlex, Crossref, CORE, arXiv) |
| Match grouping (citation/quote heuristics) | Medium | Rules on quotation spans, citation regex/NER, bibliography detection |
| Similarity scoring & exclusions | High | Deterministic word-count ratio; bibliography/quote/small-match filters |
| Report viewer with highlights + source cards | High | HTML/SVG overlay with char offsets; PDF renderer (Playwright/WeasyPrint) |
| AI writing detection | Medium-Low | Open classifiers (perplexity/burstiness like GLTR, DetectGPT/Binoculars, fine-tuned DeBERTa/RoBERTa, or an LLM-as-judge ensemble). Must be calibrated, thresholded, and presented with explicit uncertainty. Never as proof. |
| AI paraphrasing detection | Low-Medium | Hard research problem; paraphrase-invariant stylistic features or classifier trained on paraphrase corpora; acknowledge low reliability |
| Document metadata/Authorship | High for metadata extraction; Low for the "prediction score" | python-docx/pdf metadata/track changes; transparent rule-based flags instead of opaque score |
| LMS integration | High | LTI 1.3 Advantage (Deep Linking, AGS, NRPS) with ims-lti / ltijs |
| API + webhooks | High | REST, signed webhooks, idempotency, polling |
| Multi-tenant auth and roles | High | OIDC/OAuth2, RBAC, institution tenancy |
| Scale to billions of documents | Low (alone) | Needs distributed index (OpenSearch cluster), sharded LSH, object storage, queue workers; enormous cost |

## 5. What needs independent research and experimentation

1. **Fingerprint design**: k-gram size, hash, winnowing window, minimum match length. Experiment on labelled paraphrase/copy corpora (PAN-PC, P4P, TREC, Wikipedia revisions) to set precision/recall.
2. **Match merging and ranking**: how to merge multiple sources covering one span, how to pick the "best" source, how to colour overlapping groups deterministically.
3. **Citation/quote-aware grouping**: detect whether a match is quoted and/or cited; bibliography boundary detection in many languages.
4. **AI-detection model and calibration**: choose/retrain a model; measure FPR on pre-LLM human corpora, recall on generated corpora, bias on L2 writers; define abstention thresholds; handle paraphrase/translation/mixed text; publish limitations.
5. **Language handling**: tokenisation and word counting for CJK, Thai, Arabic; multilingual matching and translated matching.
6. **False-positive mitigation**: short-match thresholds, boilerplate/common-phrase suppression, proper handling of references and titles.
7. **Metadata-based authorship signals**: which flags are reliable and how to avoid over-claiming.
8. **Legal/policy**: consent for storing student papers; opt-out; retention; copyright for web crawls; GDPR/FERPA; academic-integrity due process.

## 6. Datasets and infrastructure needed

- **Corpus**: institutional submission archive with consent; open scholarly corpus (OpenAlex/Crossref/CORE/arXiv/DOAJ); Common Crawl snapshots for web coverage; Wikipedia dumps and revision history; retracted-paper and paper-mill lists.
- **Evaluation corpora**: PAN plagiarism corpus, P4P paraphrase corpus, ASAP/ICNALE/PELIC (L2 human writing), pre-2022 human student essays as AI-FPR control, generated-text datasets from multiple LLMs, paraphrase/translation test sets.
- **Infrastructure**: object storage (S3-compatible), PostgreSQL, OpenSearch/Elasticsearch (or a sharded custom LSH index), Redis + queue (Celery/RQ/BullMQ/RabbitMQ), worker pool, GPU inference (for AI detection), headless browser/PDF renderer, OIDC identity, LTI 1.3 tool, observability, audit logging, backups, per-tenant encryption keys.

## 7. Complexity estimate (Phase 2 reference build)

| Module | Complexity | Key risk |
|--------|-----------|----------|
| Text extraction + normalisation | M | Weird encodings, tables, footnotes, RTL/CJK |
| Fingerprint + index + retrieval | H | Scale, recall, hash collisions, match alignment |
| Report generation + viewer + PDF | M | Large-document rendering, overlap logic, accessibility |
| Citation/quote/bibliography analysis | M–H | Multilingual, unreliable heuristics |
| AI detector | H | Accuracy/bias, model drift, legal/ethical exposure |
| Authorship metadata | M | File-format quirks, false accusations |
| API/webhooks/LTI/SSO/RBAC | M | Standards compliance, security |
| Web crawler + corpus ops | H | Cost, robots/ToS, freshness, storage |

Overall: a credible MVP (similarity + reports + basic AI signal) is ~6–9 engineer-months; a robust multi-tenant product with web-scale corpus and trustworthy AI detection is a multi-year, multi-team effort.

## 8. Recommended architecture (summary)

Modular monolith for Phase 2 MVP with clear service seams: API gateway → submission service → job queue → worker pool (extract → fingerprint → similarity → AI → metadata) → PostgreSQL (metadata, tenant, users) + OpenSearch/inverted index + LSH table + object storage (originals, extracted text, rendered reports) → report service (viewer SPA + PDF worker). LTI 1.3 and SSO as adapters. See `diagrams/10-phase2-proposed-architecture.mmd`.

## 9. Major technical and legal challenges

- **Legal/ethical**: storing student papers requires consent and opt-out; FERPA/GDPR/AI Act obligations; copyright of crawled sources; avoiding unvalidated accusations.
- **Technical**: web-scale corpus cost; semantic paraphrase detection is unsolved; AI detection generalises poorly and is adversarially evadable; multilingual and PDF extraction edge cases; bias against non-native English writers.
- **Product**: never present a score as a verdict. Design for explainability, uncertainty, appeal, human review and audit trails.

## 10. Phase 2 roadmap (summary)

M0 Foundations (2–3 w) → M1 Ingestion + extraction (3–4 w) → M2 Similarity engine + institutional corpus (5–6 w) → M3 Report viewer + PDF + exclusions (4 w) → M4 Auth/RBAC/tenancy + API + webhooks (3–4 w) → M5 LTI 1.3 / LMS (4 w) → M6 AI writing signal (research + MVP, 6–8 w) → M7 Authorship metadata + audit (3 w) → M8 Pilot + evaluation + hardening (4–6 w). Details and dependencies in [PHASE_1_FINAL_ASSESSMENT.md](PHASE_1_FINAL_ASSESSMENT.md).
