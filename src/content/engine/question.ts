import { cleanText, humanizeIdentifier, normalize } from "./text";

/**
 * Where a piece of question text came from. Strong sources (a real <label>,
 * aria attributes, placeholder) give green fills; weak ones (text that merely
 * sits near the field, or the name/id attribute) give yellow "please check" fills.
 */
export type Strength = "strong" | "weak";

export interface QuestionText {
  text: string;
  strength: Strength;
}

function textOf(el: Element | null): string {
  if (!el) return "";
  // innerText respects visibility; skip option lists inside selects.
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("select, option, script, style, input, textarea").forEach((n) => n.remove());
  return cleanText((clone as HTMLElement).innerText ?? clone.textContent);
}

function byIds(ids: string | null): string {
  if (!ids) return "";
  return ids
    .split(/\s+/)
    .map((id) => textOf(document.getElementById(id)))
    .filter(Boolean)
    .join(" ");
}

/** Text of the nearest preceding sibling (walking up a few levels) that has text. */
function nearbyText(el: Element): string {
  let node: Element | null = el;
  for (let depth = 0; node && depth < 4; depth++) {
    let sib = node.previousElementSibling;
    while (sib) {
      // A sibling holding its own inputs is another field's area: its text isn't ours.
      if (sib.matches("input, select, textarea") || sib.querySelector("input, select, textarea")) return "";
      const t = textOf(sib);
      if (t && !/^(select|choose|search)\b.{0,20}$/i.test(t)) return t.slice(0, 150); // skip "Select…" placeholders
      sib = sib.previousElementSibling;
    }
    node = node.parentElement;
    // Stop at a container that holds several fields: its text belongs to all of them.
    if (node && node.querySelectorAll("input, select, textarea").length > 3) break;
  }
  return "";
}

/** All text describing a single control, strongest first. */
export function questionTexts(el: HTMLElement): QuestionText[] {
  const out: QuestionText[] = [];
  const add = (text: string, strength: Strength) => {
    const t = cleanText(text);
    if (t && !out.some((o) => o.text === t)) out.push({ text: t, strength });
  };

  add(byIds(el.getAttribute("aria-labelledby")), "strong");
  add(el.getAttribute("aria-label") ?? "", "strong");
  const labels = (el as HTMLInputElement).labels;
  if (labels) for (const l of Array.from(labels)) add(textOf(l), "strong");
  add(el.getAttribute("placeholder") ?? "", "strong");
  add(el.getAttribute("title") ?? "", "strong");
  add(byIds(el.getAttribute("aria-describedby")), "weak");
  add(nearbyText(el), "weak");
  for (const attr of ["name", "id", "data-automation-id", "data-testid"]) {
    const v = el.getAttribute(attr);
    if (v && !/^[\d_-]+$/.test(v) && v.length < 80) add(humanizeIdentifier(v), "weak");
  }
  return out;
}

/** Smallest element containing every control of a group. */
export function groupContainer(group: HTMLElement[]): HTMLElement {
  let node: HTMLElement = group[0].parentElement ?? group[0];
  while (node.parentElement && !group.every((g) => node.contains(g))) node = node.parentElement;
  return node;
}

/** Text inside the container that comes before the first option, e.g. <p>Question?</p>. */
function textBeforeOptions(container: HTMLElement, group: HTMLInputElement[]): string {
  const own = new Set(group.flatMap((g) => Array.from(g.labels ?? [])).map((l) => textOf(l)));
  let node: HTMLElement = group[0];
  while (node !== container) {
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.matches("input, select, textarea") || sib.querySelector("input, select, textarea")) break;
      const t = textOf(sib);
      if (t && !own.has(t)) return t;
    }
    if (!node.parentElement) break;
    node = node.parentElement;
  }
  return "";
}

/** Question text for a radio/checkbox group: its legend, group label or the text above it. */
export function groupQuestionTexts(group: HTMLInputElement[]): QuestionText[] {
  const out: QuestionText[] = [];
  const add = (text: string, strength: Strength) => {
    const t = cleanText(text);
    if (t && !out.some((o) => o.text === t)) out.push({ text: t, strength });
  };
  const container = groupContainer(group);
  const wrapper = group[0].closest('fieldset, [role="radiogroup"], [role="group"]');
  // A fieldset around several questions ("Personal information") doesn't name this one.
  const ours =
    wrapper &&
    Array.from(wrapper.querySelectorAll("input, select, textarea")).every(
      (c) => group.includes(c as HTMLInputElement) || (c as HTMLInputElement).type === "hidden",
    );
  if (wrapper && ours) {
    add(byIds(wrapper.getAttribute("aria-labelledby")), "strong");
    add(wrapper.getAttribute("aria-label") ?? "", "strong");
    add(textOf(wrapper.querySelector("legend")), "strong");
  }
  add(textBeforeOptions(container, group), "strong");
  add(nearbyText(wrapper && ours ? wrapper : container), "weak");
  return out;
}

/** Short human-readable label for the report panel. */
export function displayLabel(texts: QuestionText[]): string {
  return (texts[0]?.text ?? "Unlabeled field").replace(/\s*\*\s*$/, "").slice(0, 70);
}

const DATE_PART = /^(month|year|mm|yyyy|mois|annee)$/;

/** For a split date, "From" + "Month" -> "From Month". */
export function dateGroupText(el: HTMLElement, texts: QuestionText[]): QuestionText | null {
  const part = texts.find((t) => t.strength === "strong" && DATE_PART.test(normalize(t.text)));
  const group = part && el.closest("fieldset, [role='group']");
  if (!group) return null;
  const name = textOf(group.querySelector("legend")) || byIds(group.getAttribute("aria-labelledby")) || cleanText(group.getAttribute("aria-label"));
  return name ? { text: `${name} ${part.text}`, strength: "strong" } : null;
}

/** Whether a date field wants only the month or only the year. */
export function datePart(texts: QuestionText[]): "month" | "year" | null {
  for (const t of texts) {
    const q = normalize(t.text);
    const month = /month\b|\bmm\b|\bmois\b/.test(q);
    const year = /year\b|\byyyy\b|\bannee\b/.test(q);
    if (month !== year) return month ? "month" : "year";
    if (month && year) return null;
  }
  return null;
}
