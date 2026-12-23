import { tidyIfStopped, wait } from "./stop";

/**
 * Set a value the way a real user would, so React / Vue / Angular forms notice.
 * Frameworks track the value through the prototype setter, so we call that
 * directly and then fire the events a keyboard user would generate.
 */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string, opts: { keepFocus?: boolean } = {}) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  el.focus({ preventScroll: true });
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  if (opts.keepFocus) return;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("blur"));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

/** "2029-12" or "2027-05-01" -> the format this particular input expects. */
export function formatDate(iso: string, el: HTMLInputElement | HTMLTextAreaElement): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(iso.trim());
  if (!m) return iso;
  const [, y, mo, d] = m;
  const type = el instanceof HTMLInputElement ? el.type : "text";
  if (type === "date") return `${y}-${mo}-${d ?? "01"}`;
  if (type === "month") return `${y}-${mo}`;

  // Text field: follow the placeholder if it shows a format.
  const ph = (el.getAttribute("placeholder") ?? "").toUpperCase().replace(/\s/g, "");
  const day = d ?? "01";
  const formats: Record<string, string> = {
    "MM/YYYY": `${mo}/${y}`,
    "MM-YYYY": `${mo}-${y}`,
    "MM/YY": `${mo}/${y.slice(2)}`,
    "YYYY-MM": `${y}-${mo}`,
    "YYYY/MM": `${y}/${mo}`,
    "MM/DD/YYYY": `${mo}/${day}/${y}`,
    "DD/MM/YYYY": `${day}/${mo}/${y}`,
    "YYYY-MM-DD": `${y}-${mo}-${day}`,
    "JJ/MM/AAAA": `${day}/${mo}/${y}`,
    "MM/AAAA": `${mo}/${y}`,
  };
  for (const [fmt, out] of Object.entries(formats)) if (ph.includes(fmt)) return out;
  return d ? `${y}-${mo}-${d}` : `${mo}/${y}`;
}

/** Keep only digits/decimal for number inputs ("$25/h" -> "25"). */
export function formatNumber(v: string): string {
  return v.replace(/[^\d.]/g, "");
}

/** Not interrupted by Stop: half a date is worse than finishing it (under a second). */
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the box shows now. Segment boxes ("MM") keep their number in aria-valuenow. */
export function shownValue(el: HTMLInputElement | HTMLTextAreaElement): string {
  if (el.value.trim()) return el.value.trim();
  for (const v of [el.getAttribute("aria-valuenow"), el.getAttribute("aria-valuetext")]) if (v && /\d/.test(v)) return v.trim();
  // Segment boxes may only change the "YYYY" text drawn on top of them.
  if (el.getAttribute("role") === "spinbutton" || el.getClientRects().length === 0 || el.getBoundingClientRect().width < 2) {
    const cover = el.parentElement?.innerText.trim() ?? "";
    if (/^\d{1,4}$/.test(cover)) return cover;
  }
  return "";
}

const digits = (s: string) => s.replace(/\D/g, "");
const loose = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Whether the box kept the value (allowing the site's own formatting: "(514) 555-0123", "05"→"5"). */
export function kept(el: HTMLInputElement | HTMLTextAreaElement, wanted: string): boolean {
  const shown = shownValue(el);
  if (!shown) return false;
  if (loose(shown) === loose(wanted)) return true;
  // A year must come back as the same 4 digits ("09" typed into a year box turns into 2009).
  const year = /^(19|20)\d{2}$/;
  if (year.test(wanted) || year.test(shown)) return shown === wanted;
  if (/^-?\d+(\.\d+)?$/.test(shown) && /^-?\d+(\.\d+)?$/.test(wanted)) return Number(shown) === Number(wanted);
  const d = digits(wanted);
  if (d && d.length === wanted.replace(/[^a-z0-9]/gi, "").length) {
    return digits(shown) === d || (/^\d+$/.test(shown) && Number(shown) === Number(d));
  }
  return false;
}

/**
 * Type text one key at a time, for boxes that only react to key presses
 * (date segments, masked inputs). If the page handles a key itself, we don't
 * also add the character.
 */
export async function typeText(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  const set = (v: string) => (setter ? setter.call(el, v) : (el.value = v));
  el.focus({ preventScroll: true });
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  // Clear first: select all + Backspace for key-driven boxes, empty value for the rest.
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", code: "Backspace", bubbles: true, cancelable: true }));
  set("");
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
  for (const ch of text) {
    const opts = { key: ch, code: /\d/.test(ch) ? `Digit${ch}` : ch === "/" ? "Slash" : "", bubbles: true, cancelable: true };
    const notHandled = el.dispatchEvent(new KeyboardEvent("keydown", opts));
    el.dispatchEvent(new KeyboardEvent("keypress", opts));
    if (notHandled && document.activeElement === el) {
      set(el.value + ch);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
    }
    el.dispatchEvent(new KeyboardEvent("keyup", opts));
    await wait(15);
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("blur"));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

/**
 * Fill a text box and make sure it stuck: set the value; if the page undid it,
 * type it; for dates, also try digits only (masks add the "/" themselves).
 * Returns false, with the box emptied again, when nothing worked.
 */
export function fillAndCheck(el: HTMLInputElement | HTMLTextAreaElement, value: string, isDate: boolean): Promise<boolean> {
  return tidyIfStopped(
    () => tryToFill(el, value, isDate),
    () => {
      if (!kept(el, value)) setNativeValue(el, ""); // half-typed: the next fill would take it for an answer
    },
  );
}

async function tryToFill(el: HTMLInputElement | HTMLTextAreaElement, value: string, isDate: boolean): Promise<boolean> {
  const keyDriven = el.getAttribute("role") === "spinbutton";
  if (!keyDriven) {
    setNativeValue(el, value);
    if (kept(el, value)) return true;
    await wait(40); // some pages put their own value back a moment later
    if (kept(el, value)) return true;
  }
  const attempts = isDate && digits(value) !== value ? [value, digits(value)] : [value];
  for (const text of attempts) {
    await typeText(el, text);
    // Date boxes may reformat a moment after leaving them (two-digit years, padding).
    await wait(keyDriven || isDate ? 250 : 60);
    if (kept(el, value)) return true;
  }
  setNativeValue(el, "");
  return false;
}

/** Each box's number as shown, e.g. ["09", "2026"] ("" where nothing is shown). */
export function segmentValues(segments: HTMLInputElement[]): string[] {
  return segments.map((s) => {
    const v = shownValue(s);
    if (/\d/.test(v)) return v;
    const sibling = s.nextElementSibling?.textContent?.trim() ?? ""; // number drawn beside the box
    return /^\d{1,4}$/.test(sibling) ? sibling : "";
  });
}

const sameNumber = (shown: string, wanted: string) =>
  /^\d{4}$/.test(wanted) || /^\d{4}$/.test(shown) ? shown === wanted : shown !== "" && Number(shown) === Number(wanted);

/**
 * Fill a date split into boxes (MM / YYYY) the way a person does: click the
 * first box and type, moving to the next box after each part. Keys go to
 * whichever box the page has focused. Nothing is set all at once and nothing
 * relies on Backspace: a full box would push extra digits into the next one
 * (that's how a month "09" once ended up as the year 2009).
 */
export async function fillDateParts(segments: HTMLInputElement[], values: string[]): Promise<boolean> {
  for (let i = 0; i < segments.length; i++) {
    const box = segments[i];
    if (document.activeElement !== box) {
      box.focus({ preventScroll: true });
      box.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
    for (const ch of values[i]) {
      const target = segments.includes(document.activeElement as HTMLInputElement) ? (document.activeElement as HTMLInputElement) : box;
      const opts = { key: ch, code: `Digit${ch}`, bubbles: true, cancelable: true };
      const notHandled = target.dispatchEvent(new KeyboardEvent("keydown", opts));
      target.dispatchEvent(new KeyboardEvent("keypress", opts));
      if (notHandled) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter ? setter.call(target, target.value + ch) : (target.value += ch);
        target.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
      }
      target.dispatchEvent(new KeyboardEvent("keyup", opts));
      await pause(30);
    }
  }
  const last = document.activeElement as HTMLElement | null;
  last?.dispatchEvent(new Event("change", { bubbles: true }));
  last?.blur();
  await pause(300); // two-digit years and padding settle after leaving
  const shown = segmentValues(segments);
  return shown.every((v, i) => sameNumber(v, values[i]));
}
