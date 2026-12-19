# Security, Permissions & Privacy

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).

## 1. Verified security and compliance statements (from the Turnitin Services Privacy Policy, last updated 4 Feb 2026, S01)

| Area | Turnitin statement | Tag |
|------|--------------------|-----|
| Certifications | Annual **SOC 2 Type II** audit by an independent AICPA auditor | VERIFIED |
| Hosting | Customer/User data hosted in third-party data centres with firewalls, encryption of Personal Information and industry-standard technologies | VERIFIED |
| Regions | Processing in US; support staff in UK, EU (NL, DE, PL, SE), Ukraine, Philippines, Australia, India; EU option to store submissions exclusively in Germany | VERIFIED |
| Transfers | Standard Contractual Clauses; **EU-US Data Privacy Framework**, UK Extension, Swiss-US DPF certified | VERIFIED |
| GDPR role | Turnitin acts as **data processor** for EU/UK GDPR; institution is controller | VERIFIED |
| FERPA | Turnitin acts as a "school official" with legitimate educational interest; under direct control of the institution | VERIFIED |
| Children | Institution obtains parental consent for under-13 / under-age-of-consent users | VERIFIED |
| Authentication | Account identifier and password required on each sign-in; users must notify `informationsecurity@turnitin.com` of credential loss/breach | VERIFIED |
| Data collected | Names, email, account names, passwords, user IDs, institution, grade/year, submissions, **Writing Process Data** (keystrokes, deletions, interactions with writing interface), usage logs, device ID, IP, browser/OS/language, location country, support communications, rubrics/grades/comments when entered by educators | VERIFIED |
| Sales | "We do not sell or rent your Personal Information"; no selling/sharing under California law | VERIFIED |
| ML use | May use anonymised, aggregated or de-identified student data to develop/improve ML and AI models where permitted by law and customer agreements | VERIFIED |
| Student rights | Students contact their institution for access/correction/deletion; Turnitin works with the institution | VERIFIED |
| Retention | "For the period necessary to enable continued use… as otherwise required by law"; how long varies by type | VERIFIED (not quantified) |
| Cookies | Consent via OneTrust on public site (observed by REA, E01) | VERIFIED observation |

### What is NOT publicly stated (UNKNOWN)
- Encryption algorithms/key management details, penetration-test reports, subprocessor list contents, incident response times, exact retention periods per data type, bug-bounty details, SSO/MFA policy specifics, data-deletion SLA.

## 2. Observed public-site security posture (REA E01 — VERIFIED observation, marketing site only)

- reCAPTCHA loaded from `google.com` on public forms.
- OneTrust consent SDK from `cdn.cookielaw.org` plus `geolocation.onetrust.com`.
- Google Tag Manager, 6sense analytics (`j.6sc.co`), Brightcove player.
- Scripts served from `www.turnitin.com/system/js/...` (jQuery, Bootstrap, Popper).
- Limitation: network body capture and header values were disabled by scenario design; no authenticated pages were visited.

## 3. Role & permission model (synthesis)

### 3.1 Verified from product docs (see PRODUCT_ANALYSIS.md §5)
- Student: own submissions/report visibility (instructor-controlled), feedback after release date.
- Instructor: class/assignment management, all reports in their classes, grading, extensions, submit-on-behalf.
- Administrator: institution account settings, integration scopes/API keys, feature switches, Originality settings.
- Investigator (Authorship): cross-submission investigation reports (up to 100 recent submissions per student), dashboard.
- API viewer roles: permission presets + granular overrides (`may_view_submission_full_source`, `may_view_document_details_panel`).

### 3.2 Recommended RBAC for our platform (INFERRED)
```
Roles: platform_admin, institution_admin, investigator, instructor,
       teaching_assistant, student, api_client, support_readonly

Permissions (examples):
  submission:create, submission:read:self, submission:read:course,
  submission:delete, submission:submit_on_behalf,
  report:view:similarity, report:view:ai, report:view:metadata,
  report:view:full_source_text, report:filter, report:export_pdf,
  assignment:configure, rubric:manage, grade:write, grade:read,
  authorship:run, authorship:view,
  institution:settings, api_key:manage, audit:read,
  corpus:opt_in_student, corpus:opt_out_student
```
Rules:
- Row-level tenancy: every query filtered by `institution_id`; private repositories partitioned per tenant.
- Students can see only their own reports when instructor enables it; default deny.
- Source full-text visibility is a separate permission from match visibility (matches documented TCA behaviour).
- Authorship reports restricted to investigator/admin; every run logged.
- Admin actions and report views/exports written to an append-only audit log.

## 4. Privacy-by-design requirements for our platform (INFERRED, derived from policy + law)

1. **Institutional consent**: institution is controller; DPA in place; student notice and opt-out from the global repository.
2. **Repository opt-out**: per-institution and per-student setting; "do not add to repository" must exclude from global index while still computing the report.
3. **Data minimisation**: do not store drafting telemetry unless Clarity-like feature is enabled; document exactly what is captured.
4. **Retention schedule**: define per class (originals 1–3 years or institution policy; reports same; audit logs 1–7 years; deleted from backups within N days). Support hard delete with index tombstones.
5. **Data residency**: region-pinned object storage and DB (e.g., EU tenant in EU region).
6. **Encryption**: TLS 1.2+ everywhere; AES-256 at rest; per-tenant KMS keys; separate key for telemetry.
7. **Access control**: SSO (OIDC/SAML) + MFA for staff; least privilege; break-glass admin with audit.
8. **Student transparency**: show what data was collected, what the AI score means, how to appeal and request correction.
9. **Model governance**: version every model; record which model produced a report; publish evaluation metrics and limitations; do not train on student text without consent.
10. **DPIA / AI Act**: run a data protection impact assessment; classify AI features by risk (e.g., education high-risk considerations); human oversight mandatory.
11. **Abuse & integrity**: rate limits, resubmission cooldown (24 h documented), repository poisoning protections, duplicate account detection (institution-level).
12. **Incident response**: logging, alerting, breach notification process, contact channel.

## 5. Threat model highlights (INFERRED)

| Threat | Example | Mitigation |
|--------|---------|------------|
| Student evades similarity | paraphrase, translator, word spinner, hidden text, image text | multiple detectors (semantic similarity, metadata flags), report limitations honestly |
| Student hides text/formatting | white text, tiny fonts, hidden DOCX runs | parse and flag as document anomalies (Turnitin flags exist) |
| Student attacks repository | submitting others' papers to poison index, resubmission probing | 24 h cooldown, institution-controlled repository, re-check policies |
| Tenant data leak | cross-institution match visible | repository partitioning, row-level security, tests for cross-tenant isolation |
| Viewer URL sharing | leaking a report via URL | short-lived signed URL (60 s), session timeout (1 h analogue), optional viewer auth |
| API key leak | integration key exposed | scoped keys, rotation, hashing at rest, audit logs, rate limits |
| Webhook spoofing | forged report-complete callback | HMAC signed secrets, timestamp + replay window, TLS, verify source |
| Prompt injection / model abuse | malicious content in AI assistant | sandbox prompts, output limits, no tool execution, content safety filters |
| Denial of service | huge uploads / many reports | size limits, quotas, queue priority, cost controls |
| Supply-chain | compromised dependencies | lockfiles, SBOM, pinned models with hashes, signed containers |

## 6. Key legal and policy issues (INFERRED)

- **Student papers as personal data**: submissions contain PII and educational records (FERPA in US, GDPR in EU/UK, India DPDP Act 2023 if deployed in India). Consent, purpose limitation, and student rights must be handled with the institution.
- **Copyright**: web-crawled content is stored for comparison; respect robots.txt, terms of use, and offer takedown/removal process for source owners (Turnitin has "request removal of a source" process for institutions; design an equivalent).
- **AI detection evidence**: do not use as sole basis for sanctions; document limitations; provide appeal; consider bias testing and disclosure obligations under the EU AI Act.
- **Biometric/telemetry**: keystroke dynamics may be treated as sensitive; minimise and disclose.
- **Cross-border transfer**: data residency choices and standard contractual clauses.

## 7. UNKNOWN security details

- Turnitin's key management, encryption specifics, subprocessor list, IDS/SIEM, vulnerability disclosure policy, retention periods, deletion SLAs, SSO methods, MFA enforcement, and audit-log retention. Not invented.
