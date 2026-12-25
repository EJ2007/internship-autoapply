import type { Answer } from "./rules";
import type { Field } from "./scan";
import { cleanText, normalize } from "./text";

/** One selectable option of a dropdown, radio group or checkbox group. */
export interface Choice {
  text: string;
  /** Underlying value attribute, compared only for exact matches ("QC"). */
  value: string;
  pick: () => void;
  selected: boolean;
}

export const PLACEHOLDER = /^(please )?(select|choose|pick|selectionnez|choisir|choisissez)\b|^(none selected|no selection)$/;
const DECLINE =
  /prefer not|decline|(do not|don t) (wish|want)|not to (say|answer|disclose|specify|identify)|choose not|rather not|prefere ne pas/;

export function isPlaceholder(text: string, value: string): boolean {
  const t = normalize(text);
  return !t || value === "" || PLACEHOLDER.test(t);
}

function labelText(input: HTMLInputElement): string {
  const label = Array.from(input.labels ?? []).map((l) => cleanText(l.innerText || l.textContent)).find(Boolean);
  return label || input.getAttribute("aria-label") || cleanText(input.nextSibling?.textContent) || input.value;
}

export function choicesOf(f: Field): Choice[] {
  if (f.el instanceof HTMLSelectElement) {
    const sel = f.el;
    return Array.from(sel.options)
      .filter((o) => !o.disabled && !isPlaceholder(o.text, o.value))
      .map((o) => ({
        text: o.text,
        value: o.value,
        selected: o.selected,
        pick: () => {
          sel.focus({ preventScroll: true });
          sel.selectedIndex = o.index;
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          sel.dispatchEvent(new FocusEvent("blur"));
          sel.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        },
      }));
  }
  return (f.group ?? [])
    .filter((i) => !i.disabled)
    .map((i) => ({ text: labelText(i), value: i.value, selected: i.checked, pick: () => void (i.checked || i.click()) }));
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Spellings of an ISO date, including the halves used by split month / year dropdowns. */
function dateSpellings(iso: string, choices: Choice[]): string[] {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return [iso];
  const [, y, mo] = m;
  const name = MONTHS[Number(mo) - 1];
  const short = name.slice(0, 3);
  if (choices.every((c) => /^\d{4}$/.test(normalize(c.text)))) return [y];
  if (choices.length === 12) return [name, short, mo, String(Number(mo)), `${mo} ${name}`, `${mo} ${short}`];
  return [`${name} ${y}`, `${short} ${y}`, `${mo} ${y}`, `${y} ${mo}`, `${y} ${name}`];
}

const only = <T>(list: T[]): T | null => (list.length === 1 ? list[0] : null);
const hasPhrase = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

/** Numbering in front of an option: "5 - Fluent", "5. Fluent", "(5) Fluent". Not "4-year degree" or "2 - 3 years". */
const NUMBERING = /^\s*(\d{1,2}\s*[-–—.):]|\(\d{1,2}\))\s+(?=\p{L})/u;

/**
 * Pick the option that answers the question. Returns null instead of guessing
 * when nothing fits or several options fit equally well.
 */
export function chooseOption(choices: Choice[], a: Extract<Answer, { value: string }>): { choice: Choice; sure: boolean } | null {
  const list = choices.map((c) => ({ c, t: normalize(c.text.replace(NUMBERING, "")), full: normalize(c.text), v: normalize(c.value) }));
  const wanted = (a.kind === "date" ? dateSpellings(a.value, choices) : [a.value, ...(a.options ?? [])])
    .map(normalize)
    .filter(Boolean);

  // Ranked answers (a DEC): "Associate's Degree/Cegep" beats an exact "College Diploma".
  for (const group of (a.ranked ?? []).map((g) => g.map(normalize))) {
    const exact = only(list.filter((o) => group.includes(o.t)));
    if (exact) return { choice: exact.c, sure: true };
    const hits = group.map((w) => list.filter((o) => hasPhrase(o.t, w)));
    const hit = hits.map(only).find(Boolean);
    if (hit) return { choice: hit.c, sure: true };
    if (hits.some((h) => h.length)) return null; // several fit equally well
  }
  for (const w of wanted) {
    const hit = only(list.filter((o) => o.full === w)) ?? only(list.filter((o) => o.t === w)) ?? only(list.filter((o) => o.v === w));
    if (hit) return { choice: hit.c, sure: true };
  }
  if (a.kind === "date") return null;

  if (DECLINE.test(normalize(a.value))) {
    const hit = only(list.filter((o) => DECLINE.test(o.t)));
    return hit && { choice: hit.c, sure: true };
  }
  // "No" -> "No, I do not require sponsorship"; "Asian" -> "Asian (Not Hispanic or Latino)"
  for (const w of wanted) {
    if (w.length < 2 || /^\d+$/.test(w)) continue;
    const hits = list.filter((o) => o.t.startsWith(`${w} `));
    if (hits.length === 1) return { choice: hits[0].c, sure: true };
    if (hits.length > 1) return null;
  }
  // Yes/No and personal questions must match at the start; never by a loose mention.
  // A one-word alias ("Science") is too vague to find inside an option ("Actuarial Science").
  if (!a.strict) {
    for (const [i, w] of wanted.entries()) {
      if (w.length < 4 || (i > 0 && !w.includes(" "))) continue;
      const hit = only(list.filter((o) => hasPhrase(o.t, w)));
      if (hit) return { choice: hit.c, sure: true };
    }
  }
  for (const w of (a.fallbacks ?? []).map(normalize)) {
    const hit = list.find((o) => o.t === w) ?? only(list.filter((o) => hasPhrase(o.t, w)));
    if (hit) return { choice: hit.c, sure: false };
  }
  return null;
}
