import { chooseOption, isPlaceholder, type Choice } from "./choose";
import { setNativeValue } from "./fill";
import type { Answer } from "./rules";
import { tidyIfStopped, wait } from "./stop";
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
/** Answers already chosen in multi-select boxes: Workday marks these tags role="option" too. */
const CHOSEN_TAGS = "[data-automation-id='selectedItem'], [data-automation-id='selectedItemList'], [class*='multiValue'], [class*='multi-value']";
const isListOption = (o: HTMLElement) => shown(o) && !o.closest(CHOSEN_TAGS);
const ENTER_AFTER_MS = 900;
const NOT_AN_OPTION = /^(create|add|use) |^(no (options|results|matches)|loading|searching|type to search)/;

const OPEN_MS = 1500;
const SEARCH_MS = 3500;
const POLL_MS = 100;
const LATE_PICK_MS = 1200;

/** A search box we typed into and haven't picked an answer for yet. */
let halfTyped: HTMLInputElement | null = null;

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

/** The answer shown as a chosen tag next to a search box ("" if none), ignoring typed text. */
function chosenTag(el: HTMLElement): string {
  const tag = tagOf(el);
  return tag ? cleanText((tag.querySelector<HTMLElement>("[data-automation-id='promptOption']") ?? tag).innerText) : "";
}

function tagOf(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
    if (node.querySelectorAll(CONTROLS).length > 1) break;
    const value = node.querySelector<HTMLElement>(SELECTED_VALUE);
    if (value) return value;
  }
  return null;
}

/** Undo an answer the site chose by itself: its delete button, else Backspace in the empty box. */
async function removeTag(el: HTMLElement, search: HTMLElement): Promise<boolean> {
  const tag = tagOf(el);
  if (!tag) return true;
  const charm = tag.querySelector<HTMLElement>("[data-automation-id='DELETE_charm']");
  if (charm) mouse(charm, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  else {
    search.focus({ preventScroll: true });
    const init = { key: "Backspace", code: "Backspace", keyCode: 8, which: 8, bubbles: true, cancelable: true };
    search.dispatchEvent(new KeyboardEvent("keydown", init));
    search.dispatchEvent(new KeyboardEvent("keyup", init));
  }
  for (let t = 0; t < 1000; t += POLL_MS) {
    await wait(POLL_MS);
    if (!tagOf(el)) return true;
  }
  return false;
}

/** Every answer shown as a chosen tag next to a multi-select search box. */
export function chosenTags(el: HTMLElement): string[] {
  let node = el.parentElement;
  for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
    if (node.querySelectorAll(CONTROLS).length > 1) break;
    const tags = Array.from(node.querySelectorAll<HTMLElement>(SELECTED_VALUE)).filter(
      (t) => !t.parentElement?.closest(SELECTED_VALUE), // a tag's own label isn't another tag
    );
    // Workday keeps the tag's own text in promptOption, next to its delete button.
    const text = (t: HTMLElement) => cleanText((t.querySelector<HTMLElement>("[data-automation-id='promptOption']") ?? t).innerText);
    if (tags.length) return tags.map(text).filter(Boolean);
  }
  return [];
}

/**
 * A tag box (Workday "Type to Add Skills"): type each item and press Enter; the
 * site turns it into a tag. If it shows results instead, pick the exact one.
 * Items already there are left alone.
 */
export function fillTags(el: HTMLInputElement, items: string[]): Promise<{ added: string[]; missing: string[] }> {
  return tidyIfStopped(() => addTags(el, items), () => tidyUp(el, chosenTag(el), () => true));
}

async function addTags(el: HTMLInputElement, items: string[]): Promise<{ added: string[]; missing: string[] }> {
  const added: string[] = [];
  const missing: string[] = [];
  // Plain lowercase, not normalize(): a "C++" tag doesn't mean "C" is there.
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const has = (item: string) => chosenTags(el).some((t) => same(t, item));
  for (const item of items) {
    if (has(item)) continue;
    const count = chosenTags(el).length;
    el.focus({ preventScroll: true });
    type(el, item);
    await wait(300);
    pressEnter(el);
    let picked = false;
    let ok = false;
    for (let t = 0; t < SEARCH_MS; t += POLL_MS) {
      await wait(POLL_MS);
      if (has(item) || chosenTags(el).length > count) {
        ok = true;
        break;
      }
      if (picked || t < 600) continue;
      // Exact text first: "C" must not be confused with "C++" or "C#" (same once punctuation goes).
      const choices = toChoices(visibleOptions(el, el));
      const exact = choices.find((c) => same(c.text, item));
      const hit = exact ? { choice: exact, sure: true } : chooseOption(choices, { value: item, strict: true });
      if (hit?.sure) {
        hit.choice.pick();
        picked = true;
      }
    }
    if (ok) added.push(item);
    else {
      missing.push(item);
      type(el, ""); // don't leave a half-typed item behind
    }
    // Let the site settle before the next one (it may redraw the box).
    await wait(150);
  }
  await close(el);
  return { added, missing };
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
      const options = Array.from(list?.querySelectorAll<HTMLElement>("[role='option']") ?? []).filter(isListOption);
      if (options.length) return options;
    }
  }
  // Never the chosen-answer tags of other boxes, which use the same markup.
  const options = Array.from(document.querySelectorAll<HTMLElement>("[role='option']")).filter(isListOption);
  if (options.length) return options;
  return Array.from(document.querySelectorAll<HTMLElement>(WORKDAY_OPTION)).filter((o) => isListOption(o) && !o.closest(SELECTED_VALUE));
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
        halfTyped = null;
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
  // Only options on screen mean it's open: a stale aria-expanded="true" would skip the click.
  if (!visibleOptions(el, el).length) {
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
  // Still open (no aria-expanded to go by): Escape, as a person would.
  if (visibleOptions(el, el).length) {
    const init = { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent("keydown", init));
    document.dispatchEvent(new KeyboardEvent("keydown", init));
    await wait(60);
  }
}

/** Type into the search box without leaving it (leaving would close the list). */
function type(input: HTMLInputElement, text: string) {
  halfTyped = text ? input : null;
  setNativeValue(input, text, { keepFocus: true });
}

/**
 * After Stop: no half-typed search, no open list, and no wrong answer. A search
 * already sent can still make the site choose its only result a moment later.
 */
async function tidyUp(el: HTMLElement, before: string, isAnswer: (text: string) => boolean) {
  const search = halfTyped;
  if (search) {
    type(search, "");
    for (let t = 0; t < LATE_PICK_MS && chosenTag(el) === before; t += POLL_MS) await wait(POLL_MS);
    const late = chosenTag(el);
    if (late && late !== before && !isAnswer(late)) await removeTag(el, search);
  }
  await close(el);
}

type Wanted = Extract<Answer, { value: string }>;
export type ComboResult = { value: string; sure: boolean } | { failed: string };

/** Results often come from a server: wait until the list has stopped changing, then choose. */
const listText = (el: HTMLElement, search: HTMLElement) => toChoices(visibleOptions(el, search)).map((c) => c.text).join("|");

type SearchHit = ReturnType<typeof chooseOption> | { chosenBySite: string };

async function searchResult(el: HTMLElement, search: HTMLElement, a: Wanted, sureOnly: boolean, before: string, chosenBefore: string): Promise<SearchHit> {
  let last = "";
  let stable = 0;
  let pressed = false;
  for (let t = 0; t < SEARCH_MS; t += POLL_MS) {
    await wait(POLL_MS);
    // Workday picks the only result by itself when Enter is pressed: that's the answer.
    const chosen = chosenTag(el);
    if (chosen && chosen !== chosenBefore) return { chosenBySite: chosen };
    // Some lists (Workday) only search when Enter is pressed. A list left open by the
    // previous search doesn't count as results for this one.
    const current = listText(el, search);
    if (!pressed && t >= ENTER_AFTER_MS && (!current || current === before)) {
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

export function fillCombobox(el: HTMLElement, a: Wanted): Promise<ComboResult> {
  const before = chosenTag(el);
  const isAnswer = (text: string) => !!chooseOption([{ text, value: text, selected: true, pick: () => {} }], a)?.sure;
  halfTyped = null;
  return tidyIfStopped(() => searchAndPick(el, a), () => tidyUp(el, before, isAnswer));
}

async function searchAndPick(el: HTMLElement, a: Wanted): Promise<ComboResult> {
  await open(el);
  // The search box is the control itself, or one that appeared inside the popup.
  const active = document.activeElement;
  const search =
    el instanceof HTMLInputElement ? (el.readOnly ? null : el) : active instanceof HTMLInputElement && active !== el ? active : null;

  let hit = chooseOption(toChoices(visibleOptions(el, search ?? el)), a);
  let typed = false;
  // A list without a search box may still be drawing its rows: look again once it settles.
  // A ranked answer needs the whole list: a better option may still be on its way or out of view.
  if ((!hit?.sure || a.ranked) && !search && visibleOptions(el, el).length) {
    await settle(el, el);
    hit = (a.ranked && (await scrollThrough(el, el, a))) || (chooseOption(toChoices(visibleOptions(el, el)), a) ?? hit);
  }

  if ((!hit?.sure || a.ranked) && search) {
    // Try every spelling of the real answer before settling for a second-best one.
    const exact = a.ranked?.flat() ?? [...new Set([a.search, a.value, ...(a.options ?? [])].filter((t): t is string => !!t))].slice(0, 5);
    const terms = [...exact.map((term) => ({ term, sureOnly: true })), ...(a.fallbacks ?? []).map((term) => ({ term, sureOnly: false }))];
    hit = null;
    for (const { term, sureOnly } of terms) {
      const before = listText(el, search);
      const chosenBefore = chosenTag(el);
      type(search, term);
      typed = true;
      const found = await searchResult(el, search, a, sureOnly, before, chosenBefore);
      if (found && "chosenBySite" in found) {
        // Sure only if what the site chose is really the answer (or the fallback: yellow).
        const check = chooseOption([{ text: found.chosenBySite, value: found.chosenBySite, selected: true, pick: () => {} }], a);
        // Searching a spelling of the real answer found one wrong option: take it back, keep looking.
        if (sureOnly && !check?.sure && (await removeTag(el, search))) continue;
        await close(el);
        return { value: found.chosenBySite, sure: !!check?.sure };
      }
      hit = found;
      if (hit) break;
    }
    // Last resort: some lists ignore the search (or find nothing) and show every option
    // alphabetically, drawing only the rows in view. Scroll through it.
    if (!hit && visibleOptions(el, search).length) hit = await scrollThrough(el, search, a);
  }

  if (!hit) {
    if (typed && search) type(search, ""); // don't leave a half-typed search behind
    await close(el);
    return { failed: `No option clearly matches "${a.value}"` };
  }

  const { text } = hit.choice;
  const already = normalize(chosenTag(el));
  if (already && already === normalize(text)) {
    await close(el);
    return { value: text, sure: hit.sure };
  }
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

/** Options can arrive a moment after the list opens: wait until they stop changing. */
async function settle(el: HTMLElement, search: HTMLElement) {
  let last = "";
  for (let t = 0, stable = 0; t < OPEN_MS && stable < 3; t += POLL_MS) {
    await wait(POLL_MS);
    const now = listText(el, search);
    stable = now && now === last ? stable + 1 : 0;
    last = now;
  }
}

/**
 * Does the list offer this answer? Only opens and reads it; never types or picks.
 * null: the list couldn't be read (it didn't open, or showed no options yet).
 */
export function comboOffers(el: HTMLElement, a: Wanted): Promise<boolean | null> {
  return tidyIfStopped(() => readOffers(el, a), () => close(el));
}

async function readOffers(el: HTMLElement, a: Wanted): Promise<boolean | null> {
  if (await open(el)) await settle(el, el);
  const choices = toChoices(visibleOptions(el, el));
  // A long list may draw only the rows in view (opened at the current answer): read it all.
  const hit = chooseOption(choices, a) ?? (choices.length ? await scrollThrough(el, el, a) : null);
  await close(el);
  return hit ? true : choices.length ? false : null;
}

/** The scrolling box the options sit in, if the list is longer than it shows. */
function scrollerOf(option: HTMLElement): HTMLElement | null {
  for (let node = option.parentElement; node && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/** Read a long list from top to bottom, then choose with every option in view of the matcher. */
async function scrollThrough(el: HTMLElement, search: HTMLElement, a: Wanted): Promise<ReturnType<typeof chooseOption>> {
  const first = visibleOptions(el, search)[0];
  const box = first && scrollerOf(first);
  if (!box) return null;
  const where = new Map<string, number>(); // option text -> scroll position where it shows
  const step = Math.max(60, box.clientHeight * 0.8);
  for (let top = 0, n = 0; n < 200; top += step, n++) {
    box.scrollTop = top;
    await wait(80);
    for (const c of toChoices(visibleOptions(el, search))) if (!where.has(c.text)) where.set(c.text, box.scrollTop);
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) break;
  }
  const all: Choice[] = [...where.keys()].map((text) => ({ text, value: text, selected: false, pick: () => {} }));
  const hit = chooseOption(all, a);
  if (!hit) return null;
  box.scrollTop = where.get(hit.choice.text)!;
  await wait(150);
  const real = toChoices(visibleOptions(el, search)).find((c) => c.text === hit.choice.text);
  return real ? { choice: real, sure: hit.sure } : null;
}
