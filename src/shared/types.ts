export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/**
 * The user's profile. Kept as free-form JSON for now so the schema can evolve
 * (see examples/sample-profile.json); the rules read paths
 * out of it, e.g. "personal.firstName" or "education.0.program".
 */
export type Profile = JsonObject;

/**
 * An answer the user chose to save (optional "saved answers" feature).
 * It's reused for any later question containing all of its keywords.
 */
export interface LearnedAnswer {
  /** Normalized question text where it was saved. */
  question: string;
  /** Normalized words or phrases; a question must contain every one. Older entries may lack them. */
  keywords?: string[];
  /** Question text exactly as it appeared on the first site. */
  originalQuestion: string;
  answer: string;
  /** Hostname where it was learned. */
  source: string;
  updatedAt: number;
}

export const FOUND_VIA_OPTIONS = ["LinkedIn", "Indeed", "Jobright", "Other"] as const;
export type FoundVia = (typeof FOUND_VIA_OPTIONS)[number];

export interface Settings {
  foundVia: FoundVia;
  /** Extra feature: offer to save answers the user gives, and reuse saved ones. */
  savedAnswers: boolean;
}

export const DEFAULT_SETTINGS: Settings = { foundVia: "LinkedIn", savedAnswers: true };

/** Messages exchanged between content script, background and options page. */
export type Message = { type: "toggle-panel" } | { type: "open-options" } | { type: "fill" };
