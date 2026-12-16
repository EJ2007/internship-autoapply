export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/**
 * The user's profile. Kept as free-form JSON for now so the schema can evolve
 * (see examples/sample-profile.json); the rules read paths
 * out of it, e.g. "personal.firstName" or "education.0.program".
 */
export type Profile = JsonObject;

/** A question the user answered by hand, remembered for future forms. */
export interface LearnedAnswer {
  /** Normalized question text, used as the lookup key. */
  question: string;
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
}

export const DEFAULT_SETTINGS: Settings = { foundVia: "LinkedIn" };

/** Messages exchanged between content script, background and options page. */
export type Message = { type: "toggle-panel" } | { type: "open-options" } | { type: "fill" };
