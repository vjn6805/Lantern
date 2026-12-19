# Source References

> Phase 1 research · Last updated: 2026-12-19
> Every source below was read or retrieved during this investigation. Evidence tags used across the documentation:
> **VERIFIED** = supported by an official Turnitin page, the official Turnitin Core API (TCA) contract, or a direct observation in this project.
> **INFERRED** = a technically plausible deduction from available evidence; not a Turnitin statement.
> **UNKNOWN** = proprietary or not publicly available.

## 1. Turnitin product pages

| ID | Source | Used for |
|----|--------|----------|
| P1 | https://www.turnitin.com/ | Homepage, product family, public web capture (REA) |
| P2 | https://in.turnitin.com/products/similarity/ | Similarity product page, FAQ, public web capture (REA) |
| P3 | https://www.turnitin.com/products/similarity | "How does Turnitin generate a Similarity Report?" (phrases with IDs, database size, NLP) |
| P4 | https://in.turnitin.com/products/feedback-studio/ | Feedback Studio features (grading, QuickMarks, rubrics, writing space, multipart) |
| P5 | https://www.turnitin.com/products/feedback-studio/clarity | Turnitin Clarity (writing process playback, AI assistant guardrails) |
| P6 | https://in.turnitin.com/products/originality/ | Originality add-on (AI writing, paraphrasing/bypassing, Authorship report, document metadata) |
| P7 | https://www.turnitin.com/products/ithenticate/ | iThenticate content database figures |
| P8 | https://www.turnitin.com/blog/what-is-ithenticate-who-is-it-for | Content database breakdown: web crawler, publications, repositories, 176 languages |

## 2. Turnitin Guides (official product documentation)

### Similarity Report
| ID | Source | Used for |
|----|--------|----------|
| G01 | https://guides.turnitin.com/hc/en-us/articles/24194876779661-Overview-of-the-new-Similarity-Report-experience | Overall similarity, match groups, source cards, filters |
| G02 | https://guides.turnitin.com/hc/en-us/articles/25042947311757-Student-overview-of-the-new-Similarity-Report-experience | Student view, comparison targets |
| G03 | https://guides.turnitin.com/hc/en-us/articles/23435833938701-Understanding-the-similarity-score | Score meaning, no plagiarism judgement |
| G04 | https://guides.turnitin.com/hc/en-us/articles/23713493434253-Understanding-the-similarity-score-for-students | Score formula, why reports may be missing, 24h resubmission delay |
| G05 | https://guides.turnitin.com/hc/en-us/articles/27395528629517-Navigating-the-new-enhanced-Similarity-Report | Match groups, source cards, side panel |
| G06 | https://guides.turnitin.com/hc/en-us/articles/23438306524173-Navigating-the-Similarity-Report | Match overview, match breakdown, source box |
| G07 | https://guides.turnitin.com/hc/en-us/articles/23539146689549-How-exclusion-filters-refine-the-Similarity-Report | Bibliography exclusion, fallback phrases, quote exclusion |
| G08 | https://guides.turnitin.com/hc/en-us/articles/23503006879885-Using-exclusions-and-filters | Small-match exclusion by % or word count (min 8 words default) |
| G09 | https://guides.turnitin.com/hc/en-us/articles/23476785544973-Managing-filters-and-exclusions-in-the-Similarity-Report | Filter panel workflow |
| G10 | https://guides.turnitin.com/hc/en-us/articles/27881575386125-Downloading-and-sharing-the-Similarity-Report | PDF download, three PDF sections, no bulk download |
| G11 | https://guides.turnitin.com/hc/en-us/articles/30872471895821-Submission-Details-and-Document-Details-in-the-new-Similarity-Report | Document metadata fields shown in report |
| G12 | https://guides.turnitin.com/hc/en-us/articles/23980873584909-Viewing-document-details | Document Details panel (metadata, spelling, images) |

### Submissions and file handling
| ID | Source | Used for |
|----|--------|----------|
| G20 | https://guides.turnitin.com/hc/en-us/articles/23929463501965-File-requirements-for-accepting-submissions-in-Turnitin | Accepted file types, 100MB, 800 pages, 20 words |
| G21 | https://guides.turnitin.com/hc/en-us/articles/22047038689037-File-requirements-for-student-submission | Student submission file rules |
| G22 | https://guides.turnitin.com/hc/en-us/articles/21928839514509-Uploading-a-file-to-a-folder | Folder upload, ZIP rules, supported file list |
| G23 | https://guides.turnitin.com/hc/en-us/articles/40526459822733-View-and-understand-word-count-in-Turnitin | Word-count processing per file type; PDF text layer; CJK counting |
| G24 | https://helpcenter.turnitin.com/hc/en-us/articles/28130591814157 | "20 words or more" error, no OCR for scanned PDFs by default |
| G25 | https://helpcenter.turnitin.com/hc/en-us/articles/27811963874829 | Submission troubleshooting checklist |

### AI writing detection
| ID | Source | Used for |
|----|--------|----------|
| G30 | https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report | AI report UI: overall %, submission breakdown, categories, qualifying text |
| G31 | https://guides.turnitin.com/hc/en-us/articles/28294949544717-AI-writing-detection-model | Model release history (AIW updates, paraphrasing categories) |
| G32 | https://guides.turnitin.com/hc/en-us/articles/28234943089933-File-requirements-for-an-AI-Writing-Report | AI report limits: 100MB, 300–30,000 words, languages, file types |
| G33 | https://guides.turnitin.com/hc/en-us/articles/28457596598925-How-to-access-the-AI-Writing-Report | Indicator colours, asterisk `*%` behaviour |
| G34 | https://guides.turnitin.com/hc/en-us/articles/29645383597965-Turnitin-product-updates | Oct 2026 English update; Dec 2026 French/Greek; Aug 2026 unified blue highlight |
| G35 | https://guides.turnitin.com/hc/en-us/articles/27251688507533-Turnitin-release-notes | Release notes: AI paraphrase category merged (Aug 2026), assignment type renames |
| G36 | https://helpcenter.turnitin.com/hc/en-us/articles/46245332050317 | `*%` display in 1–19% range |
| G37 | https://helpcenter.turnitin.com/hc/en-us/articles/46468418712461 | AI report eligibility rules |
| G38 | https://storage.pardot.com/45292/1729701553vv7OuAJr/TII_AI_HE_AIWritingDetectionModel_Whitepaper_US_0924__1_.pdf | **AI whitepaper (Aug 2024)**: AIW-2 / AIR-1 architecture, windowing, thresholds, FPR/recall tables, ELL bias test |
| G39 | https://www.turnitin.com/blog/ai-writing-detection-what-academic-leaders-need-to-know | 2026 description of sentence segmentation, segment scoring, pooling |
| G40 | https://www.turnitin.com/blog/ai-writing-detection-what-leaders-need-to-know-as-technology-matures | 2024 description of windowing and averaging |
| G41 | https://www.turnitin.com/blog/ai-paraphrasing-detection-strengthening-the-integrity-of-academic-writing | AI paraphrasing detection rationale |
| G42 | https://www.turnitin.com/press/turnitin-new-ai-paraphrasing-detection-feature | Press release, 16 Jul 2024 |
| G43 | https://www.turnitin.com/blog/how-turnitin-is-simplifying-ai-detection-for-educators-and-publishers | Aug 2026 unified highlight change |

### Authorship, document metadata, assignment types
| ID | Source | Used for |
|----|--------|----------|
| G50 | https://guides.turnitin.com/hc/en-us/articles/22449695427981-The-Authorship-Report | Authorship report fields (document details, metadata) |
| G51 | https://guides.turnitin.com/hc/en-us/articles/22042613944845-The-Authorship-Dashboard | Dashboard criteria (prediction score ≥ 0.573), priority, flags |
| G52 | https://guides.turnitin.com/hc/en-us/articles/22043249186701-Creating-an-Authorship-Report | Paper ID lookup, up to 100 recent submissions |
| G53 | https://guides.turnitin.com/hc/en-us/articles/22040264085133-Getting-Started-with-Authorship-for-Investigators | Investigator workflow |
| G54 | https://guides.turnitin.com/hc/en-us/articles/24137869621005-Assignment-types | Standard vs Standard (Classic), feature matrix |
| G55 | https://guides.turnitin.com/hc/en-us/articles/36214251672973-Standard-assignment-settings | Repository options, report timing |
| G56 | https://guides.turnitin.com/hc/en-us/articles/23617707787149-Optional-assignment-settings | Optional Classic settings: repositories, rubrics, report options |
| G57 | https://guides.turnitin.com/hc/en-us/articles/36213731816973-Creating-a-Standard-assignment | Assignment creation workflow |
| G58 | https://guides.turnitin.com/hc/en-us/articles/36460423146253-Managing-the-Standard-assignment | Assignment inbox actions: search, refresh, download, resync grades |
| G59 | https://guides.turnitin.com/hc/en-us/articles/36246136051725-New-Turnitin-Feedback-Studio-FAQ | New Feedback Studio features and report modes |
| G60 | https://guides.turnitin.com/hc/en-us/articles/21340839902477-Account-settings-for-Turnitin-Feedback-Studio-and-Originality-Check | Account-level settings (online grading, translated matching) |
| G61 | https://helpcenter.turnitin.com/hc/en-us/articles/48227620316685 | Retired legacy Feedback Studio tabs/tools |

### Draft Coach and Clarity
| ID | Source | Used for |
|----|--------|----------|
| G70 | https://guides.turnitin.com/hc/en-us/articles/28423411707533-Turnitin-Draft-Coach-FAQ | Draft Coach scope, repositories, no storage, 3 checks |
| G71 | https://guides.turnitin.com/hc/en-us/articles/21993823262989-Adding-Draft-Coach-to-a-Google-Doc | Draft Coach in Google Docs (3 similarity checks) |
| G72 | https://guides.turnitin.com/hc/en-us/articles/21994237186061-Adding-Draft-Coach-to-Microsoft-Word-Online | Draft Coach in Word Online |
| G73 | https://guides.turnitin.com/hc/en-us/articles/21993429763469-Understanding-your-Draft-Coach-reports | Draft Coach report interpretation |
| G74 | https://guides.turnitin.com/hc/en-us/articles/37195716344205-Introduction-to-the-Clarity-Assignment | Clarity writing space and Writing Report |
| G75 | https://guides.turnitin.com/hc/en-us/articles/36917894295693-Creating-a-Clarity-assignment | Clarity assignment settings, AI chat, grammar check |
| G76 | https://guides.turnitin.com/hc/en-us/articles/36917529868429-AI-Tools-with-Turnitin-Clarity | Clarity AI tools, language limits for AI detection |

### LMS and LTI
| ID | Source | Used for |
|----|--------|----------|
| G80 | https://guides.turnitin.com/hc/en-us/articles/21852028157965-Available-LTI-1-3-integrations | LMS compatibility list |
| G81 | https://guides.turnitin.com/hc/en-us/articles/36405274682381-Moodle-LTI-1-3-quickstart-guide | Moodle LTI 1.3 flow |
| G82 | https://guides.turnitin.com/hc/en-us/articles/36404717626125-Canvas-LTI-1-3-quickstart-guide | Canvas LTI 1.3 flow, field mapping |
| G83 | https://guides.turnitin.com/hc/en-us/articles/35885455889421-Blackboard-LTI-1-3-quickstart-guide | Blackboard LTI 1.3 flow |
| G84 | https://guides.turnitin.com/hc/en-us/articles/23765655836941-Download-Turnitin-s-Moodle-plugin | Moodle Direct V2 and plagiarism plugin versions |
| G85 | https://guides.turnitin.com/hc/en-us/articles/22242328265613-Submitting-to-an-assignment-using-Moodle-Plagiarism-Integrity-Plugin | Student submission through Moodle plugin |

## 3. Turnitin developer documentation (official)

| ID | Source | Used for |
|----|--------|----------|
| D01 | https://developers.turnitin.com/turnitin-core-api | TCA overview, REST, SOC2, data-center and content figures |
| D02 | https://developers.turnitin.com/turnitin-lti | LTI 1.3 / LTI Advantage Complete (1EdTech certified) |
| D03 | https://developers.turnitin.com/turnitin-lti/required-workflows | Deep Linking, instructor/student/grading/registration/deployment flows |
| D04 | https://developers.turnitin.com/turnitin-lti/lti-faq | Live LTI 1.3 partners, roster/email behaviour |
| D05 | https://developers.turnitin.com/turnitin-core-api/best-practice/eula-workflow | EULA version polling, presentation before submission |
| D06 | https://developers.turnitin.com/turnitin-core-api/best-practice/retry-polling | Webhook retries up to 24h; poll every 30 min fallback |
| D07 | https://developers.turnitin.com/turnitin-core-api/best-practice/exposing-tca-settings | Integration settings, indexing, viewer permissions |
| D08 | https://developers.turnitin.com/turnitin-core-api/certification-review | Integration certification review questions |
| D09 | https://developers.turnitin.com/turnitin-core-api/information-for-ithenticate-integrators | Migration flow, Cloud Viewer URL (60s validity, 1h session) |
| D10 | https://developers.turnitin.com/turnitin-core-api/migrating-from-ephorus-api | API design differences, viewer behaviour, search repositories |
| D11 | https://developers.turnitin.com/turnitin-core-api/faq | `exclude_small_matches` default 8; license-dependent features |
| D12 | https://github.com/turnitin/turnitin-core-api (tca-openapi.yaml, v1.0.258, retrieved via search excerpts) | Endpoint paths, headers, schemas, enums, webhook events |
| D13 | https://github.com/turnitin/tca-client-javascript and https://github.com/turnitin/tca-client-java | Generated clients; "Panda" reference in delete description; roles enum |
| D14 | https://automatable.tools/turnitin | Summary of TCA auth headers and endpoint set (third-party; corroboration only) |

## 4. Security and privacy

| ID | Source | Used for |
|----|--------|----------|
| S01 | https://help.turnitin.com/Privacy_and_Security/Privacy_and_Security.htm | Turnitin Services Privacy Policy (last updated 4 Feb 2026): data categories, purposes, FERPA, security, retention, GDPR, transfers, DPF |
| S02 | https://help.turnitin.com/hc/en-us/articles/27377195682317-Turnitin-Services-Privacy-Policy | Policy mirror |
| S03 | https://help.turnitin.com/hc/en-us/articles/29025093477901-Turnitin-End-User-License-Agreement | EULA reference |
| S04 | https://help.turnitin.com/hc/en-us/articles/27911463857677-System-requirements | System requirements reference |

## 5. Detection-methodology background (independently published)

| ID | Source | Used for |
|----|--------|----------|
| R01 | https://www.turnitin.com/blog/the-detection-is-in-the-details | Turnitin's 2016 description: keyword, string, style, fingerprint approaches; "fingerprint-based" |
| R02 | https://guides.ithenticate.com/hc/en-us/articles/27244486101261-FAQs-about-the-Similarity-Report | "digital fingerprint", index formula, best-match tie-breaking rules |
| R03 | Schleimer, Wilkerson & Aiken (2003), *Winnowing: Local Algorithms for Document Fingerprinting*, ACM SIGMOD. https://theory.stanford.edu/~aiken/publications/papers/sigmod03.pdf | Winnowing, k-gram fingerprints, MOSS |
| R04 | Dolos algorithm docs — https://dolos.ugent.be/about/algorithm.html | Rolling hash, k-grams, winnowing window |
| R05 | JPlag — https://github.com/jplag/JPlag | Open-source pairwise similarity engine (mostly source code) |
| R06 | Foltýnek, Meuschke & Gipp (2020), *Testing of support tools for plagiarism detection*, Int. J. Educ. Technol. High. Educ. 17:46. https://doi.org/10.1186/s41239-020-00192-4 | Independent tool tests: paraphrase/translation limits, language coverage, Wikipedia copies |
| R07 | Weber-Wulff et al. (2023), *Testing of detection tools for AI-generated text*, Int. J. Educ. Integrity 19:26. https://doi.org/10.1007/s40979-023-00146-z | AI detector evaluation: paraphrase sensitivity, false positives, Turnitin 0% FP in that sample |
| R08 | Meuschke et al. (2019), *Academic Plagiarism Detection: A Systematic Literature Review*, ACM CSUR. https://dl.acm.org/doi/10.1145/3345317 | Retrieval vs. verification stages; fingerprint indexing; hash-collision caveat |
| R09 | *Plagiarism Meets Paraphrasing* (2013), Computational Linguistics 39(4). https://direct.mit.edu/coli/article/39/4/917/1450 | Paraphrase mechanisms in plagiarism |
| R10 | R package `textreuse` docs — https://docs.ropensci.org/textreuse/ | MinHash + LSH, shingling, local alignment for text reuse |
| R11 | FindMyText — https://arxiv.org/html/2607.10020v2 | Fingerprint chains for containment detection in large web corpora |
| R12 | PARAPHRASUS benchmark — https://aclanthology.org/2025.coling-main.585.pdf | Difficulty of paraphrase detection; over-confident classifiers |
| R13 | *The Problem with False Positives: AI Detection Unfairly Accuses Scholars* (2024), The Serials Librarian. https://doi.org/10.1080/0361526X.2024.2433256 | Harm from false positives; bias against non-native writers |
| R14 | Comparative study of algorithms for ChatGPT-paraphrased text (2025), J. Big Data. https://doi.org/10.1186/s40537-025-01082-0 | Open-source classifier accuracy and language dependence |
| R15 | ARS — https://helpcenter.turnitin.com/hc/en-us/articles/46468418712461 and R13 | Limits of detection as proof of authorship |

## 6. Direct REA evidence produced in this project

| ID | Artefact | Description |
|----|----------|-------------|
| E01 | `rea-evidence/rea-public-web-capture.json` | REA `capture-browser-scenario` evidence ID `ev_598e6fbd2b2d88e48a423263b50c55d4e80a9eae941bae08137d4b55c80e06d4` (summary view `ev_2b1277d1a22c0abcff9458e62ce9f5928cdbea74f975d558f8af8811a51aff83`). Controlled headless Chromium (Edge 159.0.4402.55) visit to `https://www.turnitin.com/` and `https://in.turnitin.com/products/similarity/`. 155 network transactions; origins observed: `www.turnitin.com`, `in.turnitin.com`, `cdn.cookielaw.org`, `geolocation.onetrust.com`, `googletagmanager.com`, `google.com` (reCAPTCHA), `gstatic.com`, `players.brightcove.net`, `j.6sc.co`, `fonts.googleapis.com`, `fonts.gstatic.com`. **Scope: public marketing/product pages only. This is not the authenticated product application.** |
| E02 | `rea-evidence/scenario-similarity.json` | The declared REA scenario (replayable). Step 3 (`wait-heading`) failed on a strict-mode `h1` locator violation (two `h1` elements). The navigation and network capture for steps 1–2 completed. |

## 7. Sources deliberately NOT used as evidence

- Login-gated pages, institutional tenants, Turnitin admin consoles, any account-restricted data.
- Third-party "how Turnitin works" blogs that speculate on internal algorithms.
- Any claim about Turnitin's model weights, training corpora, database schema, or proprietary endpoints. These are recorded as **UNKNOWN**.
