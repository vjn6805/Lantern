# Database & Indexing Research

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> Diagram: `diagrams/05-database-erd.mmd`.

## 1. Publicly known facts about Turnitin's data stores (VERIFIED behaviour)

Turnitin does not publish its database schema. The following storage-related behaviour is documented:

| Fact | Source |
|------|--------|
| Repositories: global student paper repository ("Standard paper repository"), institution paper repository ("Institution paper repository"), internet archive/live pages, periodicals/publications; API enum adds `PRIVATE`, `CROSSREF`, `CROSSREF_POSTED_CONTENT` | G55, G56, D12 |
| Option to "do not store the submitted papers" — a submission can be checked without adding it to a repository | G56 |
| Submission indexing state is queryable: `GET /submissions/{id}/index` → `is_indexed`; `add_to_index` controls adding to valid node groups for future matching | D12 |
| `extract_text_only` submissions can be indexed but cannot generate full reports or be viewed | D12 |
| Self-match exclusion scopes: `ALL`, `GROUP`, `GROUP_CONTEXT`, `NONE`; explicit list of excluded submission IDs (`submission_auto_excludes`) | D12 |
| Soft delete changes state to `DELETED`; hard delete removes submission info "from Panda and TCA and removes the associated report/index" | D12 |
| Groups and group contexts exist for template exclusion; group owners and roles (`INSTRUCTOR`, `LEARNER`, `EDITOR`, `USER`, `APPLICANT`, `ADMINISTRATOR`, `UNDEFINED`) | D12 |
| EULA acceptances stored per user, language and version | D12 |
| Webhooks stored with signing secret; event types; update/delete | D12 |
| Similarity report outputs: viewer (Cloud Viewer) and PDF; report state and PDF state (`PENDING`, `SUCCESS`, `FAILED`) | D09, D12 |
| Content database scale claims: 47B+ internet pages, 52.5M Wikipedia articles, 81k journals, 190M+ publication items, 1.9B student papers, 200M+ open-access records, 1.4M ProQuest theses, 176 languages | P8, D01, P7 |
| Privacy policy: submissions, writing-process data, usage logs, grades, comments, rubrics stored; retention "varies by type"; de-identified data may be used for model improvement | S01 |

## 2. What is UNKNOWN

- Actual DB engines, schemas, table names, column types (the only leaked internal name is "Panda", likely a submission store; role UNKNOWN).
- How the repository index is stored or sharded.
- Whether reports are stored as JSON, HTML, or recomputed on demand.
- Retention periods for each data class.
- How cross-tenant isolation is implemented.

**Do not present any database schema as Turnitin's.** The ERD in `diagrams/05-database-erd.mmd` is a **proposed schema for our open-source alternative**, built from the documented entities.

## 3. Documented entities (conceptual model)

From the API contract and guides, the following entities exist (VERIFIED existence):
- **Tenant / Institution** (per-tenant URL, licence features)
- **User** (`user_id` external, email, role, language, EULA acceptance)
- **Group / Group Context** (owner, members, attachment; used for template exclusion & sharing)
- **Submission** (id, owner, title, status, timestamps, metadata: submitter/owners/group/group_context, `original_submitted_time`, custom metadata JSON, `extract_text_only`)
- **File** (original upload, extracted text, PDF)
- **Repository / Index** (internet, publications, submitted works, private, crossref) with index state per submission
- **Similarity Report** (generation settings: repositories, auto-excludes, self-match scope, priority; view settings: exclusions; status; score; matches; source list)
- **Match** (span in submission, span in source, source type, citation/quote group, matched words)
- **Source** (repository, URL/title/authors, crawl/submission date, quality weight)
- **AI Writing Report** (overall %, per-sentence flags, model version, language, eligibility status)
- **Authorship Report** (files compared, metadata fields, flags, prediction score, priority)
- **Webhook** (id, url, event types, signing secret)
- **Audit / Logs** (who viewed/exported/deleted what)

## 4. Proposed schema for our platform (INFERRED — design, not Turnitin fact)

### 4.1 PostgreSQL (system of record)

```sql
-- Tenancy & identity
institutions(id, name, slug, plan, data_region, retention_days, created_at)
users(id, institution_id, external_id, email, display_name, role, locale, status, created_at)
memberships(id, institution_id, user_id, role, course_id)
courses(id, institution_id, name, code, term, lms_context_id)
enrollments(course_id, user_id, role)
eula_acceptances(id, user_id, version, language, accepted_at)
api_keys(id, institution_id, name, hashed_key, scopes, created_by, revoked_at)
lti_registrations(id, institution_id, platform, client_id, deployment_id, keys_json)

-- Assignments & submissions
assignments(id, course_id, title, instructions, type, start_at, due_at,
            feedback_release_at, max_points, settings jsonb, created_by)
submissions(id, assignment_id, student_id, title, status, submitted_at,
            words_total, language, sha256, original_object_key, text_object_key,
            extract_text_only bool, repo_policy, version, deleted_at)
submission_versions(id, submission_id, version, created_at, sha256, words_total)
metadata_extractions(submission_id, format, author, last_modified_by,
            page_size, software, created_at_file, modified_at_file,
            revision_count, editing_minutes, hidden_text bool, spelling_variant,
            raw jsonb)
process_events(id, submission_id, user_id, kind, offset_ms, payload jsonb) -- Clarity only

-- Similarity
reports(id, submission_id, kind, status, revision, requested_by, priority,
        settings jsonb, created_at, completed_at)
report_scores(report_id, overall_pct, matched_words, total_words,
              groups jsonb, exclusions jsonb)
matches(id, report_id, query_start, query_end, matched_words, group_label,
        source_id, source_start, source_end, exactness, score)
sources(id, repository, external_id, url, title, authors, published_at,
        crawled_at, content_hash, quality_weight, metadata jsonb)

-- AI
ai_reports(id, submission_id, status, eligibility_reason, language,
           model_version, overall_pct, qualifying_sentences, flagged_sentences,
           abstained bool, created_at)
ai_sentences(id, ai_report_id, sent_index, char_start, char_end, score,
             flagged bool, paraphrase_score)

-- Authorship
authorship_reports(id, institution_id, subject_user_id, created_by, status,
                   prediction_score, priority, created_at)
authorship_files(authorship_report_id, submission_id, role)
authorship_flags(id, authorship_report_id, kind, severity, detail jsonb)

-- Integrations & audit
webhooks(id, institution_id, url, event_types text[], secret_ref, active)
webhook_deliveries(id, webhook_id, event_type, payload jsonb, status,
                   attempts, last_attempt_at, next_attempt_at)
report_views(id, report_id, user_id, viewed_at, ip_hash, action)
audit_log(id, institution_id, actor_id, action, entity, entity_id, detail jsonb, at)
```

Key indexes: `submissions(assignment_id, student_id)`, `matches(report_id)`, partial index on `submissions(deleted_at)`, GIN on `settings jsonb` only if needed, `ai_sentences(ai_report_id)`.

### 4.2 Object storage
```
s3://<tenant>/originals/<submission_id>/<sha256>.<ext>     (immutable)
s3://<tenant>/text/<submission_id>/<version>.txt           (extracted plain text)
s3://<tenant>/structure/<submission_id>/<version>.json     (char→page/para/style map)
s3://<tenant>/reports/<report_id>/viewer.json              (match spans, sources)
s3://<tenant>/reports/<report_id>/<report_id>.pdf
s3://corpus/<repository>/<source_id>.txt                   (corpus documents)
```
Lifecycle: delete originals after retention; keep fingerprints/flags if policy allows; encrypt with per-tenant KMS keys.

### 4.3 Fingerprint & candidate index (INFERRED)

Option A — search engine (OpenSearch/Elasticsearch):
- Index `fingerprints`: `{hash: long, doc_id, pos, repo}`; inverted index on `hash`.
- Index `sources_meta`: source documents.
- Query: batch of query hashes → terms lookup → aggregate by doc_id and positions.
- Scale: billions of fingerprints need sharding by repository + hash prefix. Cost is significant.

Option B — custom / columnar:
- Store sorted arrays of `(hash, doc_id, pos)` in Parquet/ClickHouse; query by hash joins.
- MinHash signatures (e.g., 128 hashes) in a separate table; LSH bands (20 bands × 8 rows) for candidate retrieval.

Recommended hybrid:
1. **Candidate retrieval** with MinHash + LSH (cheap, high recall).
2. **Exact fingerprint verification** with an inverted index (or hash lookup) limited to candidates.
3. **Posting-list scan** for web-scale single-repository lookups where candidates are too many.

Repository partitioning:
- `internet` (public, global), `publications` (global), `student_global`, `institution_<id>` (private), `crossref`.
- Tenant queries fan out to allowed partitions only; private partitions never cross tenants.

### 4.4 Corpus ingestion pipeline (INFERRED)
```
source feed → fetch → boilerplate removal (boilerpipe/trafilatura) → language ID
→ dedupe (SHA-256 + SimHash of content) → canonical URL + title + authors + date
→ normalise → fingerprint → index + store text (optional compressed) → update crawl_time
```
Corpus source ideas: Common Crawl, Wikimedia dumps, OpenAlex/Crossref/CORE/arXiv/DOAJ, publisher XML feeds, institutional repository exports, open-access PDFs, retraction/paper-mill lists.

## 5. Report storage and regeneration (INFERRED)

- Store a **report revision** per regeneration (settings/exclusions snapshot) so the same report can be reproduced and audited.
- Store `viewer.json` with spans in normalised character offsets + the version/checksum of extracted text; the viewer re-maps to display text.
- Applying a filter creates a new revision computed from stored matches (no re-search needed) — matches Turnitin's documented behaviour that exclusions "recalculate" the report (G07, R02).
- PDF renders from a viewer revision snapshot; PDFs are cached and invalidated on new revision.

## 6. Retention, deletion and privacy in the data layer (VERIFIED policy + INFERRED design)

- Hard delete must remove original, extracted text, structure map, reports, viewer data, PDFs, fingerprints from the live index (plus tombstone for async index removal). (D12 describes hard delete removing report/index)
- Soft delete marks state `DELETED`, keeps data for recovery/retention window (INFERRED).
- Institution-scoped private repositories must be excluded from other tenants' queries by construction (partition per tenant).
- Option "do not store" must prevent adding to any repository index while still allowing the report to be computed (G56).
- Audit every access to reports and exports; support student data-subject requests through the institution (S01).

## 7. Scale estimates for planning (INFERRED)

| Corpus | Docs | Fingerprints/doc (approx.) | Total fingerprints |
|--------|------|----------------------------|---------------------|
| Web (subset first) | 100M pages | 400 | 40B |
| Scholarly | 10M | 600 | 6B |
| Student repository | 1M | 500 | 500M |

Start with an institutional corpus (your own submissions) + 1M open scholarly abstracts/full texts + a bounded web subset; design index sharding from day one but do not attempt web scale for the MVP.
