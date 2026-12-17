import { chooseOption, isPlaceholder, type Choice } from "./choose";
import { setNativeValue } from "./fill";
import type { Answer } from "./rules";
import { cleanText, normalize } from "./text";

/**
 * Custom dropdowns: a text box or button that opens a list drawn by the site
 * (React-Select, MUI, Radix, Workday…). They share the ARIA pattern
 * role="combobox" / aria-haspopup="listbox" + role="option", so we use them the
 * way a person would: open, read the options, type to search, click one.
 */
const CONTROLS = "input:not([type=hidden]), select, textarea, [role='combobox'], button[aria-haspopup='listbox']";
const SELECTED_VALUE =
  "[class*='singleValue'], [class*='single-value'], [class*='multiValue'], [class*='multi-value'], [data-automation-id='selectedItem']";
/** Workday draws options without role="option". */
const WORKDAY_OPTION = "[data-automation-id='promptOption'], [data-automation-id='promptLeafNode']";
const ENTER_AFTER_MS = 900;
const NOT_AN_OPTION = /^(create|add|use) |^(no (options|results|matches)|loading|searching|type to search)/;

const OPEN_MS = 1500;
const SEARCH_MS = 3500;
const POLL_MS = 100;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
}

/** The visible box around the control (the input itself may be a few pixels wide). */
export function comboBoxOf(el: HTMLElement): HTMLElement {
  if (!(el instanceof HTMLInputElement)) return el;
  let node: HTMLElement | null = el;
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    if (node !== el && node.querySelectorAll(CONTROLS).length > 1) break;
    const s = getComputedStyle(node);
    if (parseFloat(s.borderBottomWidth) > 0 && s.borderBottomStyle !== "none" && shown(node)) return node;
  }
  return el;
}

/** What the dropdown currently shows as its answer ("" if nothing is chosen). */
export function comboValue(el: HTMLElement): string {
  if (el instanceof HTMLInputElement) {
    const typed = el.value.trim();
    if (typed && !isPlaceholder(typed, typed)) return typed;
    // React-Select keeps the input empty and draws the chosen value next to it.
    let node = el.parentElement;
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      if (node.querySelectorAll(CONTROLS).length > 1) break;
      const value = node.querySelector<HTMLElement>(SELECTED_VALUE);
      if (value) return cleanText(value.innerText);
    }
    return "";
  }
  const text = cleanText(el.innerText);
  return isPlaceholder(text, text) ? "" : text;
}

function visibleOptions(el: HTMLElement, search: HTMLElement): HTMLElement[] {
  for (const source of [search, el]) {
    const ids = `${source.getAttribute("aria-controls") ?? ""} ${source.getAttribute("aria-owns") ?? ""}`.trim().split(/\s+/);
    for (const id of ids.filter(Boolean)) {
      const list = document.getElementById(id);
      const options = Array.from(list?.querySelectorAll<HTMLElement>("[role='option']") ?? []).filter(shown);
      if (options.length) return options;
    }
  }
  const options = Array.from(document.querySelectorAll<HTMLElement>("[role='option']")).filter(shown);
  if (options.length) return options;
  // Not the chosen-answer tags, which use the same markup.
  return Array.from(document.querySelectorAll<HTMLElement>(WORKDAY_OPTION)).filter((o) => shown(o) && !o.closest(SELECTED_VALUE));
}

function pressEnter(el: HTMLElement) {
  const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
  el.dispatchEvent(new KeyboardEvent("keydown", init));
  el.dispatchEvent(new KeyboardEvent("keypress", init));
  el.dispatchEvent(new KeyboardEvent("keyup", init));
}

function mouse(el: HTMLElement, ...types: string[]) {
  const r = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  for (const t of types) {
    const down = t.endsWith("down");
    el.dispatchEvent(
      t.startsWith("pointer")
        ? new PointerEvent(t, { ...init, buttons: down ? 1 : 0, pointerType: "mouse", pointerId: 1, isPrimary: true })
        : new MouseEvent(t, { ...init, buttons: down ? 1 : 0, detail: 1 }),
    );
  }
}

function toChoices(options: HTMLElement[]): Choice[] {
  return options
    .filter((o) => o.getAttribute("aria-disabled") !== "true")
    .map((o) => ({ o, text: cleanText(o.innerText) }))
    .filter(({ text }) => text && !NOT_AN_OPTION.test(normalize(text)) && !isPlaceholder(text, text))
    .map(({ o, text }) => ({
      text,
      value: o.getAttribute("data-value") ?? text,
      selected: o.getAttribute("aria-selected") === "true",
      pick: () => {
        o.scrollIntoView({ block: "nearest" });
        mouse(o, "pointermove", "mouseover", "mousemove", "pointerdown", "mousedown", "pointerup", "mouseup", "click");
      },
    }));
}

/** Open the list; resolves once options show up or we give up waiting. */
async function open(el: HTMLElement): Promise<boolean> {
  // Another dropdown's list still on screen would be mistaken for ours.
  for (let t = 0; t < 500 && visibleOptions(el, el).length; t += POLL_MS) await wait(POLL_MS);
  const isOpen = () => el.getAttribute("aria-expanded") === "true" || visibleOptions(el, el).length > 0;
  el.focus({ preventScroll: true });
  await wait(30);
  if (!isOpen()) {
    mouse(el, "pointerdown", "mousedown");
    await wait(60);
    // Some open on press, others on click: clicking an open one would close it again.
    if (isOpen()) mouse(el, "pointerup", "mouseup");
    else mouse(el, "pointerup", "mouseup", "click");
  }
  for (let t = 0; t < OPEN_MS; t += POLL_MS) {
    if (visibleOptions(el, el).length) return true;
    await wait(POLL_MS);
    if (t > 400 && el instanceof HTMLInputElement && !el.readOnly) return false; // waits for typing
  }
  return false;
}

async function close(el: HTMLElement) {
  if (!(el instanceof HTMLInputElement) && el.getAttribute("aria-expanded") === "true") mouse(el, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  (document.activeElement as HTMLElement | null)?.blur?.();
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await wait(60);
}

/** Type into the search box without leaving it (leaving would close the list). */
function type(input: HTMLInputElement, text: string) {
  setNativeValue(input, text, { keepFocus: true });
}

type Wanted = Extract<Answer, { value: string }>;
export type ComboResult = { value: string; sure: boolean } | { failed: string };

/** Results often come from a server: wait until the list has stopped changing, then choose. */
async function searchResult(el: HTMLElement, search: HTMLElement, a: Wanted, sureOnly: boolean) {
  let last = "";
  let stable = 0;
  let pressed = false;
  for (let t = 0; t < SEARCH_MS; t += POLL_MS) {
    await wait(POLL_MS);
    // Some lists (Workday) only search when Enter is pressed.
    if (!pressed && t >= ENTER_AFTER_MS && !visibleOptions(el, search).length) {
      pressed = true;
      pressEnter(search);
      stable = 0;
      continue;
    }
    const choices = toChoices(visibleOptions(el, search));
    const now = choices.map((c) => c.text).join("|");
    stable = now === last ? stable + 1 : 0;
    last = now;
    if (stable < 3) continue;
    const hit = chooseOption(choices, a);
    if (hit && (hit.sure || !sureOnly)) return hit;
    if (choices.length && stable >= 12) return null; // settled, nothing suitable
  }
  return null;
}

export async function fillCombobox(el: HTMLElement, a: Wanted): Promise<ComboResult> {
  await open(el);
  // The search box is the control itself, or one that appeared inside the popup.
  const active = document.activeElement;
  const search =
    el instanceof HTMLInputElement ? (el.readOnly ? null : el) : active instanceof HTMLInputElement && active !== el ? active : null;

  let hit = chooseOption(toChoices(visibleOptions(el, search ?? el)), a);
  let typed = false;

  if (!hit?.sure && search) {
    // Try every spelling of the real answer before settling for a second-best one.
    const exact = [...new Set([a.search, a.value, ...(a.options ?? [])].filter((t): t is string => !!t))].slice(0, 5);
    const terms = [...exact.map((term) => ({ term, sureOnly: true })), ...(a.fallbacks ?? []).map((term) => ({ term, sureOnly: false }))];
    hit = null;
    for (const { term, sureOnly } of terms) {
      type(search, term);
      typed = true;
      hit = await searchResult(el, search, a, sureOnly);
      if (hit) break;
    }
  }

  if (!hit) {
    if (typed && search) type(search, ""); // don't leave a half-typed search behind
    await close(el);
    return { failed: `No option clearly matches "${a.value}"` };
  }

  const { text } = hit.choice;
  hit.choice.pick();
  for (let t = 0; t < 1000; t += POLL_MS) {
    await wait(POLL_MS);
    const now = normalize(comboValue(el));
    // The box must show the option we picked, not just the text we typed.
    if (now && (now.includes(normalize(text)) || normalize(text).includes(now)) && !visibleOptions(el, search ?? el).length) {
      return { value: text, sure: hit.sure };
    }
  }
  await close(el);
  return comboValue(el) ? { value: text, sure: false } : { failed: `Couldn't select "${text}"` };
}

/** Does the list offer this answer? Only opens and reads it; never types or picks. */
export async function comboOffers(el: HTMLElement, a: Wanted): Promise<boolean> {
  await open(el);
  const hit = chooseOption(toChoices(visibleOptions(el, el)), a);
  await close(el);
  return !!hit;
}
