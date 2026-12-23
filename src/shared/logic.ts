import { normalize } from "../content/engine/text";

/**
 * When a saved answer applies: every "must include" group has a word in the
 * question (comma = AND, "or" = OR), and no "must not include" word (NOT) is there.
 * Only for saved answers; the built-in rules have their own patterns (rules.ts).
 */
export interface Logic {
  /** [["serve", "service"], ["military"]] = (serve OR service) AND military */
  include: string[][];
  exclude: string[];
}

const unique = <T>(list: T[]) => [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];

/** "serve or service, military" -> [["serve", "service"], ["military"]]. "and" works like a comma. */
export function parseInclude(text: string): string[][] {
  const groups = text.split(/[,;\n]|\s+and\s+/i).map((g) => unique(g.split(/(?:^|\s+)or(?=\s|$)/i).map(normalize).filter(Boolean)));
  return unique(groups.filter((g) => g.length));
}

/** "family, spouse" or "family or spouse" -> ["family", "spouse"]: any of them rules the answer out. */
export function parseExclude(text: string): string[] {
  return unique(text.split(/[,;\n]|(?:^|\s+)(?:or|and)(?=\s|$)/i).map(normalize).filter(Boolean));
}

export const includeText = (include: string[][]) => include.map((g) => g.join(" or ")).join(", ");
export const excludeText = (exclude: string[]) => exclude.join(", ");

/** "(serve OR service) AND military, NOT family, NOT spouse" */
export function describeLogic({ include, exclude }: Logic): string {
  const groups = include.map((g) => (g.length > 1 && include.length > 1 ? `(${g.join(" OR ")})` : g.join(" OR ")));
  return [groups.join(" AND "), ...exclude.map((w) => `NOT ${w}`)].join(", ");
}

/** A word without its ending: serve, serves, served and serving all give "serv". */
export function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word) || word === "willing") return word; // "willing" isn't "will"
  let w = word.replace(/(ies|ied)$/, "y").replace(/([^s])sses$/, "$1ss");
  if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  const base = /^(.*[aeiouy].*)(ed|ing)$/.exec(w)?.[1];
  if (base && base.length >= 3) w = base.replace(/([^aeiouylsz])\1$/, "$1"); // planned -> plan
  return w.length > 3 ? w.replace(/e$/, "") : w;
}

const stems = (text: string) => ` ${normalize(text).split(" ").map(stem).join(" ")} `;
const has = (question: string, phrase: string) => question.includes(stems(phrase));

/**
 * How closely a question fits, or 0 when the answer doesn't apply. Counts only the
 * words that were found, so listing more alternatives doesn't make a rule win.
 */
export function matchScore({ include, exclude }: Logic, question: string): number {
  const q = stems(question);
  if (!include.length || exclude.some((w) => has(q, w))) return 0;
  let score = include.length - 1;
  for (const group of include) {
    const found = group.filter((w) => has(q, w)).map((w) => w.length);
    if (!found.length) return 0;
    score += Math.max(...found);
  }
  return score;
}
