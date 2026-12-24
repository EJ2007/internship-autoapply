import type { Answer } from "./rules";
import type { Field } from "./scan";
import { normalize } from "./text";

// Signing and agreeing are the user's to do, never ours, whatever the box looks like.

/** A lone checkbox with any of these words is never ticked. */
export const CONSENT = /\b(agree|consent|certify|acknowledge|accept|confirm|attest|declare|terms|privacy|subscribe|newsletter|alerts?)\b/;

/** Boxes to sign in. */
export const SIGNATURE = /\bsignature\b|\bsign (here|below)\b|\bsigned( by)?\b/;

/** Wording that turns a name or a Yes into an agreement. */
export const AGREEING =
  /\b(agree|consent|certify|acknowledge|attest|declare)\b|\bi (hereby )?(accept|confirm|understand|authori[sz]e)\b|\byou (hereby )?(accept|understand that|authori[sz]e)\b|\b(j accepte|je (consens|certifie|declare|confirme|comprends))\b/;

const NAME_RULES = new Set(["fullName", "firstName", "lastName", "middleName", "preferredName"]);

/**
 * Whether answering this field would sign or agree to something. A name or a Yes/No
 * does; a phone number doesn't, even when its label ends in "you consent to texts".
 */
export function isAgreement(f: Field, ruleId: string, answer: Answer): boolean {
  const asks = (words: RegExp) => f.texts.some((t) => t.strength === "strong" && words.test(normalize(t.text)));
  if (asks(SIGNATURE)) return true;
  return "value" in answer && (NAME_RULES.has(ruleId) || /^(yes|no)\b/i.test(answer.value)) && asks(AGREEING);
}
