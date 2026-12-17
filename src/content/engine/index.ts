import { comboOffers, comboValue, fillCombobox } from "./combobox";
import { choicesOf, chooseOption, isPlaceholder } from "./choose";
import { OTHER_JOB, planJobs } from "./experience";
import { formatDate, formatNumber, setNativeValue } from "./fill";
import type { Highlighter } from "./highlight";
import { matchField, sectionOf, type Match } from "./match";
import { get, variants } from "./profile";
import { datePart, displayLabel } from "./question";
import type { RuleContext } from "./rules";
import { isVisible, scanFields, type Field } from "./scan";
import { normalize } from "./text";

export type ItemStatus = "filled" | "uncertain" | "needs-user" | "already-filled" | "skipped";

export interface ReportItem {
  label: string;
  status: ItemStatus;
  reason?: string;
  ruleId?: string;
  value?: string;
}

export interface AttentionItem {
  label: string;
  status: "needs-user" | "uncertain";
  reason: string;
  /** The outlined element. */
  target: HTMLElement;
}

export interface FillReport {
  /** Fields counted in "Filled X of Y" (excludes optional fields deliberately left blank). */
  total: number;
  filled: number;
  uncertain: number;
  needsUser: number;
  items: ReportItem[];
  /** Fields for the user to look at, in page order. */
  attention: AttentionItem[];
}

type Outcome = Omit<ReportItem, "label">;

const MAX_PASSES = 7;
const SETTLE_MS = 500;
const CHOICE_PAUSE_MS = 150;
/** Agreements are the user's to make, never ours. */
const CONSENT = /\b(agree|consent|certify|acknowledge|accept|confirm|attest|declare|terms|privacy|subscribe|newsletter|alerts?)\b/;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function currentValue(f: Field): string {
  if (f.group) return f.group.some((r) => r.checked) ? "checked" : "";
  if (f.el instanceof HTMLSelectElement) {
    const o = f.el.selectedOptions[0];
    return !o || isPlaceholder(o.text, o.value) ? "" : o.text;
  }
  if (f.kind === "combobox") return comboValue(f.el);
  return (f.el as HTMLInputElement).value?.trim() ?? "";
}

/**
 * Tracks which education entry each block of the form is for. Seeing "School"
 * (or degree / program) a second time means a new block has started.
 */
class EducationBlocks {
  index = 0;
  private usableCache = new Map<number, boolean>();
  private seen = new Set<string>();

  constructor(private ctx: RuleContext, private fields: Field[]) {}

  enter(ruleId: string) {
    if (!["school", "degree", "program"].includes(ruleId)) return;
    if (this.seen.has(ruleId)) {
      this.index++;
      this.seen.clear();
    }
    this.seen.add(ruleId);
  }

  /** Optional entries (a Quebec DEC) need a matching option in the site's degree dropdown. */
  async usable(index: number): Promise<boolean> {
    let ok = this.usableCache.get(index);
    if (ok === undefined) this.usableCache.set(index, (ok = await this.check(index)));
    return ok;
  }

  private async check(index: number): Promise<boolean> {
    const entry = get(this.ctx.profile, `education.${index}`);
    if (!entry || typeof entry !== "object") return false;
    if (get(this.ctx.profile, `education.${index}.optional`) !== true) return true;
    const degree = this.fields.find((f) => (f.kind === "select" || f.kind === "combobox") && sectionOf(f.el) === "education" && ruleOf(f, this.ctx) === "degree");
    if (!degree) return true;
    const [value, ...options] = variants(this.ctx.profile, `education.${index}.degree`);
    if (!value) return false;
    return degree.kind === "combobox" ? comboOffers(degree.el, { value, options }) : !!chooseOption(choicesOf(degree), { value, options });
  }
}

function ruleOf(f: Field, ctx: RuleContext): string | null {
  const m = matchField(f, ctx);
  return "unmatched" in m ? null : m.rule.id;
}

/** A value is already there: keep it, but point out choices that disagree with the profile. */
function reviewExisting(f: Field, m: Match | null): Outcome {
  if (m && "value" in m.answer && (f.kind === "select" || f.kind === "radio")) {
    const choices = choicesOf(f);
    const ours = chooseOption(choices, m.answer);
    const theirs = choices.find((c) => c.selected);
    // Only when ours is an exact fit: a rough match is no reason to doubt the site.
    if (ours?.sure && theirs && !ours.choice.selected) {
      return { status: "uncertain", ruleId: m.rule.id, reason: `Already set to "${theirs.text.trim()}", your answer is "${ours.choice.text.trim()}"` };
    }
    if (m.rule.id === "hearAboutUs" && theirs && !ours?.choice.selected) {
      return { status: "uncertain", ruleId: m.rule.id, reason: `The site chose "${theirs.text.trim()}", you picked "${m.answer.value}"` };
    }
  }
  if (m?.rule.id === "hearAboutUs" && "value" in m.answer && f.kind === "combobox") {
    const theirs = comboValue(f.el);
    const fine = [m.answer.value, ...(m.answer.fallbacks ?? [])].some((v) => normalize(theirs).includes(normalize(v)));
    if (!fine) return { status: "uncertain", ruleId: m.rule.id, reason: `The site chose "${theirs}", you picked "${m.answer.value}"` };
  }
  return { status: "already-filled", ruleId: m?.rule.id };
}

/** Decide and fill one field. */
async function fillField(f: Field, m: Match | null, unmatchedReason: string): Promise<Outcome> {
  const ruleId = m?.rule.id;
  const needs = (reason: string): Outcome => ({ status: "needs-user", reason, ruleId });
  const skip = (reason: string): Outcome => (f.required ? needs(reason) : { status: "skipped", reason, ruleId });

  if (f.kind === "checkbox") {
    const q = normalize(f.texts.map((t) => t.text).join(" "));
    if (CONSENT.test(q)) return skip("Agreements are left for you");
    // Tick "I am 18 or older" style boxes only when the answer is a clear yes.
    if (!m || m.strength !== "strong" || !("value" in m.answer) || m.answer.value !== "Yes" || m.answer.unsure || /\b(not|no)\b/.test(q)) {
      return skip("Checkbox left for you");
    }
    f.group![0].click();
    return { status: "filled", ruleId, value: "checked" };
  }
  if (!m) return f.kind === "checkboxes" ? skip(unmatchedReason) : needs(unmatchedReason);

  const a = m.answer;
  if ("needsUser" in a) return needs(a.reason);
  if ("blank" in a) return skip(a.reason);

  let value = a.value;
  let check = a.unsure ?? (m.strength === "weak" ? "Guessed from nearby text, please check" : undefined);

  if (f.kind === "combobox") {
    const r = await fillCombobox(f.el, a);
    if ("failed" in r) return needs(r.failed);
    value = r.value;
    if (!r.sure) check = `Closest option to "${a.value}", please check`;
  } else if (f.kind === "select" || f.group) {
    if (f.el instanceof HTMLSelectElement && f.el.multiple) return needs("Pick one or more yourself");
    const hit = chooseOption(choicesOf(f), a);
    if (!hit) return needs(`No option clearly matches "${a.value}"`);
    hit.choice.pick();
    value = hit.choice.text.trim();
    if (!hit.sure) check = `Closest option to "${a.value}", please check`;
  } else {
    const input = f.el as HTMLInputElement | HTMLTextAreaElement;
    if (a.kind === "date" || f.kind === "date") {
      const iso = /^(\d{4})-(\d{2})(-\d{2})?$/.exec(value);
      const part = f.kind === "text" ? datePart(f.texts) : null;
      if (iso && part) value = part === "month" ? iso[2] : iso[1];
      else value = formatDate(value, input);
      if (iso && !iso[3] && /\d{4}\D\d{2}\D\d{2}|\d{2}\D\d{2}\D\d{4}/.test(value)) check ??= "Your profile has no exact day, used the 1st";
    }
    if (input instanceof HTMLInputElement && input.type === "number") value = formatNumber(value);
    if (input.maxLength > 0 && value.length > input.maxLength) {
      if (f.kind !== "textarea") return needs(`Longer than the ${input.maxLength} characters allowed`);
      const cut = value.slice(0, input.maxLength);
      value = cut.slice(0, cut.lastIndexOf(". ") + 1) || cut.slice(0, cut.lastIndexOf(" "));
      check = `Shortened to fit ${input.maxLength} characters, please check`;
    }
    setNativeValue(input, value);
  }
  return check ? { status: "uncertain", reason: check, ruleId, value } : { status: "filled", ruleId, value };
}

const ADD_BUTTON = {
  education: /^add( an| another)? (education|school|degree)( entry)?$/,
  experience: /^add( an?| another| more| new)? ((work|professional|employment) )?(experience|job|employment|position|employer|history)( history| entry)?$/,
};

/** The "Add another education / job" button, if the form has one. */
function addButton(section: keyof typeof ADD_BUTTON): HTMLElement | null {
  // Something is open on top of the form (often the entry we just added): finish that first.
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>("[role='dialog'], dialog[open]")).filter(isVisible);
  const buttons = Array.from(document.querySelectorAll<HTMLElement>("button, [role='button'], input[type=button]"));
  return (
    buttons.find((b) => {
      if (!isVisible(b) || (b as HTMLButtonElement).disabled) return false;
      if (b instanceof HTMLButtonElement && b.type === "submit" && b.form) return false; // could submit the form
      if (dialogs.some((d) => !d.contains(b))) return false;
      const t = normalize(b.innerText || (b as HTMLInputElement).value || b.getAttribute("aria-label") || "");
      if (ADD_BUTTON[section].test(t)) return true;
      return /^add( another| more)?$/.test(t) && sectionOf(b) === section;
    }) ?? null
  );
}

/**
 * Fill every recognized field on the page. Never overwrites existing values.
 * Works in passes, because one answer can reveal or reload other fields
 * (Country -> Province, "Social Media" -> "Which one?").
 */
export async function fillPage(ctx: RuleContext, hl: Highlighter): Promise<FillReport> {
  hl.clear();
  /** What we did to each field, so later passes don't mistake our values for existing ones. */
  const done = new Map<string, Outcome>();
  let results: { field: Field; outcome: Outcome }[] = [];
  let addedEducation = false;
  let quiet = 0;
  let maxPasses = MAX_PASSES;
  /** How many job blocks there were when we last pressed "Add". */
  let jobBlocksAtAdd = -1;

  for (let pass = 0; pass < maxPasses; pass++) {
    const fields = scanFields();
    const blocks = new EducationBlocks(ctx, fields);
    const jobs = planJobs(fields, ctx, currentValue);
    let changed = false;
    let sawDegree = false;
    results = [];
    // Sites may redraw a field after it's filled, so identify fields by content, not by element.
    const counts = new Map<string, number>();
    const keyOf = (f: Field) => {
      const base = [f.kind, f.group ? f.group[0].name : f.el.id || f.el.getAttribute("name"), f.el.id ? "" : displayLabel(f.texts)].join("|");
      const n = counts.get(base) ?? 0;
      counts.set(base, n + 1);
      return `${base}|${n}`;
    };

    for (const field of fields) {
      const inEducation = sectionOf(field.el) === "education";
      let m = matchField(field, ctx);
      let extraBlock = false;
      if (inEducation && !("unmatched" in m)) {
        blocks.enter(m.rule.id);
        if (m.rule.id === "degree") sawDegree = true;
        if (blocks.index > 0) {
          extraBlock = !(await blocks.usable(blocks.index));
          m = matchField(field, { ...ctx, eduIndex: blocks.index });
        }
      }
      const job = jobs.jobOf.get(field);
      if (job !== undefined && job !== OTHER_JOB) {
        extraBlock = !get(ctx.profile, `experience.${job}`);
        m = matchField(field, { ...ctx, jobIndex: job });
      }
      const match = "unmatched" in m || job === OTHER_JOB ? null : m;

      const key = keyOf(field);
      const before = done.get(key);
      const hasValue = currentValue(field) !== "";
      let outcome: Outcome;
      if (hasValue) {
        outcome = before?.value !== undefined ? before : reviewExisting(field, match);
      } else if (extraBlock) {
        outcome = { status: field.required ? "needs-user" : "skipped", reason: job === undefined ? "No matching school entry" : "No more jobs in your profile" };
      } else if (job === OTHER_JOB) {
        outcome = { status: field.required ? "needs-user" : "skipped", reason: "This job isn't in your profile" };
      } else if (before?.value !== undefined && pass > 1) {
        outcome = { status: "needs-user", reason: "The site didn't keep the value", ruleId: before.ruleId };
      } else {
        outcome = await fillField(field, match, "unmatched" in m ? m.reason : "");
        if (outcome.value !== undefined) {
          changed = true;
          // Changing several choices in the same instant makes some sites lose one of them.
          if (field.kind === "select" || field.kind === "combobox" || field.group) await wait(CHOICE_PAUSE_MS);
        }
      }
      done.set(key, outcome);
      results.push({ field, outcome });
    }

    if (!changed && !addedEducation && sawDegree && blocks.index === 0) {
      addedEducation = true;
      const add = addButton("education");
      if (add && (await blocks.usable(1))) {
        add.click();
        changed = true;
      }
    }
    // One job at a time; stop if the last press didn't produce a new block.
    if (!changed && jobs.next !== null && jobs.blocks > jobBlocksAtAdd) {
      const add = addButton("experience");
      if (add) {
        jobBlocksAtAdd = jobs.blocks;
        maxPasses += 3;
        add.click();
        changed = true;
      }
    }
    // Options of a newly revealed dropdown can load late: look once more before stopping.
    quiet = changed ? 0 : quiet + 1;
    if (quiet > 1 || (quiet && pass === 0)) break;
    await wait(changed ? SETTLE_MS : SETTLE_MS * 2);
  }

  const report: FillReport = { total: 0, filled: 0, uncertain: 0, needsUser: 0, items: [], attention: [] };
  for (const { field, outcome } of results) {
    const { status } = outcome;
    report.items.push({ label: displayLabel(field.texts), ...outcome });
    if (status === "skipped") continue;
    report.total++;
    if (status === "needs-user") report.needsUser++;
    else report.filled++;
    if (status === "uncertain") report.uncertain++;
    if (status === "already-filled") continue;
    hl.mark(field.box ?? field.el, status, field.kind === "combobox" ? () => comboValue(field.el) !== "" : undefined);
    if (status !== "filled") {
      report.attention.push({ label: displayLabel(field.texts), status, reason: outcome.reason ?? "", target: field.box ?? field.el });
    }
  }
  return report;
}
