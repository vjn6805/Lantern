# Phase 1 Final Assessment & Phase 2 Roadmap

> Phase 1 · Status: complete (public evidence base) · Date: 2026-12-19
> Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).

## 1. What Turnitin actually is (VERIFIED)

Turnitin is a multi-tenant SaaS integrity platform. Its core loop is: **accept a submitted document → extract text and metadata → compare against selected repositories using a proprietary fingerprint-based engine → render a highlighted Similarity Report → optionally run licensed AI-writing/paraphrase models and metadata-based Authorship analysis → let a human interpret**. It explicitly does not decide plagiarism or authorship. Its main moat is corpus scale (web, student papers, publications), LMS reach (LTI 1.3 Advantage Complete, Moodle plugins) and a mature report/integration workflow (TCA REST API, webhooks, Cloud Viewer, PDF export).

## 2. How the major workflows operate (summary)

| Workflow | Key verified behaviour |
|---------|------------------------|
| Submission | File/paste/LMS/API/Clarity; limits 100 MB, 800 pages, ≥20 words for similarity; EULA when required; 24 h resubmission cooldown; original stored unless "do not store" chosen |
| Extraction | DOCX via Word counts + hidden text; PDF visible text layer (no default OCR); CJK counted per character; metadata extracted |
| Similarity | Fingerprint → search repositories → highlight matches → rank best source (recency/publication tie-break) → group by citation/quote status → filters recalculate score = matched words / total words |
| AI writing | Sentence-stride windows (few hundred words) → transformer score 0–1 → weighted sentence scores → >20% document threshold → blue highlights; `*%` below 20%; 9 languages; paraphrase detection English only |
| AI paraphrase | AIR-1 tags AI sentences as paraphrased/bypassed; merged into one AI highlight Aug 2026 |
| Authorship | Metadata list + flags + prediction score dashboard (cut-off 0.573) + up to 100 past submissions |
| Reports | Cloud viewer (HTML) and PDF snapshot with colour-coded source list; TCA viewer URL valid 60 s; no bulk download via UI |
| API | REST, tenant URL, API key, create → upload → webhook/poll → request similarity → viewer/PDF, webhooks signed & retried 24 h |
| LMS | LTI 1.3 Deep Linking assignment creation, roster, grade passback; Moodle Direct V2 plugin |

## 3. What can realistically be replicated with open-source technology

### High confidence (months)
- Text extraction and normalisation for common academic formats.
- Document fingerprinting (rolling hash + winnowing), inverted index, MinHash/LSH candidate retrieval.
- Match alignment, merging, source ranking, similarity score, exclusions, match groups.
- Report viewer with highlights/source cards; PDF export; structured JSON export.
- REST API, signed webhooks, RBAC, multi-tenancy, audit logs.
- LTI 1.3 implementation; OIDC/SSO.
- Document metadata and transparent anomaly flags.
- Institutional/private repository with opt-in sharing; connectors to open scholarly metadata.

### Medium confidence (research + engineering)
- Web-scale corpus ingestion at meaningful coverage; deduplication and boilerplate removal.
- Semantic similarity for paraphrase detection (multilingual embeddings + cross-encoder reranking); measurable improvement but precision/recall trade-offs and cost.
- AI-writing classifier with calibrated abstention and bias testing; open models exist but need evaluation on modern generators and L2 writing.
- Translated matching (machine translation pipeline + cost).
- PDF layout-aware extraction and optional OCR.

### Low confidence / not realistically matched
- Turnitin's 47B-page web archive and 1.9B student-paper corpus.
- Opaque Authorship prediction score without a comparable labelled archive.
- Reliable detection of AI text that has been strongly paraphrased or humanised (industry-wide unsolved).
- Guaranteed paraphrase/translation plagiarism detection (unsolved research problem).

## 4. What needs independent research and experimentation

1. Fingerprint parameters (k, w, min match, gap tolerance) on labelled corpora with precision/recall curves.
2. Offsets/alignment algorithm that survives extraction changes; fuzzy alignment without inflating false positives.
3. Citation/quote/bibliography detection accuracy across disciplines and languages.
4. Semantic similarity thresholds; how to present "semantic match" without false accusations.
5. AI-detection model choice + calibration + per-language/L2 bias evaluation + abstention band design + drift monitoring.
6. Paraphrase detection research (English first), evaluation on PARAPHRASUS/DIPTER-like sets, explicit "beta" labelling.
7. Metadata anomaly rule reliability; avoid over-claiming.
8. Corpus acquisition ethics/legality (robots, licences, takedown), dedupe quality, crawl freshness.
9. Report UX studies: how reviewers interpret scores/groups/highlights; reduce misinterpretation.

## 5. Datasets and infrastructure needed

### Datasets
- **Evaluation (similarity)**: PAN plagiarism corpus / P4P paraphrase corpus; Wikipedia revision pairs; TREC; synthetic copy/paraphrase/translation sets from open theses.
- **Evaluation (AI)**: pre-2022 human student essays across disciplines and L1/L2 speakers (ASAP, ICNALE, PELIC); generated corpora from several LLM families with documented prompts; paraphrased sets; mixed human/AI documents.
- **Corpus**: institutional submissions (with consent), OpenAlex/Crossref/CORE/arXiv/DOAJ full texts, Wikimedia dumps, Common Crawl subset, retraction/paper-mill lists for test cases.
- **Metadata**: DOCX/PDF samples with varied locutors, track changes, hidden text, embedded objects.

### Infrastructure
- Object storage (S3-compatible) with versioning, lifecycle and per-tenant encryption.
- PostgreSQL (system of record) + Redis (cache/queue) + queue broker.
- OpenSearch/Elasticsearch cluster or ClickHouse for fingerprint postings and metadata search; sharded LSH.
- Worker pool (CPU) + GPU inference pool for AI models.
- Headless Chromium for PDF export and layout checks; Tika/LibreOffice sidecar for conversion.
- Identity provider (Keycloak/Authentik), secrets manager, observability (metrics/logs/traces), backup/restore, audit log sink.

## 6. Estimated technical complexity

| Area | Complexity | Notes |
|------|-----------|-------|
| Extraction + normalisation | Medium | Many formats; PDF layout is the hard part |
| Fingerprint + retrieval + verification | High | Core IP of the project; needs benchmarks |
| Report viewer + PDF | Medium | Offset mapping, large docs, accessibility |
| Citation/quote/bibliography | Medium-High | Multilingual heuristics |
| AI detection | High | Model choice, calibration, bias, drift, governance |
| Semantic paraphrase | High (research) | Multilingual embeddings, thresholds |
| Authorship/metadata | Medium | Format quirks; explainability |
| API/webhooks/LTI/RBAC | Medium | Standards + security |
| Corpus pipeline | High | Cost, legal, scale, dedupe |
| Operations/security/compliance | High | SOC 2 readiness is a programme |

**Team estimate:** 3–4 engineers + 1 ML researcher + 1 part-time designer/PM for a 6–9 month MVP; 8–12+ people ongoing for production-grade multi-tenant + corpus growth.

## 7. Recommended architecture for the alternative

- **Style:** modular monolith for the MVP (FastAPI/Django or Node/NestJS) with clear module boundaries and a separate worker service; split to microservices only when scale demands.
- **Data:** PostgreSQL (tenancy, users, assignments, submissions, reports, audit) + object storage (originals/text/structure/PDF) + OpenSearch/ClickHouse (fingerprints) + Redis (queues/cache).
- **Pipeline:** event-driven jobs: extract → normalise/count → fingerprint/index → similarity → AI → metadata → PDF; idempotent, versioned, retryable.
- **Report viewer:** SPA that takes `viewer.json` (normalised offsets + structure map) and renders highlights over a paginated text/PDF layer; source side panel; filters recompute from stored matches.
- **AI service:** isolated inference service with versioned model registry, per-language models, calibration metadata, abstention band, explanation payload, audit of model version per report.
- **Corpus service:** separate ingestion workers and index partitions (internet, publications, global student, institution-private); connectors as plugins.
- **Integration layer:** OpenAPI 3.1 REST API mirroring the documented TCA flow; HMAC webhooks with retries; LTI 1.3 Advantage via library; OIDC SSO; RBAC.
- **Trust layer:** transparent report metadata (engine version, parameters, coverage, limitations), full audit log, appeal workflow, data export/delete.
- Diagram: `diagrams/10-phase2-proposed-architecture.mmd`.

## 8. Major technical and legal challenges

| Challenge | Type | Mitigation |
|-----------|------|-----------|
| Web-scale corpus cost and legality | Technical/Legal | Bounded ethically-sourced corpora at launch; connectors; clear coverage disclosure; takedown process |
| AI detector accuracy, bias, drift | Technical/Ethical | Calibration, abstention, L2 evaluation, model cards, human oversight, no automatic sanctions |
| Paraphrase/translation detection is unsolved | Technical | Separate "semantic similarity" signal; label uncertainty; research plan |
| Student data privacy (FERPA/GDPR/DPDP) | Legal | Institution as controller, DPA, data minimisation, residency, retention, consent for repository |
| Copyright of stored sources | Legal | Open/licensed sources, robots/ToS compliance |
| Reproducibility and audit | Technical | Versioned engine/params, stored report revisions, published methodology |
| Extraction edge cases (scanned, RTL, CJK, columns) | Technical | Multiple extractors, confidence scores, offset verification, optional OCR |
| Security/multi-tenancy | Technical | Row-level tenancy, encryption, pen-testing, signed URLs, audit |
| Procurement trust | Business | Open source, self-host option, security documentation, pilot with one institution |

## 9. Phase 2 implementation roadmap

### Module map

| Module | Depends on | Core deliverable |
|--------|-----------|------------------|
| M0 Foundations | — | Repo, CI, Docker Compose dev stack, ADRs, OpenAPI skeleton, data model, threat model |
| M1 Ingestion & extraction | M0 | Upload API, object storage, Tika/LibreOffice/docx/PDF extractors, normalisation + offset map, word counter, quality gates, metadata extraction |
| M2 Similarity engine | M1 | Fingerprinting (k-gram + winnowing), inverted index, MinHash/LSH, candidate retrieval, alignment, match objects, scoring, exclusions, match groups |
| M3 Report viewer & export | M2 | `viewer.json` schema, SPA viewer with highlights/outline/side panel/source cards, filters with score delta, PDF render via headless Chromium, JSON/CSV export |
| M4 Auth, tenancy, RBAC, API, webhooks | M0 (integrates M1–M3) | OIDC SSO, institutions/roles, API keys, OpenAPI endpoints, signed webhooks with retries, audit log, admin UI |
| M5 LTI 1.3 & LMS | M4 | Registration per platform, Deep Linking assignment creation, launch/submission, NRPS, AGS grade passback; Moodle/Canvas test harness |
| M6 AI writing signal | M1, M4 | Evaluation datasets, model selection/calibration, language routing, window scoring, abstention, AI report UI panel, model cards, bias tests |
| M7 Authorship & investigation | M1, M4 | Metadata detail panel, rule-based anomaly flags, cross-submission timeline, side-by-side comparison (no opaque score at first) |
| M8 Corpus pipeline | M2 | Connectors (institution repo, OpenAlex/Crossref/CORE/arXiv, Wikimedia, bounded web crawl), dedupe, ingestion workers, index partitions, takedown workflow |
| M9 Pilot, evaluation & hardening | all | Institutional pilot, benchmark report (precision/recall/FPR per language), security review, load test, accessibility audit, docs |

### Milestones and sequencing

```
Week   1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26
M0     ███
M1        ████████
M2                 ████████████
M3                              ████████
M4        ████████ (starts after M0; API contract early)
M5                                    ████████
M6                 ████████████████████████ (research spike from week 5; MVP by 18; tuning to 24)
M7                                    ███████
M8                 ██████████████████████ (connectors incremental)
M9                                         ████████████
```

| Milestone | Target (week) | Exit criteria |
|-----------|---------------|---------------|
| MS0 Skeleton + ADRs + OpenAPI draft | 3 | Dev stack runs; schema migration; CI green |
| MS1 Submission → extract → word count | 7 | DOCX/PDF/TXT/RTF/PPTX extract with offset map; error taxonomy; metadata stored |
| MS2 Similarity report on institutional corpus | 12 | Fingerprint + index + matches + score + exclusions; benchmark v1 (precision/recall on labelled set) |
| MS3 Report viewer + PDF + exports | 15 | Highlights/source cards/filters work; PDF matches viewer; JSON/CSV export |
| MS4 API + webhooks + RBAC + SSO | 15 | API flow (create→upload→report→viewer/PDF) + signed webhooks + audit log; tenant isolation tests |
| MS5 LTI 1.3 | 18 | Create assignment via Deep Linking, submit, view report, grade passback in Canvas/Moodle dev instance |
| MS6 AI writing report (beta) | 20 | Calibrated model, abstention band, per-language limits, model card, bias evaluation report |
| MS7 Authorship flags | 19 | Metadata panel + transparent flags + cross-submission comparison |
| MS8 Corpus connectors | 22 | ≥3 open corpus connectors + dedupe + takedown + coverage metadata in reports |
| MS9 Pilot + hardening + docs | 26 | One institutional pilot run; published evaluation + limitations; security & accessibility review |

### Phase 2 success metrics
- Similarity: ≥95% recall on verbatim copy ≥15 words; precision ≥95% on human essays after exclusions; per-language report.
- Exclusions: bibliography/quote detection accuracy measured on a labelled set; delta shown to user.
- AI report: documented FPR on pre-2022 human essays (target ≤1% at display threshold), recall on generated sets, per-L1/L2 parity report; abstention works.
- API: p95 report completion time; webhook delivery success; 100% audit coverage.
- Product: pilot instructor usability score; zero "score presented as verdict" cases.

### Phase 2 risks register (top 5)
1. AI model underperforms on newer LLMs → keep abstention, version models, publish limits, treat as optional module.
2. Fingerprint retrieval too slow at scale → start institutional-scale, shard LSH, load-test early (MS2/MS9).
3. Legal objection to corpus ingestion → open/licensed sources only; takedown; publish policy.
4. LTI certification effort → use proven library and test against real LMS dev instances early (MS5).
5. Scope creep into Clarity-like surveillance → keep process capture out of MVP; design privacy-first optional module later.

## 10. Final verdict

Phase 1 establishes that Turnitin's **documented behaviour** is well understood and reproducible with modern open-source components for the core lexical similarity workflow, reporting, API, LMS integration, metadata analysis and multi-tenant security. The two hard areas are **corpus scale** and **AI/paraphrase detection reliability**; both require explicit honesty about coverage and uncertainty rather than imitation of certainty. An open-source alternative should compete on **transparency, data sovereignty, explainable scores, ethical AI calibration, structured exports and open integration**, while being candid that its corpus is smaller. Phase 2 should begin with M0–M3 (submission → extraction → similarity → viewer) to prove the engine end-to-end before investing in AI detection and corpus expansion.
