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
