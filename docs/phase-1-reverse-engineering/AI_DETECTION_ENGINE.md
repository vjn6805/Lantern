# AI Detection Engine — Research

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> Diagram: `diagrams/04-ai-detection-pipeline.mmd`.

## 1. What Turnitin says it does (VERIFIED from official whitepaper and guides)

### Models and timeline
| Model | Launch | Role |
|-------|--------|------|
| AIW-1 | April 2023 | First AI writing detector; mostly detects GPT-3.5 style |
| AIW-2 | December 2023 | Updated transformer classifier; trained with AI + AI-paraphrased text; improves detection of GPT-4, Llama-2, Gemini Pro |
| AIR-1 | July 2024 | AI-rewriting detection: tags sentences as AI-paraphrased/bypassed (English only) |
| Non-English AIW detectors | 2023–2026 | Same transformer approach with language-specific tokenizer/splitter/training data |
| Unified report | 4 Aug 2026 | AI-paraphrased category merged into a single blue "AI-generated" highlight |

Sources: G38 (whitepaper, Aug 2024), G31, G34, G35, G42, G43.

### Document scoring (VERIFIED description, G38, G39, G40)
1. Qualifying text = prose sentences in a long-form writing format. Non-qualifying: title pages, references, short fragments (details from G30).
2. Extract sentences; build overlapping segment windows of roughly a few hundred words (about 5–10 sentences) with a stride of one sentence.
3. A transformer classifier gives each window a single score between 0 and 1 (0 = unlikely AI, 1 = strongly plausible AI).
4. Sentence score = weighted average of the window scores in which that sentence appears.
5. A sentence is predicted "AI-generated" when its score exceeds a predetermined sentence-level threshold (chosen to maximise sentence recall while minimising sentence FPR). The threshold value is not published (UNKNOWN).
6. Document is labelled "AI-generated" when **more than 20%** of sentence-level scores exceed the threshold.
7. AIR-1 runs only on sentences AIW-2 marked as AI-generated, and only for documents with ≥20% predicted AI text. AIR-1 has no document-level aggregation.

### Product presentation (VERIFIED, G30–G33, G36, G37, G43)
- Indicator: blue with overall %; `*%` for 1–19% (no percentage, no highlights); gray when not processed.
- Overall percentage = share of qualifying text detected as likely AI.
- Submission breakdown bar is interactive; selecting a highlight jumps to the text/page.
- Since 4 Aug 2026: single blue highlight covers "AI-generated" and "AI-generated + paraphrased/bypassed"; earlier purple highlights were removed.
- AI highlights are independent of and not visible in the Similarity Report.

### Eligibility (VERIFIED, G32, G37)
- File size < 100 MB.
- **300 to 30,000 words** of prose.
- Formats: `.docx`, `.pdf`, `.txt`, `.rtf`.
- Supported languages as of Dec 2026: English, Spanish, Japanese, Arabic, German, Dutch, Turkish, French, Greek.
- AI paraphrase/bypasser detection: **English only** (Spanish and Japanese models do not include it, G30).
- Document language is chosen by the language with the largest share of text; unsupported languages are not processed.
- Best practice: same file format for all students.

### Vendor-reported metrics (VERIFIED as vendor claims; not independently replicated)
Stress test on 719,877 pre-2019 human student papers:
- AIW-2 document-level FPR **0.51%** (AIW-1 0.70%); sentence-level FPR **0.33%** (AIW-1 0.42%).
- L2 English FPR 0.86%, L1 0.87% on ~9,000 human documents (ASAP, ICNALE, PELIC); no statistically significant difference.

Recall on held-out sets:
| Dataset | AIW-1 | AIW-2 |
|---------|-------|-------|
| Standard mixed (2,970 docs), document recall | 89.83% | **91.18%** |
| Standard mixed, sentence recall | 91.22% | 95.06% |
| AI-generated + AI-paraphrased (1,768 docs), doc recall | 51.7% | **78.34%** |
| AI-generated + AI-paraphrased, sentence recall | 45.56% | 85.22% |
| GPT-4 (7,610 docs) doc recall | 39.7% | 76.8% |
| Llama-2 (6,649) | 99.4% | 99.2% |
| Gemini Pro 1.0 (3,550) | N/A | 87.25% |

AIR-1 sentence-level table (Llama-2 generated): AI-generated-not-paraphrased correct 86.25%, mislabelled as paraphrased 2.91%; AI-generated-and-paraphrased correct 81.68%, labelled AI-only 9.01%, labelled human 9.31%.

**Caution:** these numbers come from evaluation sets built by Turnitin; generalisation to real-world, new LLMs, paraphrased, edited, or adversarial text is not guaranteed.

## 2. Independent evidence on AI-detector limits (VERIFIED literature)

- **Weber-Wulff et al. 2023** (R07): tested 14 detectors on human-written, machine-generated, paraphrased and translated text. Detection performance fell sharply when text was deliberately paraphrased/rewritten (≈50% of AI texts could evade). Six of 14 tools produced false positives on human texts; Turnitin had 0% false positives in that specific sample. Some tools changed verdicts when the same text was submitted later. Only English was tested.
- **PARAPHRASUS 2025** (R12): paraphrase detection is hard; trained models are over-confident and assign "paraphrase" to semantically different pairs; LLMs still make errors.
- **False positives harm** (R13): AI detectors are reported to accuse scholars, disproportionately affecting non-native English writers and distinctive styles.
- Turnitin itself says the AI report "may not always be accurate", should not be the sole basis for adverse action, and is meant to start a conversation (G30, blog).
- Vendor claim (2026 blog): docs with >20% likely AI content have <1% false-positive risk; below 20% the report shows `*%` (no highlights) to reduce misinterpretation. This matches the whitepaper's 20% cutoff rationale.

**Bottom line for our product:** an AI-writing score estimates statistical regularities in text style. It does not establish who wrote a text. Outputs must be probabilistic, thresholded, explained, and always paired with human judgement and due process.

## 3. How detection methods work in general (INFERRED / public research)

| Family | Idea | Examples / research | Strength / weakness |
|--------|------|---------------------|---------------------|
| **Statistical / likelihood** | Machine text has lower perplexity, more predictable token choices ("burstiness" lower) | GLTR (Gehrmann 2019), perplexity scoring | Simple, model-dependent, fails on new models, short texts |
| **Perturbation-based** | Machine text is more brittle under small perturbations | DetectGPT, Fast-DetectGPT | Costly, good on some open models |
| **Classifier** | Fine-tuned transformer (RoBERTa/DeBERTa) or watermark | Turnitin AIW family (VERIFIED transformer), open RoBERTa detectors | High in-domain accuracy; degrades out of domain and on paraphrase; bias risk |
| **Zero-shot LLM judge / cross-perplexity** | Compare likelihood under two models | Binoculars (zero-shot) | Model-agnostic signal, expensive |
| **Watermarking** | Embed statistical signals at generation time | Academic proposals | Only works with cooperating generators; not available in practice |
| **Paraphrase detector** | Detect rewriting style / signatures of spinner tools | AIR-1 (VERIFIED existence); academic paraphrase models (R12) | Hard; heavy degradation with stronger paraphrases |
| **Process / provenance** | Keystroke telemetry, revision history, paste events | Turnitin Clarity "Writing Report", Draft Coach (VERIFIED) | Complementary, not text-based; privacy-sensitive; only for in-platform writing |

## 4. Turnitin's pipeline vs. an open-source alternative (INFERRED design)

```
document text
  → extract qualifying prose sentences (skip references/title/short lines)
  → language detection → route to language model (skip if unsupported)
  → tokenise with model tokenizer
  → windows: W words / stride 1 sentence (overlap)
  → for each window: model score p(AI) ∈ [0,1]
  → sentence score = Σ w_i p_i / Σ w_i  (weighted average)
  → threshold sentence score (calibrated, per model & language)
  → document share = fraction of qualifying sentences above threshold
  → if share < 20%: report "insufficient evidence" (*%) — no highlights
  → else: overall % and sentence highlights (single colour)
  → optional paraphrase classifier on AI sentences (English only)
  → attach confidence, model version, language, and limitation notice
```

Open building blocks (evaluate, don't copy blindly):
- **GLTR-style** token-probability features (public research; requires a reference LM).
- **Binoculars / DetectGPT** (zero-shot detectors; verify licence and hardware cost).
- **Open classifier checkpoints** (e.g., RoBERTa/DeBERTa trained on generated-vs-human corpora); must be retrained/evaluated on modern models.
- **Calibration data**: 10k+ pre-2022 human essays across subjects and learner levels; generated corpora from several LLM families; paraphrased corpora (DIPTER, PARAPHRASUS); translated corpora.
- **Report UI**: sentence highlights, share %, abstention band, model version, "not evidence of authorship" notice.

## 5. False positives and false negatives (VERIFIED + INFERRED)

| Risk | Why | Mitigation |
|------|-----|------------|
| Non-native English writers flagged | Formulaic, textbook-like grammar can match AI patterns; independent papers document bias/harm (R13); Turnitin claims L1/L2 parity on their test (G38) | Dedicated L2 evaluation; per-user history context; conservative thresholds; appeal path |
| Edited AI text / paraphrase | Whitepaper itself shows recall drops to 78% on paraphrased docs and 76.8% on GPT-4 | Treat as uncertain; never claim absence means human |
| Humanized / adversarial text | Prompted "humanising" and word spinners evade detectors | Do not market certainty; combine process evidence where available |
| Mixed human/AI text | Boundaries within documents are hard | Highlight at sentence level with uncertainty; allow student explanation |
| Short documents | Model stability limited; hence 300-word minimum (G38) | Enforce minimum; abstain on short texts |
| Non-English | Only 9 languages; paraphrase detection English-only | Restrict language coverage; abstain otherwise |
| Model drift | New LLMs after training; Turnitin itself updates models (Oct 2026) | Version models; record model version per report; re-evaluate periodically |
| Reference/template text | Non-qualifying content is excluded by design | Document qualifier rules; keep transparent |

## 6. Presentation requirements we should adopt (INFERRED, guided by Turnitin + literature)

1. Show the score as an estimate of "share of qualifying text with AI-like statistical signals", not "AI usage".
2. Include the abstention band (`*%`-like) below the calibrated threshold.
3. Show model version and language; do not show a score for unsupported languages.
4. Always display a limitation notice and require human review before any action.
5. Provide explanation per sentence (window scores, model confidence band) and an appeal/challenge workflow.
6. Log who viewed the report and what decision they made (audit).
7. Never feed the AI score into automatic sanctions.

## 7. What remains UNKNOWN

- AIW-2/AIR-1 model size, architecture details, tokenizer, training corpora, thresholds.
- Exact "qualifying text" algorithm.
- How Clarity writing-process data interacts with AI detection (privacy policy mentions Writing Process Data; details UNKNOWN).
- How the October 2026 / May 2026 improvements were implemented.
- Exact handling of mixed-language documents inside the detector (language chosen by largest share — VERIFIED).
- Whether any watermark or model-fingerprint method is used (no public evidence).
