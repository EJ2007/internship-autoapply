import { comboBoxOf } from "./combobox";
import { groupContainer, groupQuestionTexts, questionTexts, type QuestionText, dateQuestionTexts, dateSegments } from "./question";
import { normalize } from "./text";

export type FieldKind = "text" | "textarea" | "date" | "select" | "radio" | "checkbox" | "checkboxes" | "combobox" | "dateparts";

export interface Field {
  kind: FieldKind;
  /** The control to fill / highlight (the container, for groups). */
  el: HTMLElement;
  /** What to outline, when the control itself is tiny (searchable dropdowns). */
  box?: HTMLElement;
  /** Every input of a radio or checkbox group; the input itself for a lone checkbox. */
  group?: HTMLInputElement[];
  /** The MM / DD / YYYY boxes of a split date, in order (dateparts only). */
  segments?: HTMLInputElement[];
  texts: QuestionText[];
  required: boolean;
}

const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "number"]);
const DATE_TYPES = new Set(["date", "month"]);
const SKIP_TYPES = new Set(["hidden", "file", "submit", "button", "reset", "image", "password", "search", "range", "color"]);

/** Fields that are never ours to fill (site search, login, captcha…). */
export const SKIP_PATTERN = /\b(search|captcha|recaptcha|password|otp|verification code|coupon|promo|keyword)\b/;

export function isVisible(el: HTMLElement): boolean {
  if (!el.isConnected || el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
}

/** Styled radios/checkboxes often hide the real input and show only its label. */
function isChoiceVisible(el: HTMLInputElement): boolean {
  return isVisible(el) || Array.from(el.labels ?? []).some((l) => isVisible(l));
}

/** The checkboxes of a "select all that apply" group, or null for a lone checkbox. */
function checkboxGroup(el: HTMLInputElement): HTMLInputElement[] | null {
  const wrapper = el.closest('fieldset, [role="group"]');
  if (!wrapper) return null;
  const inputs = Array.from(wrapper.querySelectorAll<HTMLInputElement>("input:not([type=hidden]), select, textarea"));
  return inputs.length > 1 && inputs.every((i) => i.type === "checkbox") ? inputs : null;
}

function isRequired(el: HTMLElement, texts: QuestionText[]): boolean {
  if ((el as HTMLInputElement).required || el.getAttribute("aria-required") === "true") return true;
  return texts.some((t) => t.strength === "strong" && /\*|\brequired\b|\bobligatoire\b/i.test(t.text));
}

/** Workday's searchable box (type, press Enter, pick from the results). */
const WORKDAY_PROMPT = "[data-uxi-widget-type='selectinput'], [data-automation-id='searchBox'], [data-automation-id='multiselectInputContainer'] input";

function isCombobox(el: HTMLElement): boolean {
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return false;
  if (
    el.getAttribute("role") === "combobox" ||
    el.getAttribute("aria-autocomplete") === "list" ||
    el.getAttribute("aria-haspopup") === "listbox"
  ) return true;
  if (!(el instanceof HTMLInputElement) || !TEXT_TYPES.has(el.type.toLowerCase())) return false;
  if (el.matches(WORKDAY_PROMPT)) return true;
  // A labelled question whose box only hints "Search" is a searchable list, not the site's search bar.
  return /^search\b/i.test(el.placeholder.trim()) && !!questionTexts(el).find((t) => t.strength === "strong" && !/search/i.test(t.text) && t.text !== el.placeholder);
}

function shouldSkipCombobox(el: HTMLElement, texts: QuestionText[]): boolean {
  if ((el as HTMLInputElement).disabled || el.getAttribute("aria-disabled") === "true") return true;
  if (el.closest("header, nav, footer, [role='navigation'], [role='banner'], [role='search']")) return true; // site menus
  // "Search…" is a normal hint inside a searchable dropdown; only its main label counts.
  return !texts.length || SKIP_PATTERN.test(normalize(texts[0].text));
}

/** Date boxes: a date type, a date placeholder, a segment like "Month", or a calendar button beside it. */
const DATE_HINT = /\b(mm|dd|yyyy|yy|aaaa|jj)\b|\bdate\b|^(month|year|day|mois|annee|jour)$/i;
const CALENDAR_BUTTON = "button[aria-label*='alendar' i], button[aria-label*='date' i], [data-automation-id*='dateIcon' i], [data-testid*='calendar' i], [class*='calendar' i]";

export function isDateLike(el: HTMLInputElement): boolean {
  if (DATE_TYPES.has(el.type) || el.getAttribute("role") === "spinbutton") return true;
  const hints = [el.placeholder, el.getAttribute("aria-label"), el.getAttribute("aria-valuetext")].filter(Boolean).join(" ");
  if (DATE_HINT.test(hints.trim())) return true;
  const wrapper = el.closest("[role='group'], fieldset") ?? el.parentElement?.parentElement;
  return !!wrapper?.querySelector(CALENDAR_BUTTON);
}

/**
 * What the user actually sees for an input that is hidden behind a styled
 * cover (date segments showing "MM"): the nearest visible wrapper holding no
 * other visible field. Null when there's nothing visible, e.g. a honeypot.
 */
function coverOf(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    const others = Array.from(node.querySelectorAll<HTMLElement>("input, select, textarea")).filter((c) => c !== el && isVisible(c));
    if (others.length) return null;
    if (isVisible(node)) return node;
  }
  return null;
}

function shouldSkip(el: HTMLElement, texts: QuestionText[]): boolean {
  if ((el as HTMLInputElement).disabled) return true;
  // Read-only boxes are usually display-only, except dates meant to be picked from a calendar.
  if ((el as HTMLInputElement).readOnly && !(el instanceof HTMLInputElement && isDateLike(el))) return true;
  if (el.getAttribute("role") === "searchbox") return true;
  // "Search" only means the site's search bar when it's the field's main label, not just a hint inside it.
  if (texts[0] && /\b(search|keyword)\b/.test(normalize(texts[0].text))) return true;
  return texts.some((t) => SKIP_PATTERN.test(normalize(t.text).replace(/\b(search|keyword)\b/g, "")));
}

/** Collect every visible, fillable control on the page. */
export function scanFields(root: ParentNode = document): Field[] {
  const fields: Field[] = [];
  const seen = new Set<HTMLElement>();

  const controls = root.querySelectorAll<HTMLElement>(
    "input, select, textarea, [role='combobox']:not(input), button[aria-haspopup='listbox']:not([role='combobox'])",
  );
  for (const el of controls) {
    if (isCombobox(el) && (el as HTMLInputElement).type !== "hidden") {
      const box = comboBoxOf(el);
      if (!isVisible(box) || (el.getAttribute("role") === "combobox" && el.querySelector("input"))) continue;
      const texts = questionTexts(el);
      if (!shouldSkipCombobox(el, texts)) fields.push({ kind: "combobox", el, box, texts, required: isRequired(el, texts) });
      continue;
    }

    // A date split into small boxes is one question: one field for all its boxes.
    if (el instanceof HTMLInputElement && !seen.has(el)) {
      const split = dateSegments(el);
      if (split) {
        split.segments.forEach((s) => seen.add(s));
        if (!isVisible(split.group) || split.segments.every((s) => s.disabled)) continue;
        const texts = dateQuestionTexts(split.group, split.segments[0]);
        fields.push({ kind: "dateparts", el: split.segments[0], box: split.group, segments: split.segments, texts, required: isRequired(split.segments[0], texts) });
        continue;
      }
    }
    if (seen.has(el)) continue;

    const isChoice = el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox");
    // A date input hidden behind its "MM / YYYY" cover still counts; the cover is outlined.
    let cover: HTMLElement | undefined;
    if (!isChoice && !isVisible(el)) {
      const c = el instanceof HTMLInputElement && TEXT_TYPES.has(el.type.toLowerCase()) && isDateLike(el) ? coverOf(el) : null;
      if (!c) continue;
      cover = c;
    }

    if (el instanceof HTMLInputElement) {
      const type = el.type.toLowerCase();
      if (SKIP_TYPES.has(type)) continue;

      if (type === "radio" || type === "checkbox") {
        if (seen.has(el)) continue;
        const group =
          type === "checkbox"
            ? checkboxGroup(el)
            : el.name
              ? Array.from(
                  (el.form ?? document).querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(el.name)}"]`),
                )
              : [el];
        if (group) {
          group.forEach((g) => seen.add(g));
          const texts = groupQuestionTexts(group);
          if (group.every((g) => g.disabled) || shouldSkip(el, texts)) continue;
          const box = groupContainer(group);
          const required = group.some((g) => g.required) || isRequired(box, texts);
          fields.push({ kind: type === "radio" ? "radio" : "checkboxes", el: box, group, texts, required });
        } else {
          const texts = questionTexts(el);
          if (shouldSkip(el, texts)) continue;
          fields.push({ kind: "checkbox", el: isVisible(el) ? el : groupContainer([el]), group: [el], texts, required: isRequired(el, texts) });
        }
        continue;
      }

      let kind: FieldKind;
      if (DATE_TYPES.has(type)) kind = "date";
      else if (TEXT_TYPES.has(type)) kind = "text";
      else continue; // time, week, datetime-local…: not used on applications

      const texts = questionTexts(el);
      if (shouldSkip(el, texts)) continue;
      fields.push({ kind, el, box: cover, texts, required: isRequired(el, texts) });
      continue;
    }

    const texts = questionTexts(el);
    if (shouldSkip(el, texts)) continue;
    if (el instanceof HTMLSelectElement) fields.push({ kind: "select", el, texts, required: isRequired(el, texts) });
    else fields.push({ kind: "textarea", el, texts, required: isRequired(el, texts) });
  }
  return fields;
}
