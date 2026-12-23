import type { Json, JsonObject, Profile } from "../../shared/types";

/** Special profile values. */
export const ASK_PER_APPLICATION = "ASK_PER_APPLICATION";
export const USE_JOB_LOCATION = "USE_JOB_LOCATION";

const isObject = (v: Json | undefined): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** Read a dotted path: get(p, "education.0.school"). */
export function get(profile: Profile, path: string): Json | undefined {
  let cur: Json | undefined = profile;
  for (const part of path.split(".")) {
    if (Array.isArray(cur)) cur = cur[Number(part)];
    else if (isObject(cur)) cur = cur[part];
    else return undefined;
  }
  return cur;
}

/**
 * The display value at a path, unwrapping {value, search, aliases} objects.
 * Returns undefined when the profile doesn't have it (null / missing),
 * "" when the user deliberately left it blank.
 */
export function str(profile: Profile, path: string): string | undefined {
  const v = get(profile, path);
  if (v === undefined || v === null) return undefined;
  if (isObject(v)) {
    const inner = v.value;
    return inner === undefined || inner === null ? undefined : String(inner);
  }
  if (Array.isArray(v)) return v.map(String).join(", ");
  return String(v);
}

/** Accepted spellings for a value: [value, ...aliases]. Used for dropdown matching. */
export function variants(profile: Profile, path: string): string[] {
  const v = get(profile, path);
  if (isObject(v)) {
    const aliases = Array.isArray(v.aliases) ? v.aliases.map(String) : [];
    return [v.value, ...aliases].filter((x) => x !== null && x !== undefined && x !== "").map(String);
  }
  const s = str(profile, path);
  return s ? [s] : [];
}

/** What a list entry can't do without: with none of these it's an unfilled one from the blank profile. */
const ENTRY_NAMES = { education: ["school"], experience: ["title", "company"], spokenLanguages: ["language"] };

/** The profile minus unfilled schools, jobs and languages, so no empty entry is added to a form. */
export function withoutBlankEntries(profile: Profile): Profile {
  const out = { ...profile };
  for (const [section, names] of Object.entries(ENTRY_NAMES)) {
    const list = out[section];
    if (Array.isArray(list)) out[section] = list.filter((_, i) => names.some((n) => str(profile, `${section}.${i}.${n}`)?.trim()));
  }
  return out;
}
