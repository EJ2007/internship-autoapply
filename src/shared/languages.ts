import type { Json, JsonObject, Profile } from "./types";

/**
 * Spoken (human) languages, stored under profile.spokenLanguages as
 *   { language, fluent, overall, speaking, reading, writing }
 * Each level is one of LANGUAGE_LEVELS. "fluent" answers "Are you fluent in this
 * language?" on its own, so it can be yes while the levels say Advanced. Programming languages are a
 * separate thing and live under skills.programmingLanguages.
 */
export const LANGUAGE_LEVELS = ["beginner", "intermediate", "advanced", "native"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export const LANGUAGE_LEVEL_LABELS: Record<LanguageLevel, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  native: "Native / Bilingual / Fluent",
};

export const LANGUAGE_SKILLS = ["overall", "speaking", "reading", "writing"] as const;
export type LanguageSkill = (typeof LANGUAGE_SKILLS)[number];

const isObject = (v: Json | undefined): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads a level written any common way ("Native", "Professional working", "B2"...) as one of the four. */
export function toLanguageLevel(v: Json | undefined): LanguageLevel | null {
  if (typeof v !== "string") return null;
  const t = v.toLowerCase().trim();
  if (!t) return null;
  if ((LANGUAGE_LEVELS as readonly string[]).includes(t)) return t as LanguageLevel;
  if (/native|bilingual|fluent|mother tongue|first language|\bc2\b/.test(t)) return "native";
  if (/advanced|proficient|professional|\bc1\b|\bb2\b/.test(t)) return "advanced";
  if (/intermediate|conversational|limited working|\bb1\b/.test(t)) return "intermediate";
  if (/beginner|basic|elementary|novice|\ba[12]\b/.test(t)) return "beginner";
  return null;
}

/** The level for one skill; a blank skill falls back to the overall level (or an older single "level"). */
export function languageLevel(entry: Json | undefined, skill: LanguageSkill): LanguageLevel | null {
  if (!isObject(entry)) return null;
  return toLanguageLevel(entry[skill]) ?? toLanguageLevel(entry.overall) ?? toLanguageLevel(entry.level);
}

/** "Are you fluent in this language?": the fluent setting, or else whether the overall level is native. */
export function isFluent(entry: Json | undefined): boolean | null {
  if (!isObject(entry)) return null;
  const f = entry.fluent;
  if (typeof f === "boolean") return f;
  if (typeof f === "string" && /^(yes|no|true|false)$/i.test(f.trim())) return /^(yes|true)$/i.test(f.trim());
  const overall = languageLevel(entry, "overall");
  return overall ? overall === "native" : null;
}

/**
 * Brings an older saved profile up to the current shape, without losing anything:
 *  - spokenLanguages entries with a single "level" get overall/speaking/reading/writing
 *  - entries without "fluent" get it from their overall level
 *  - skills.languages (programming languages) becomes skills.programmingLanguages
 */
export function migrateProfile(profile: Profile): Profile {
  const p: Profile = structuredClone(profile);

  const langs = p.spokenLanguages;
  if (Array.isArray(langs)) {
    p.spokenLanguages = langs.map((entry) => {
      const e: JsonObject = isObject(entry) ? entry : { language: String(entry ?? "") };
      // Older profiles had one "level" for everything: it fills any skill left blank.
      const old = toLanguageLevel(e.level) ?? "";
      const out: JsonObject = { language: String(e.language ?? "") };
      for (const skill of LANGUAGE_SKILLS) out[skill] = toLanguageLevel(e[skill]) ?? old;
      // A checkbox in settings; profiles from before it get it from the overall level.
      out.fluent = isFluent({ ...e, ...out }) ?? false;
      for (const [k, v] of Object.entries(e)) if (!(k in out) && k !== "level") out[k] = v;
      return out;
    });
  }

  const skills = p.skills;
  if (isObject(skills) && "languages" in skills && !("programmingLanguages" in skills)) {
    p.skills = Object.fromEntries(
      Object.entries(skills).map(([k, v]) => [k === "languages" ? "programmingLanguages" : k, v]),
    );
  }
  return p;
}
