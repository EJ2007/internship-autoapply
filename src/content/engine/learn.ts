import type { LearnedAnswer } from "../../shared/types";
import { comboValue } from "./combobox";
import { choicesOf, isPlaceholder } from "./choose";
import { shownValue } from "./fill";
import type { Rule } from "./rules";
import type { Field } from "./scan";
import { normalize } from "./text";

/** Several ticked boxes of one "select all that apply" question are saved as one answer. */
export const SEPARATOR = " | ";

/** Answers that change from one application to the next, or that the user asked us to leave. */
export const NOT_LEARNED_RULES = new Set([
  "hearAboutUs", "salary", "preferredLocation", "gpa", "skills",
  // filled per school / per job from the profile
  "school", "degree", "program", "eduStart", "eduEnd", "gradDate",
  "jobTitle", "jobCompany", "jobLocation", "jobStart", "jobEnd", "jobDescription", "jobCurrent",
]);
export const NOT_LEARNED_QUESTIONS =
  /\b(why|describe|tell us|explain|cover letter|signature|sign|signed|initials|today s date|todays date|date of (application|signature)|agree|consent|certify|acknowledge|accept|confirm|attest|declare|terms|privacy|subscribe|newsletter|password)\b/;

/** The rule used for a field answered from a saved answer. */
export const LEARNED_RULE: Rule = { id: "learned", match: /$^/, answer: () => ({ needsUser: true, reason: "" }) };

/** The lookup key for a field: its question text, if it has a clear one. */
export function learnKey(f: Field): string | null {
  const strong = f.texts.find((t) => t.strength === "strong");
  const key = strong ? normalize(strong.text) : "";
  return key.length >= 3 && key.length <= 200 ? key : null;
}

/** Whether what the user puts in this field is worth remembering. */
export function isLearnable(f: Field, ruleId: string | undefined, inJobBlock: boolean): boolean {
  if (f.kind === "textarea" || inJobBlock || (ruleId && NOT_LEARNED_RULES.has(ruleId))) return false;
  const key = learnKey(f);
  return !!key && !NOT_LEARNED_QUESTIONS.test(key);
}

/** The field's current answer, as it would be saved ("" when unanswered). */
export function answerOf(f: Field): string {
  if (f.kind === "checkbox") return f.group?.[0].checked ? "Yes" : "";
  if (f.kind === "radio" || f.kind === "checkboxes") {
    return choicesOf(f).filter((c) => c.selected).map((c) => c.text.trim()).join(SEPARATOR);
  }
  if (f.el instanceof HTMLSelectElement) {
    const o = f.el.selectedOptions[0];
    return !o || isPlaceholder(o.text, o.value) ? "" : o.text.trim();
  }
  if (f.kind === "combobox") return comboValue(f.el);
  const v = shownValue(f.el as HTMLInputElement);
  return v.length <= 150 ? v : ""; // long text is an essay, not a reusable fact
}

export const STOPWORDS = new Set(
  ("a an the and or of to in on at for by with from as is are am be been was were do does did have has had " +
   "you your yours we our us i my me it its this that these those any all please select choose one which what " +
   "how when where who will would can could should may might if not if currently now").split(" "),
);

/** Keywords suggested for a question: its meaningful words. */
export function suggestKeywords(question: string): string[] {
  return [...new Set(normalize(question).split(" ").filter((w) => w.length > 1 && !STOPWORDS.has(w)))];
}

/** "valid passport, travel" -> ["valid passport", "travel"] */
export function parseKeywords(text: string): string[] {
  return [...new Set(text.split(/[,;\n]/).map(normalize).filter(Boolean))];
}

const hasPhrase = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);
const keywordsOf = (a: LearnedAnswer) => (a.keywords?.length ? a.keywords : [a.question]);

/**
 * The saved answer for a question: the entry whose keywords all appear in it.
 * When several fit, the most specific wins; a tie between different answers means none.
 */
export function findSaved(list: LearnedAnswer[], question: string): LearnedAnswer | null {
  const q = normalize(question);
  const fits = list
    .filter((a) => keywordsOf(a).every((k) => hasPhrase(q, k)))
    .map((a) => ({ a, score: keywordsOf(a).join(" ").length }))
    .sort((x, y) => y.score - x.score);
  if (!fits.length) return null;
  if (fits[1] && fits[1].score === fits[0].score && fits[1].a.answer !== fits[0].a.answer) return null;
  return fits[0].a;
}

export function describeKeywords(a: LearnedAnswer): string {
  return keywordsOf(a).join(", ");
}
