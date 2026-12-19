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
/** Screen-reader notes and format hints that label a date group without naming it. */
const NOT_A_DATE_NAME = /^current value is\b|^(mm|dd|jj|yyyy|aaaa)([\s/.-]+(mm|dd|jj|yyyy|aaaa))*$/i;

/**
 * The name of the date a box belongs to ("From"). Looks outward through the
 * groups around it, skipping labels like Workday's "current value is YYYY"
 * (the real name is in the fieldset's legend one level out).
 */
export function dateGroupName(el: HTMLElement): string {
  let group = el.closest<HTMLElement>("fieldset, [role='group']");
  for (let depth = 0; group && depth < 4; depth++, group = group.parentElement?.closest<HTMLElement>("fieldset, [role='group']") ?? null) {
    const legend = Array.from(group.children).find((c) => c.tagName === "LEGEND") ?? null;
    for (const name of [textOf(legend), byIds(group.getAttribute("aria-labelledby")), cleanText(group.getAttribute("aria-label"))]) {
      if (name && !NOT_A_DATE_NAME.test(name)) return name;
    }
  }
  return textOf(el.closest("[data-automation-id^='formField']")?.querySelector("label") ?? null);
}

export function dateGroupText(el: HTMLElement, texts: QuestionText[]): QuestionText | null {
  const part = texts.find((t) => t.strength === "strong" && DATE_PART.test(normalize(t.text)));
  if (!part || !el.closest("fieldset, [role='group']")) return null;
  const name = dateGroupName(el);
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

/** Month or year, read from the box itself: its hints, internal name, allowed range or "YYYY" cover. */
export type DatePart = "month" | "day" | "year";

export function elementDatePart(el: HTMLElement): DatePart | null {
  const hints = ["placeholder", "aria-label", "aria-valuetext", "data-automation-id", "id", "name"]
    .map((a) => el.getAttribute(a) ?? "")
    .join(" ");
  const cover = el.parentElement && el.parentElement.innerText.trim().length <= 6 ? el.parentElement.innerText : "";
  for (const text of [hints, cover]) {
    const t = text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    const found = (
      [["month", /\bmonth\b|\bmm\b|\bmois\b/], ["day", /\bday\b|\bdd\b|\bjour\b|\bjj\b/], ["year", /\byear\b|\byyyy\b|\bannee\b|\baaaa\b/]] as const
    ).filter(([, re]) => re.test(t));
    if (found.length === 1) return found[0][0];
  }
  const max = Number(el.getAttribute("aria-valuemax"));
  if (max >= 1 && max <= 12) return "month";
  if (max >= 28 && max <= 31) return "day";
  if (max >= 1900) return "year";
  return null;
}

const SEGMENT_GROUP = "[role='group'], fieldset, [data-automation-id*='dateInput' i], [data-automation-id*='dateWidget' i]";

/**
 * For a date split into small boxes (MM / DD / YYYY): which part this box is.
 * Uses only each box's own markings, then its position, never the label the
 * boxes share (that once made the year box get the month).
 */
/** The boxes of a date split into MM / DD / YYYY, in order, or null if el isn't one of them. */
export function dateSegments(el: HTMLElement): { group: HTMLElement; segments: HTMLInputElement[] } | null {
  const group = el.closest<HTMLElement>(SEGMENT_GROUP);
  if (!group) return null;
  const segments = Array.from(group.querySelectorAll<HTMLInputElement>("input")).filter((i) => ["text", "tel", "number", ""].includes(i.type));
  if (segments.length < 2 || segments.length > 3 || !segments.includes(el as HTMLInputElement)) return null;
  // Only real date boxes: Workday names them dateSection…, others are spin buttons or show MM / YYYY.
  const marked = segments.every((s) => /datesection/i.test(s.getAttribute("data-automation-id") ?? "") || s.getAttribute("role") === "spinbutton");
  const looks = /\b(MM|YYYY|AAAA)\b/.test(group.textContent ?? "") && segments.every((s) => elementDatePart(s) || s.getBoundingClientRect().width < 80);
  return marked || looks ? { group, segments } : null;
}

export function segmentPart(el: HTMLElement): DatePart | null {
  const group = el.closest(SEGMENT_GROUP);
  const segments = group
    ? Array.from(group.querySelectorAll<HTMLInputElement>("input")).filter((i) => ["text", "tel", "number", ""].includes(i.type))
    : [];
  if (segments.length < 2 || segments.length > 3 || !segments.includes(el as HTMLInputElement)) {
    return el.getAttribute("role") === "spinbutton" ? elementDatePart(el) : null;
  }
  const own = segments.map(elementDatePart);
  if (own.every(Boolean) && new Set(own).size === own.length) return own[segments.indexOf(el as HTMLInputElement)];
  // By position, in the order the format shows ("MM/YYYY", "DD/MM/YYYY"…).
  const format = (group!.textContent ?? "").toUpperCase().match(/\b(MM|DD|JJ|YYYY|AAAA)\b/g) ?? [];
  const order: DatePart[] = format.map((f) => (f === "MM" ? "month" : f === "DD" || f === "JJ" ? "day" : "year"));
  const fallback: DatePart[] = segments.length === 2 ? ["month", "year"] : ["month", "day", "year"];
  const parts = order.length === segments.length && new Set(order).size === order.length ? order : fallback;
  return parts[segments.indexOf(el as HTMLInputElement)];
}

/** The question for a split date: the group's own label ("From"), then the first box's texts. */
export function dateQuestionTexts(group: HTMLElement, first: HTMLElement): QuestionText[] {
  const out: QuestionText[] = [];
  const name = dateGroupName(first);
  if (name) out.push({ text: name, strength: "strong" });
  for (const t of questionTexts(first)) if (!out.some((o) => o.text === t.text)) out.push(t);
  return out;
}
