# Lantern — Corpus Strategy

Lantern can only compare a submission with text it legally holds. Commercial services
rely on large private archives (web crawls, publisher deals, student-paper archives).
Lantern does not copy those archives. It builds a smaller, auditable corpus from open
sources and tells the reader exactly what was searched.

The report lists, for every check, the repositories searched and how many documents and
words each contains. Coverage is **smaller** than commercial archives and is shown
honestly in the "Corpus coverage" section of each report.

## 1. Repositories

| Repository | Source of material | Indexed full text? |
| --- | --- | --- |
| `INSTITUTION` | Files and texts added by the institution (policies, handbooks, past papers it owns). | Yes |
| `PUBLICATION` | Open-access scholarly works from connectors (OpenAlex CC-licensed PDFs, arXiv preprints, CORE full text) and manually added publications. | Yes |
| `SUBMITTED_WORK` | Previous submissions in the institution, after their own report is built. | Yes |
| `INTERNET` | Open web texts: Wikipedia/Wikimedia extracts and institution-curated web pages. | Yes |
| `CROSSREF` | Crossref metadata as a label for repository selection. | **No** — metadata only, never treated as full text |

## 2. Connectors

| Connector | Full text | Key | Licence handling |
| --- | --- | --- | --- |
| Wikipedia / Wikimedia | Yes, plain-text extracts via the public API | None | CC BY-SA 4.0; attribution and article link stored |
| arXiv | Yes, open PDF downloaded and text-extracted | None | Per-paper licence noted; abstract page link stored |
| OpenAlex | Yes, **only** works with a CC licence and an open-access PDF URL | None (`OPENALEX_MAILTO` optional polite-pool address) | Licence string stored with the source |
| CORE | Yes, when the free API key is set (`CORE_API_KEY`) | Free key | Licence stored; unconfigured connector is listed as "needs key" and does nothing |
| Crossref | No | None (`CROSSREF_MAILTO` optional) | Metadata only; never indexed as full text |
| DOAJ | No | None | Metadata only; never indexed as full text |

Rules applied to every connector result:
- Reject missing title or empty text.
- Enforce a download size limit (15 MB per document in scheduler context) and timeout
  (15 s).
- Never store a source without `url`, `license` (or explicit "unknown/open access" note)
  and `attribution`.
- Deduplicate by content hash (normalized text) and by external id/url.
- Full-text connectors only; metadata-only APIs are shown in the corpus page with a
  "Metadata only" badge and do not add sources.

Run a sync from the UI (corpus page) or the CLI:

```
pnpm --filter @lantern/api corpus:sync --list
pnpm --filter @lantern/api corpus:sync wikimedia "online learning assessment"
pnpm --filter @lantern/api corpus:sync arxiv "academic integrity" 5
pnpm --filter @lantern/api corpus:sync openalex "distance education" 10
pnpm --filter @lantern/api corpus:sync core "formative feedback" 5
```

## 3. What gets indexed

- Text is normalized (whitespace, Unicode) and stored with the source row.
- Winnowed fingerprints (k = 5, w = 4) are stored in `fingerprints`.
- Sources can be excluded from a single report (per-report setting) or deleted by an
  instructor/admin; deleting removes its fingerprints.
- A submission is indexed into `SUBMITTED_WORK` **only after** its own report is built,
  and only when the assignment's "add to repository" option is on. This prevents
  self-matching and respects the assignment's sharing choice.

## 4. Demo corpus

`apps/api/src/seed.ts` creates four short texts written for Lantern and released as CC0 /
CC BY 4.0 demo material (attributed as "demo text authored for Lantern"), plus one demo
essay that deliberately contains matches in all four match groups. The seed exists so a
new installation can show a real report immediately. It is not presented as a real
archive.

## 5. Legal and ethical position

- Store only material whose licence or terms permit text comparison, or that the
  institution owns.
- Keep attribution, licence and source URL beside every source so a reader can open the
  original.
- Do not crawl the web without permission; "INTERNET" in Phase 2 means Wikimedia and
  explicitly added pages, not a general web index.
- Do not scrape commercial publishers or student-paper archives.
- Allow removal: administrators can delete a source, and deleting a submission does not
  leave its text in the corpus (its `SUBMITTED_WORK` source row is removed with it).
- The AI signal never uses submissions as training data; there is no training step.

## 6. Growth path (not built in Phase 2)

1. Institutional OAI-PMH and repository import for theses and past papers.
2. Curated open-web crawl with robots.txt respect and domain allow-list.
3. Per-institution private corpus sharing agreements.
4. Incremental fingerprint indexes for scale beyond in-memory loading.

## 7. Known gaps

- No web-scale crawl; Internet coverage is limited to Wikimedia plus deliberate additions.
- No publisher full text; Crossref and DOAJ are metadata-only.
- Live connector requests were not exercised against the real internet during Phase 2
  verification; connector logic is covered by tests with a mocked `fetch`.
- No OCR, so scanned PDFs contribute no text.
