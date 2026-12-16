import { comboBoxOf } from "./combobox";
import { groupContainer, groupQuestionTexts, questionTexts, type QuestionText } from "./question";
import { normalize } from "./text";

export type FieldKind = "text" | "textarea" | "date" | "select" | "radio" | "checkbox" | "checkboxes" | "combobox";

export interface Field {
  kind: FieldKind;
  /** The control to fill / highlight (the container, for groups). */
  el: HTMLElement;
  /** What to outline, when the control itself is tiny (searchable dropdowns). */
  box?: HTMLElement;
  /** Every input of a radio or checkbox group; the input itself for a lone checkbox. */
  group?: HTMLInputElement[];
  texts: QuestionText[];
  required: boolean;
}

const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "number"]);
const DATE_TYPES = new Set(["date", "month"]);
const SKIP_TYPES = new Set(["hidden", "file", "submit", "button", "reset", "image", "password", "search", "range", "color"]);

/** Fields that are never ours to fill (site search, login, captcha…). */
const SKIP_PATTERN = /\b(search|captcha|recaptcha|password|otp|verification code|coupon|promo|keyword)\b/;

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

function isCombobox(el: HTMLElement): boolean {
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return false;
  return (
    el.getAttribute("role") === "combobox" ||
    el.getAttribute("aria-autocomplete") === "list" ||
    el.getAttribute("aria-haspopup") === "listbox"
  );
}

function shouldSkipCombobox(el: HTMLElement, texts: QuestionText[]): boolean {
  if ((el as HTMLInputElement).disabled || el.getAttribute("aria-disabled") === "true") return true;
  if (el.closest("header, nav, footer, [role='navigation'], [role='banner'], [role='search']")) return true; // site menus
  // "Search…" is a normal hint inside a searchable dropdown; only its main label counts.
  return !texts.length || SKIP_PATTERN.test(normalize(texts[0].text));
}

function shouldSkip(el: HTMLElement, texts: QuestionText[]): boolean {
  if ((el as HTMLInputElement).disabled || (el as HTMLInputElement).readOnly) return true;
  if (el.getAttribute("role") === "searchbox") return true;
  return texts.some((t) => SKIP_PATTERN.test(normalize(t.text)));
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

    const isChoice = el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox");
    if (isChoice ? !isChoiceVisible(el) : !isVisible(el)) continue;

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
      fields.push({ kind, el, texts, required: isRequired(el, texts) });
      continue;
    }

    const texts = questionTexts(el);
    if (shouldSkip(el, texts)) continue;
    if (el instanceof HTMLSelectElement) fields.push({ kind: "select", el, texts, required: isRequired(el, texts) });
    else fields.push({ kind: "textarea", el, texts, required: isRequired(el, texts) });
  }
  return fields;
}
