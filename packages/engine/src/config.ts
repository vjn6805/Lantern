/**
 * Engine parameters. Every value is documented in docs/phase-2/ARCHITECTURE.md.
 * These are OUR choices (the research phase marked Turnitin's parameters UNKNOWN).
 */
export interface EngineParams {
  engineVersion: string;
  /** k-gram length in tokens. */
  k: number;
  /** Winnowing window size in k-grams. Guarantees detection of common spans >= k + w - 1 tokens. */
  w: number;
  /** Minimum token length of a reported match segment. */
  minMatchTokens: number;
  /** Allowed gap (in tokens) between chained fingerprint hits. */
  gapTolerance: number;
  /** Default small-match threshold in words (aligned with the documented 8-word default). */
  defaultSmallMatchWords: number;
  /** Default minimum total words for a similarity report. */
  minSubmissionWords: number;
}

export const DEFAULT_ENGINE_PARAMS: EngineParams = {
  engineVersion: "lantern-sim-0.1.0",
  k: 5,
  w: 4,
  minMatchTokens: 5,
  gapTolerance: 2,
  defaultSmallMatchWords: 8,
  minSubmissionWords: 20,
};

export type Repository =
  | "INTERNET"
  | "PUBLICATION"
  | "SUBMITTED_WORK"
  | "INSTITUTION"
  | "CROSSREF";

/** Ranking weight per repository. Publications and curated repositories rank above the open web. */
export const REPOSITORY_WEIGHT: Record<string, number> = {
  PUBLICATION: 0.95,
  CROSSREF: 0.95,
  SUBMITTED_WORK: 0.9,
  INSTITUTION: 0.9,
  INTERNET: 0.8,
};

export const ALL_REPOSITORIES: Repository[] = [
  "INTERNET",
  "PUBLICATION",
  "SUBMITTED_WORK",
  "INSTITUTION",
  "CROSSREF",
];
