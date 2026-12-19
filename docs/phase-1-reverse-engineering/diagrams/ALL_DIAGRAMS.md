# All Diagrams (Mermaid source)

> Generated from the `.mmd` files in this folder. Render with any Mermaid-compatible viewer (GitHub, VS Code, Mermaid Live, or `dashboard.html`).
> Green/blue = verified behaviour or standard component; yellow = inferred/proposed.

## System Architecture

_Overall system architecture: documented channels and behaviour with inferred internal components._

Source: `01-system-architecture.mmd`

```mermaid
flowchart TB
    subgraph Clients["Clients (VERIFIED channels)"]
        WUI["Turnitin Web UI<br/>Feedback Studio / Similarity / Clarity"]
        LMS["LMS via LTI 1.1 / 1.3<br/>Canvas, Moodle, Blackboard, D2L"]
        INT["TCA API Integrators"]
        DC["Draft Coach<br/>Google Docs / Word Online"]
    end

    subgraph Edge["Edge / Identity (INFERRED internals)"]
        GW["API Gateway + AuthN<br/>SSO, LTI launch, API key, EULA, tenancy"]
        RL["Rate Limiting / 429"]
    end

    subgraph Core["Core Services (behaviour VERIFIED, components INFERRED)"]
        SUB["Submission Service<br/>upload, validate, store, versions"]
        ASG["Assignment / Course Service<br/>settings, repositories, due dates"]
        RPT["Report Service<br/>viewer URL, PDF, exports"]
        ADM["Admin Console<br/>features, API scopes, permissions"]
        IDXAPI["Index API<br/>is_indexed / add_to_index"]
    end

    subgraph Async["Async Processing (jobs VERIFIED, queue tech INFERRED)"]
        Q["Job Queue / Event Bus<br/>priority lane"]
        EXT["Extract Worker<br/>DOCX/PDF/RTF/TXT/PPTX"]
        MET["Metadata / Authorship Worker"]
        FP["Fingerprint Worker<br/>k-gram + winnowing"]
        SIM["Similarity Worker<br/>search, align, score, group"]
        AI["AI Detection Worker<br/>AIW-2 family + AIR-1 (GPU)"]
        PDF["PDF Render Worker"]
    end

    subgraph Data["Storage (INFERRED engines)"]
        OS["Object Storage<br/>originals, extracted text, PDFs"]
        PG["PostgreSQL<br/>tenants, users, submissions, reports, audit"]
        FIDX["Fingerprint / Search Index<br/>OpenSearch / ClickHouse / GIN"]
        LSH["MinHash + LSH Bands"]
        CACHE["Redis<br/>cache + queues"]
        MODEL["Model Registry<br/>versioned weights + calibration"]
    end

    subgraph Corpus["Corpus Pipeline (VERIFIED sources, INFERRED design)"]
        CRAWL["Web Crawler<br/>current + archived pages"]
        SCHOL["Publication Feeds<br/>journals, Crossref, repositories"]
        REPO["Student Paper Repository<br/>global + institution-private"]
        DEDUP["Normalise + Dedupe<br/>boilerplate removal"]
    end

    subgraph External["Licensed / Internal Services"]
        VIEW["Cloud Viewer<br/>short-lived URL (60 s), session 1 h"]
        WH["Webhooks<br/>HMAC signed, retry 24 h"]
    end

    WUI --> GW
    LMS --> GW
    INT --> GW
    DC --> GW
    GW --> RL --> SUB
    GW --> ASG
    GW --> RPT
    GW --> ADM
    GW --> IDXAPI

    SUB --> OS
    SUB --> PG
    SUB --> Q
    ASG --> PG
    IDXAPI --> FIDX
    Q --> EXT --> MET --> FP --> SIM --> AI --> PDF
    EXT --> OS
    MET --> PG
    FP --> FIDX
    FP --> LSH
    SIM --> FIDX
    SIM --> LSH
    SIM --> PG
    AI --> MODEL
    AI --> PG
    PDF --> OS
    RPT --> VIEW
    RPT --> OS
    RPT --> PG
    SIM --> WH
    SUB --> WH
    CRAWL --> DEDUP
    SCHOL --> DEDUP
    REPO --> DEDUP
    DEDUP --> FP
    DEDUP --> OS
    PG --> CACHE

    classDef verified fill:#d4edda,stroke:#155724,color:#000
    classDef inferred fill:#fff3cd,stroke:#856404,color:#000
    class WUI,LMS,INT,DC,SUB,ASG,RPT,ADM,IDXAPI,Q,EXT,FP,SIM,AI,PDF,VIEW,WH,CRAWL,SCHOL,REPO,OS,FIDX,MODEL verified
    class GW,RL,MET,PG,LSH,CACHE,DEDUP inferred

```

## Submission & Processing Flow

_From upload to report: validation, extraction, metadata, indexing, similarity and AI jobs._

Source: `02-submission-processing-flow.mmd`

```mermaid
flowchart TD
    A["Student / Instructor / API creates submission<br/>(file, paste, LTI, Clarity, folder)"] --> B{"EULA required?<br/>tenant.require_eula"}
    B -- "Yes, not accepted" --> B1["Show EULA → accept for user_id"]
    B1 --> C
    B -- "No / accepted" --> C["Validate<br/>type allow-list · ≤100 MB · ≤800 pages<br/>file name Unicode"]
    C -->|fail| E1["Reject with reason code<br/>(e.g. 20-word error, unsupported type)"]
    C -->|pass| D["Store original file<br/>SHA-256 · object storage · audit event"]
    D --> E["Extract text + structure map<br/>DOCX/PDF/RTF/TXT/PPTX/ODT/HWP"]
    E --> E2{"Extractable words ≥ 20?"}
    E2 -- "No" --> E3["FAIL: 'must contain 20 words or more'<br/>image-only PDF, scanned doc"]
    E2 -- "Yes" --> F["Normalise text (match view)<br/>keep char-offset map to display view"]
    F --> G["Count words (language-aware)<br/>store total_words"]
    G --> H["Extract metadata<br/>author, last modified by, page size,<br/>software, dates, hidden text"]
    H --> I["Status: processing → COMPLETE<br/>emit SUBMISSION_COMPLETE / webhook / poll"]
    I --> J{"Assignment report timing"}
    J -- "At submission" --> K["Enqueue similarity report"]
    J -- "On due date" --> J1["Hold until due date"]
    J1 --> K
    I --> L{"AI report eligible?<br/><100MB · 300–30,000 words<br/>docx/pdf/txt/rtf · supported language"}
    L -- "No" --> L1["Gray AI indicator (not processed)"]
    L -- "Yes" --> M["Enqueue AI detection job"]
    I --> N{"Store in repository?<br/>assignment setting"}
    N -- "Global / institution" --> O["Fingerprint + add to index<br/>(add_to_index)"]
    N -- "Do not store" --> P["No index entry"]
    O --> Q["is_indexed = true"]
    K --> R["Similarity Worker"]
    M --> S["AI Worker"]
    R --> T["Similarity Report revision<br/>status COMPLETE · SIMILARITY_COMPLETE"]
    S --> U["AI Writing Report<br/>overall %, sentence flags, model version"]
    T --> V["Viewer URL (60 s) / PDF / UI inbox"]
    U --> V
    W["Resubmission / overwrite"] --> X{"Within 24 h cooldown?"}
    X -- "Yes" --> X1["No new Similarity Report yet"]
    X -- "No" --> I

```

## Similarity Detection Pipeline

_Fingerprint → candidate retrieval → verification → ranking → exclusions → score._

Source: `03-similarity-pipeline.mmd`

```mermaid
flowchart LR
    subgraph Input["Query document"]
        T["Extracted normalised text<br/>token positions ↔ char offsets"]
        K["k-gram hashing<br/>(rolling hash, VERIFIED concept 'phrases with IDs')"]
        W["Winnowing / fingerprint set<br/>(min hash per window) *params UNKNOWN*"]
        T --> K --> W
    end

    subgraph Retrieval["Candidate retrieval (INFERRED / standard)"]
        INV["Inverted fingerprint index<br/>hash → (doc_id, pos)"]
        MH["MinHash signature + LSH bands"]
        CAND["Candidate documents"]
        W --> INV --> CAND
        W --> MH --> CAND
    end

    subgraph Repos["Repositories (VERIFIED enum)"]
        R1["INTERNET"]
        R2["PUBLICATION"]
        R3["SUBMITTED_WORK"]
        R4["PRIVATE (institution)"]
        R5["CROSSREF / POSTED_CONTENT"]
    end
    R1 & R2 & R3 & R4 & R5 --> INV

    subgraph Verify["Verification & match building (INFERRED)"]
        ALIGN["Position mapping + merge contiguous spans<br/>gap tolerance · optional local alignment"]
        MATCH["Match objects<br/>{query span, source span, words, exactness}"]
        RANK["Best-source ranking<br/>publication > internet · newer crawl wins (VERIFIED tie-breaks)"]
        CAND --> ALIGN --> MATCH --> RANK
    end

    subgraph Post["Report post-processing (VERIFIED behaviour)"]
        EXC["Exclusions<br/>quotes · bibliography · small matches (<8 words default)<br/>specific sources · auto-excludes / self-match scope"]
        GRP["Match groups<br/>Not Cited/Quoted · Missing Quotations<br/>Missing Citation · Cited & Quoted"]
        SCORE["Score = matched words ÷ total words × 100<br/>recomputed after exclusions"]
        REV["Report revision stored<br/>viewer.json + PDF"]
        RANK --> EXC --> GRP --> SCORE --> REV
    end

    subgraph Corpus["Corpus ingestion (INFERRED design)"]
        F["Web / publications / papers"] --> BOIL["Boilerplate removal · language ID · dedupe"] --> K2["Fingerprint"] --> IDX2["Index + LSH"]
        IDX2 --> INV
    end

```

## AI Detection Pipeline

_Verified product logic for AIW-2 family scoring, 20% threshold, abstention and AIR-1._

Source: `04-ai-detection-pipeline.mmd`

```mermaid
flowchart TD
    A["Submission text"] --> B{"Eligible?<br/><100 MB · .docx/.pdf/.txt/.rtf<br/>300–30,000 words"}
    B -- "No" --> B1["Not processed · gray indicator"]
    B -- "Yes" --> C["Language classifier<br/>language with largest share of text (VERIFIED)"]
    C --> D{"Supported language?<br/>EN, ES, JA, AR, DE, NL, TR, FR, EL"}
    D -- "No" --> B1
    D -- "Yes" --> E["Select AIW model for language<br/>(language-specific tokenizer + splitter)"]
    E --> F["Extract qualifying prose sentences<br/>(exclude title pages, references, short fragments)"]
    F --> G["Build overlapping segment windows<br/>~few hundred words / 5–10 sentences<br/>stride = 1 sentence (VERIFIED description)"]
    G --> H["Transformer classifier (AIW-2 family)<br/>window score p(AI) ∈ [0,1]"]
    H --> I["Sentence score = weighted average<br/>of all windows containing the sentence"]
    I --> J{"Sentence score > threshold?<br/>(threshold value UNKNOWN, per model)"}
    J -- "Yes" --> K["Sentence flagged AI-generated"]
    J -- "No" --> L["Sentence not flagged"]
    K --> M{"Document share of flagged<br/>sentences > 20%?"}
    M -- "No (1–19%)" --> N["Abstain: show '*%' only<br/>no percentage, no highlights (VERIFIED)"]
    M -- "Yes (≥20%)" --> O["Overall AI % displayed<br/>blue sentence highlights"]
    M -- "0%" --> O0["0% displayed (no AI detected)"]
    O --> P{"English && paraphrase<br/>detection licensed?"}
    P -- "Yes" --> Q["AIR-1 on AI-flagged sentences<br/>tags AI-generated + AI-paraphrased"]
    P -- "No" --> R
    Q --> S{"Before 4 Aug 2026 report?"}
    S -- "Legacy report" --> S1["Blue = AI only<br/>Purple = AI + paraphrased"]
    S -- "Current report" --> S2["Single blue highlight<br/>'AI-generated' (unified)"]
    R["Report stored with model version,<br/>language, created_at, limitations"]
    S1 --> R
    S2 --> R
    R --> U["AI report UI + PDF export<br/>independent of Similarity Report"]

    subgraph Legend["Certainty"]
        V["VERIFIED: eligibility, languages, windowing, weighted averaging,<br/>20% cutoff, *% abstention, model names, unified highlight, English-only paraphrase"]
        X["UNKNOWN: model size, weights, training corpora, thresholds,<br/>qualifying-sentence algorithm, paraphrase signature"]
    end

```

## Database ERD (Proposed)

_Proposed schema for our open-source platform (INFERRED, not Turnitin internal)._

Source: `05-database-erd.mmd`

```mermaid
erDiagram
    %% PROPOSED schema for our open-source platform (INFERRED).
    %% Not Turnitin's schema (UNKNOWN). Entities reflect documented TCA concepts.
    INSTITUTION ||--o{ USER : has
    INSTITUTION ||--o{ COURSE : owns
    INSTITUTION ||--o{ API_KEY : issues
    INSTITUTION ||--o{ LTI_REGISTRATION : configures
    INSTITUTION ||--o{ WEBHOOK : registers
    INSTITUTION ||--o{ AUDIT_LOG : records

    USER ||--o{ EULA_ACCEPTANCE : accepts
    USER ||--o{ ENROLLMENT : has
    COURSE ||--o{ ENROLLMENT : includes
    COURSE ||--o{ ASSIGNMENT : contains

    ASSIGNMENT ||--o{ SUBMISSION : receives
    USER ||--o{ SUBMISSION : submits
    SUBMISSION ||--o{ SUBMISSION_VERSION : versions
    SUBMISSION ||--o{ METADATA_EXTRACTION : yields
    SUBMISSION ||--o{ PROCESS_EVENT : captures_optional
    SUBMISSION ||--o{ REPORT : generates
    SUBMISSION ||--o{ AI_REPORT : produces

    REPORT ||--|| REPORT_SCORE : has
    REPORT ||--o{ MATCH : contains
    MATCH }o--|| SOURCE : references
    REPORT ||--o{ REPORT_VIEW : audited_by

    AI_REPORT ||--o{ AI_SENTENCE : scores

    INSTITUTION ||--o{ AUTHORSHIP_REPORT : requests
    AUTHORSHIP_REPORT ||--o{ AUTHORSHIP_FILE : compares
    AUTHORSHIP_REPORT ||--o{ AUTHORSHIP_FLAG : lists
    AUTHORSHIP_FILE }o--|| SUBMISSION : references

    WEBHOOK ||--o{ WEBHOOK_DELIVERY : delivers

    INSTITUTION {
        uuid id PK
        string name
        string plan
        string data_region
        int retention_days
    }
    USER {
        uuid id PK
        uuid institution_id FK
        string external_id
        string email
        string role
        string locale
    }
    COURSE {
        uuid id PK
        uuid institution_id FK
        string name
        string lms_context_id
    }
    ASSIGNMENT {
        uuid id PK
        uuid course_id FK
        string title
        string type
        jsonb settings
        timestamp due_at
    }
    SUBMISSION {
        uuid id PK
        uuid assignment_id FK
        uuid student_id FK
        string title
        string status
        int words_total
        string language
        string sha256
        string text_object_key
        int version
        timestamp deleted_at
    }
    SUBMISSION_VERSION {
        uuid id PK
        uuid submission_id FK
        int version
        string sha256
        int words_total
    }
    METADATA_EXTRACTION {
        uuid submission_id FK
        string author
        string last_modified_by
        string page_size
        string software
        bool hidden_text
        string spelling_variant
        jsonb raw
    }
    PROCESS_EVENT {
        uuid id PK
        uuid submission_id FK
        string kind
        int offset_ms
        jsonb payload
    }
    REPORT {
        uuid id PK
        uuid submission_id FK
        string kind
        string status
        int revision
        jsonb settings
        bool priority
    }
    REPORT_SCORE {
        uuid report_id FK
        decimal overall_pct
        int matched_words
        int total_words
        jsonb groups
        jsonb exclusions
    }
    MATCH {
        uuid id PK
        uuid report_id FK
        int query_start
        int query_end
        int matched_words
        string group_label
        uuid source_id FK
        int source_start
        int source_end
        decimal score
    }
    SOURCE {
        uuid id PK
        string repository
        string external_id
        string url
        string title
        timestamp crawled_at
        string content_hash
        decimal quality_weight
    }
    AI_REPORT {
        uuid id PK
        uuid submission_id FK
        string status
        string language
        string model_version
        decimal overall_pct
        bool abstained
    }
    AI_SENTENCE {
        uuid id PK
        uuid ai_report_id FK
        int sent_index
        int char_start
        int char_end
        decimal score
        bool flagged
    }
    AUTHORSHIP_REPORT {
        uuid id PK
        uuid institution_id FK
        uuid subject_user_id FK
        uuid created_by FK
        decimal prediction_score
        string priority
    }
    AUTHORSHIP_FILE {
        uuid authorship_report_id FK
        uuid submission_id FK
        string role
    }
    AUTHORSHIP_FLAG {
        uuid id PK
        uuid authorship_report_id FK
        string kind
        string severity
        jsonb detail
    }
    WEBHOOK {
        uuid id PK
        uuid institution_id FK
        string url
        string event_types
        bool active
    }
    WEBHOOK_DELIVERY {
        uuid id PK
        uuid webhook_id FK
        string event_type
        string status
        int attempts
    }
    API_KEY {
        uuid id PK
        uuid institution_id FK
        string hashed_key
        string scopes
    }
    LTI_REGISTRATION {
        uuid id PK
        uuid institution_id FK
        string platform
        string client_id
        string deployment_id
    }
    EULA_ACCEPTANCE {
        uuid id PK
        uuid user_id FK
        string version
        string language
        timestamp accepted_at
    }
    ENROLLMENT {
        uuid course_id FK
        uuid user_id FK
        string role
    }
    REPORT_VIEW {
        uuid id PK
        uuid report_id FK
        uuid user_id FK
        string action
        timestamp viewed_at
    }
    AUDIT_LOG {
        uuid id PK
        uuid institution_id FK
        uuid actor_id FK
        string action
        string entity
        uuid entity_id
        timestamp at
    }
    %% Group / GroupContext (VERIFIED TCA entities used for template exclusion & sharing)
    GROUP_ENTITY {
        uuid id PK
        uuid institution_id FK
        string name
        uuid owner_id FK
    }

```

## Roles & Permissions

_Documented roles and access to protected objects._

Source: `06-roles-permissions.mmd`

```mermaid
flowchart TB
    subgraph Institution["Institution tenant (VERIFIED roles, INFERRED RBAC detail)"]
        ADMIN["Administrator<br/>account settings · features · API keys<br/>translated matching · original settings"]
        INV["Investigator (Authorship)<br/>run Authorship Reports · dashboard<br/>up to 100 prior submissions"]
        INST["Instructor<br/>create classes/assignments · repos & exclusions<br/>view all reports · grade · extensions<br/>submit on behalf · resync grades"]
        TA["Teaching Assistant (educator role)<br/>grading & feedback per assignment"]
        STU["Student (Learner)<br/>submit · view own report if enabled<br/>view feedback after release date"]
        API["API client (integration scope)<br/>acts for user_id · role enum<br/>INSTRUCTOR/LEARNER/EDITOR/USER/APPLICANT/ADMIN/UNDEFINED"]
        VIEWER["Viewer permission presets<br/>may_view_submission_full_source<br/>may_view_document_details_panel"]
    end

    subgraph Objects["Protected objects"]
        O1["Own submission"]
        O2["Course submissions"]
        O3["Similarity report"]
        O4["AI writing report"]
        O5["Document details / metadata"]
        O6["Authorship report"]
        O7["Institution settings & API keys"]
        O8["Audit log"]
    end

    STU -->|"read/write"| O1
    STU -->|"read if enabled"| O3
    STU -->|"read if enabled"| O4
    TA -->|"read/grade"| O2
    TA -->|"read"| O3
    INST -->|"read/grade"| O2
    INST -->|"read/filter/export"| O3
    INST -->|"read"| O4
    INST -->|"read if enabled"| O5
    INST -->|"view"| O8
    INV -->|"create/read"| O6
    INV -->|"read"| O5
    ADMIN -->|"manage"| O7
    ADMIN -->|"read"| O8
    API -->|"scoped via viewer_permissions"| O3
    VIEWER -->|"gates"| O3
    VIEWER -->|"gates"| O5

    classDef role fill:#e7f1ff,stroke:#084298,color:#000
    classDef obj fill:#f8f9fa,stroke:#6c757d,color:#000
    class ADMIN,INV,INST,TA,STU,API,VIEWER role
    class O1,O2,O3,O4,O5,O6,O7,O8 obj

```

## API & Integration Architecture

_TCA REST flow, webhooks, LTI 1.3 and proposed open-source endpoints._

Source: `07-api-integration-architecture.mmd`

```mermaid
flowchart LR
    subgraph LMS["LMS / Platform (VERIFIED)"]
        L1["Canvas · Moodle · Blackboard · D2L"]
        L2["Moodle Direct V2 plugin<br/>plagiarism_turnitin plugin"]
        L3["LTI 1.3 Advantage Complete<br/>OIDC launch · Deep Linking 2.0<br/>NRPS roster · AGS grades"]
    end

    subgraph Integrator["Third-party Integrator"]
        I1["Partner system<br/>X-Turnitin-Integration-Name<br/>X-Turnitin-Integration-Version"]
        I2["API key (integration scope)<br/>created in Admin Console"]
        I3["Webhook receiver<br/>verify HMAC signing_secret"]
    end

    subgraph TCA["Turnitin Core API (VERIFIED)"]
        T1["https://{tenantName}.turnitin.com/api/v1"]
        T2["Features · EULA · Submission · Index<br/>Similarity · Webhook · Groups"]
        T3["Rate limiting (HTTP 429)"]
    end

    subgraph Reports["Report delivery (VERIFIED)"]
        CV["Cloud Viewer<br/>viewer-url valid 60 s · session 1 h"]
        PDFR["PDF generation<br/>POST similarity/pdf → poll → GET"]
        WH["Webhooks<br/>SUBMISSION_COMPLETE<br/>SIMILARITY_COMPLETE<br/>SIMILARITY_UPDATED<br/>retry up to 24 h"]
    end

    subgraph Core["Turnitin Backend (INFERRED)"]
        SUB["Submission store + index"]
        SIM["Similarity engine"]
        AI["AI engine (license)"]
    end

    L1 --> L3
    L2 --> T1
    I1 --> T1
    I2 --> I1
    T1 --> T2 --> T3
    T2 --> SUB
    SUB --> SIM
    SUB --> AI
    SIM --> WH --> I3
    T2 --> CV
    T2 --> PDFR

    subgraph OurAlt["Our alternative (INFERRED design)"]
        A1["OpenAPI 3.1 REST v1"]
        A2["HMAC webhooks + event log + replay"]
        A3["LTI 1.3 via ltijs / pylti1p3"]
        A4["Signed single-use viewer JWT"]
        A5["GB: PDF + JSON + CSV bulk export"]
    end
    Integrator -.->|"same documented flow"| A1
    LMS -.->|"LTI 1.3"| A3
    A1 --> A2
    A1 --> A4
    A1 --> A5

```

## Report Generation Workflow

_Sequence of API calls, jobs, viewer sessions, filters and PDF export._

Source: `08-report-generation-workflow.mmd`

```mermaid
sequenceDiagram
    autonumber
    actor U as Student / Instructor / Integrator
    participant API as API / UI
    participant SUB as Submission Service
    participant Q as Job Queue
    participant SIM as Similarity Worker
    participant AI as AI Worker
    participant DB as PostgreSQL + Object Store
    participant V as Cloud Viewer
    participant WH as Webhook Dispatcher

    U->>API: Create submission (metadata, EULA)
    API->>SUB: POST /submissions
    SUB->>DB: store submission record (PENDING)
    API-->>U: submission id

    U->>API: Upload file
    API->>SUB: upload
    SUB->>DB: store original (SHA-256)
    SUB->>Q: enqueue extract
    Q->>SUB: extract text + metadata + word count
    SUB->>DB: status COMPLETE, store extracted text
    SUB->>WH: SUBMISSION_COMPLETE
    WH-->>U: webhook (or integrator polls)

    U->>API: PUT /submissions/{id}/similarity<br/>{search_repositories, exclusions, priority}
    API->>SUB: request report
    SUB->>Q: enqueue similarity job (priority lane optional)
    Q->>SIM: fingerprint + retrieve + align
    SIM->>DB: matches, sources, score, groups
    SIM->>WH: SIMILARITY_COMPLETE
    WH-->>U: webhook

    opt AI report licensed and eligible
        SUB->>Q: enqueue AI job
        Q->>AI: windows → scores → threshold
        AI->>DB: AI report (overall %, sentence flags, model version)
        AI->>WH: AI report ready (UI indicator)
    end

    U->>API: POST /submissions/{id}/viewer-url
    API->>V: signed URL (valid 60 s)
    V-->>U: viewer session (1 h timeout)
    U->>V: review highlights, source cards, filters
    V->>DB: save filter state → new report revision (recompute %)

    U->>API: POST /submissions/{id}/similarity/pdf
    API->>Q: enqueue PDF render
    Q->>DB: PDF stored
    API-->>U: pdf_id → GET download

    Note over U,V: UI: Download PDF from Share menu<br/>snapshot of visible layers + source list page
    Note over V,DB: Filter change → SIMILARITY_UPDATED<br/>non-destructive recompute from stored matches

```

## End-to-End Data Flow

_Corpus ingestion plus submission data flow through analysis to delivery and governance._

Source: `09-end-to-end-data-flow.mmd`

```mermaid
flowchart TB
    subgraph Sources["External content sources"]
        WEB["Web pages<br/>current + archived<br/>crawler · 176 languages claimed"]
        PUB["Publications<br/>journals · Crossref · repositories"]
        STU["Student papers<br/>global repository + institution private"]
    end

    subgraph Ingest["Ingestion"]
        NORM["normalise · language ID · dedupe<br/>boilerplate removal"]
        FP0["fingerprint corpus docs"]
        IDX0["corpus index + LSH"]
    end

    subgraph Submit["Submission data flow"]
        UP["Original file<br/>(object store, immutable)"]
        TXT["Extracted text + structure map<br/>(object store)"]
        META["Document metadata<br/>(PostgreSQL)"]
        WORDS["Word count + language"]
        FPD["Submission fingerprint"]
    end

    subgraph Analysis["Analysis"]
        SM["Similarity: candidates → matches →<br/>rank → exclude → group → score"]
        AIM["AI detection: language → windows →<br/>scores → threshold → abstain/flag"]
        AUM["Authorship: metadata flags +<br/>cross-submission comparison"]
    end

    subgraph Output["Reports & delivery"]
        REP["Similarity report revision<br/>(matches, sources, score, filters)"]
        AIR["AI writing report<br/>(overall %, sentence flags, model)"]
        AUR["Authorship report"]
        VIEW["Viewer (HTML) · PDF · JSON/CSV"]
        WH2["Webhooks + LTI gradebook"]
        AUD["Audit log: views, exports, decisions"]
    end

    subgraph Governance["Governance (INFERRED design)"]
        CONSENT["Institution consent + student opt-in/out<br/>'do not store' setting"]
        RET["Retention & residency<br/>per-tenant KMS, deletion tombstones"]
        MODELG["Model registry + versioning<br/>calibration + bias reports"]
    end

    WEB & PUB & STU --> NORM --> FP0 --> IDX0
    CONSENT -.-> STU

    UP --> TXT --> WORDS --> FPD
    TXT --> SM
    FPD --> SM
    IDX0 --> SM
    UP --> META --> AUM
    TXT --> AIM
    AIM --> MODELG
    STU -.-> AUM

    SM --> REP --> VIEW
    AIM --> AIR --> VIEW
    AUM --> AUR --> VIEW
    REP --> WH2
    AIR --> AUD
    VIEW --> AUD
    RET -.-> UP
    RET -.-> TXT
    RET -.-> REP
    RET -.-> AIR

    classDef v fill:#d4edda,stroke:#155724,color:#000
    classDef i fill:#fff3cd,stroke:#856404,color:#000
    class WEB,PUB,STU,UP,TXT,REP,AIR,AUR,VIEW,WH2,CONSENT,SM,AIM,AUM v
    class NORM,FP0,IDX0,WORDS,FPD,META,RET,MODELG,AUD i

```

## Phase 2 Proposed Architecture

_Recommended modular monolith, workers, stores for our alternative._

Source: `10-phase2-proposed-architecture.mmd`

```mermaid
flowchart TB
    subgraph Clients2["Clients"]
        WEBAPP["Instructor / Student Web App<br/>React or Vue SPA"]
        LTI["LMS via LTI 1.3<br/>Deep Linking · NRPS · AGS"]
        APIC["API clients (OpenAPI 3.1)"]
        ADDIN["Draft add-in (later)"]
    end

    subgraph Edge2["Edge"]
        GW2["API Gateway<br/>TLS · rate limit · authn (OIDC/SSO)<br/>API keys · tenant resolution"]
    end

    subgraph App["Application services (modular monolith first)"]
        IAM["Identity · RBAC · tenancy · EULA"]
        ASG2["Assignments · courses · settings · repositories"]
        SUB2["Submissions · upload · versions · status"]
        RPT2["Reports · viewer.json · filters · export"]
        AI2["AI report service · model registry · abstention"]
        AUTH2["Authorship · metadata · rule flags"]
        ADM2["Admin · API keys · webhooks · audit log"]
        LTI2["LTI 1.3 adapter"]
    end

    subgraph Workers2["Workers (idempotent jobs)"]
        EX2["Extract · metadata"]
        FP2["Fingerprint · index"]
        SIM2["Similarity · align · rank"]
        AIW["AI inference (GPU)"]
        PDF2["PDF render (headless Chromium)"]
        CORP["Corpus connectors + crawl"]
    end

    subgraph Stores2["Stores"]
        PG2["PostgreSQL<br/>system of record"]
        OBJ["S3-compatible object storage<br/>originals · text · structure · PDFs"]
        OS2["OpenSearch / ClickHouse<br/>fingerprint postings + metadata"]
        LSH2["LSH bands (Redis PG / dedicated)"]
        REDIS["Redis<br/>cache · queues · locks"]
        MLF["Model artefacts<br/>hashed, versioned"]
    end

    subgraph Ops["Operations & compliance"]
        OBS["Metrics · logs · traces"]
        AUD2["Append-only audit log"]
        SEC["Secrets manager · KMS per tenant"]
        BACK["Backups · DR · retention jobs"]
    end

    WEBAPP --> GW2
    LTI --> LTI2 --> GW2
    APIC --> GW2
    ADDIN --> GW2
    GW2 --> IAM & ASG2 & SUB2 & RPT2 & AI2 & AUTH2 & ADM2
    SUB2 --> OBJ & PG2 & REDIS
    SUB2 --> Workers2
    EX2 --> OBJ & PG2
    FP2 --> OS2 & LSH2 & OBJ
    SIM2 --> OS2 & LSH2 & PG2
    AIW --> MLF & PG2
    PDF2 --> OBJ
    CORP --> OBJ & OS2 & LSH2
    RPT2 --> OBJ & PG2
    ASG2 --> PG2
    IAM --> PG2
    ADM2 --> PG2
    AI2 --> MLF
    AUTH2 --> PG2
    REDIS --> Workers2
    App --> OBS & AUD2 & SEC & BACK

    classDef phase1 fill:#d4edda,stroke:#155724,color:#000
    classDef phase2 fill:#fff3cd,stroke:#856404,color:#000
    class WEBAPP,LTI,APIC,GW2,IAM,ASG2,SUB2,RPT2,ADM2,LTI2,EX2,FP2,SIM2,PDF2,PG2,OBJ,OS2,REDIS,OBS,AUD2,SEC,BACK phase1
    class ADDIN,AI2,AUTH2,AIW,CORP,LSH2,MLF phase2

```

