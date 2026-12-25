import { comboOffers, comboValue, fillCombobox, fillTags } from "./combobox";
import { choicesOf, chooseOption, isPlaceholder } from "./choose";
import { OTHER_JOB, planJobs } from "./experience";
import { describeLogic } from "../../shared/logic";
import { CONSENT, isAgreement } from "./agreement";
import { answerOf, findSaved, isLearnable, learnKey, LEARNED_RULE, SEPARATOR } from "./learn";
import { fillAndCheck, fillDateParts, formatDate, formatNumber, segmentValues, shownValue } from "./fill";
import type { Highlighter } from "./highlight";
import { headingOf, matchField, sectionOf, type Match } from "./match";
import { get, withoutBlankEntries } from "./profile";
import { datePart, displayLabel, elementDatePart, segmentPart } from "./question";
import { websites, type RuleContext } from "./rules";
import { isVisible, scanFields, type Field } from "./scan";
import { checkStopped, wait } from "./stop";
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
  /** The marked element. */
  target: HTMLElement;
}

/** A field whose answer the user is expected to give, watched so it can be remembered. */
export interface Learnable {
  field: Field;
  key: string;
  label: string;
  /** What we put there ourselves, if anything: only a different answer is saved. */
  ours: string;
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
  learnable: Learnable[];
  /** How many fields were answered from saved answers. */
  learnedUsed: number;
}

type Outcome = Omit<ReportItem, "label">;

const MAX_PASSES = 7;
const SETTLE_MS = 500;
const CHOICE_PAUSE_MS = 150;

function currentValue(f: Field): string {
  if (f.group) return f.group.some((r) => r.checked) ? "checked" : "";
  if (f.el instanceof HTMLSelectElement) {
    const o = f.el.selectedOptions[0];
    return !o || isPlaceholder(o.text, o.value) ? "" : o.text;
  }
  if (f.kind === "combobox") return comboValue(f.el);
  if (f.segments) {
    const shown = segmentValues(f.segments);
    return shown.some(Boolean) ? shown.join("/") : "";
  }
  return shownValue(f.el as HTMLInputElement);
}

/**
 * Tracks which entry of a repeated section (schools, languages) each box is for.
 * Seeing a block's first question ("School", "Language") again means a new block.
 */
class EntryBlocks {
  index = 0;
  /** How many blocks the form has, as far as we've seen. */
  count = 0;
  private seen = new Set<string>();

  constructor(private starters: string[]) {}

  enter(ruleId: string, el: HTMLElement) {
    // Numbered entries ("Education 2", "Language 1", as on Workday) say which entry a box is in.
    const numbered = /\b(\d{1,2})$/.exec(normalize(headingOf(el)));
    if (numbered && Number(numbered[1]) >= 1) {
      const index = Number(numbered[1]) - 1;
      if (index !== this.index) this.seen.clear();
      this.index = index;
      if (this.starters.includes(ruleId)) this.seen.add(ruleId);
    } else if (this.starters.includes(ruleId)) {
      if (this.seen.has(ruleId)) {
        this.index++;
        this.seen.clear();
      }
      this.seen.add(ruleId);
    }
    this.count = Math.max(this.count, this.index + 1);
  }
}

/** Education entries; optional ones (a DEC) are used only if the site offers that degree. */
class EducationBlocks extends EntryBlocks {
  /** usableCache lives for the whole fill: deciding needs a look in the degree list, done once. */
  constructor(private ctx: RuleContext, private fields: Field[], private usableCache: Map<number, boolean>) {
    super(["school", "degree", "program"]);
  }

  /** Optional entries (a Quebec DEC) need a matching option in the site's degree dropdown. */
  async usable(index: number): Promise<boolean> {
    return (await this.offered(index)) === true;
  }

  /** null: the degree list couldn't be read yet (not remembered, so the next pass looks again). */
  async offered(index: number): Promise<boolean | null> {
    let ok = this.usableCache.get(index);
    if (ok === undefined) {
      const found = await this.check(index);
      if (found === null) return null;
      this.usableCache.set(index, (ok = found));
    }
    return ok;
  }

  private async check(index: number): Promise<boolean | null> {
    const entry = get(this.ctx.profile, `education.${index}`);
    if (!entry || typeof entry !== "object") return false;
    if (get(this.ctx.profile, `education.${index}.optional`) !== true) return true;
    const degree = this.fields.find((f) => (f.kind === "select" || f.kind === "combobox") && sectionOf(f.el) === "education" && ruleOf(f, this.ctx) === "degree");
    if (!degree) return true;
    // The same answer the entry's own degree box will get, so both agree on what counts.
    const m = matchField(degree, { ...this.ctx, eduIndex: index });
    if ("unmatched" in m || !("value" in m.answer)) return false;
    return degree.kind === "combobox" ? comboOffers(degree.el, m.answer) : !!chooseOption(choicesOf(degree), m.answer);
  }
}

function ruleOf(f: Field, ctx: RuleContext): string | null {
  const m = matchField(f, ctx);
  return "unmatched" in m ? null : m.rule.id;
}

/** A value is already there: keep it, but point out choices that disagree with the profile. */
/** What each box of a split date should hold, from an ISO date ("2026-09" -> ["09", "2026"]). */
function partValues(f: Field, iso: string): { values: string[]; noDay: boolean } | null {
  const d = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(iso);
  if (!d || !f.segments) return null;
  let noDay = false;
  const values = f.segments.map((s) => {
    const part = segmentPart(s);
    if (part === "year") return d[1];
    if (part === "day") return (noDay = !d[3]), d[3] ?? "01";
    return d[2];
  });
  return { values, noDay };
}

function reviewExisting(f: Field, m: Match | null): Outcome {
  // A split date that's already filled but differs from the profile (e.g. a wrong 2009).
  if (f.kind === "dateparts" && m && "value" in m.answer) {
    const want = partValues(f, m.answer.value);
    const shown = segmentValues(f.segments!);
    if (want && shown.some((v, i) => v && Number(v) !== Number(want.values[i]))) {
      return { status: "uncertain", ruleId: m.rule.id, reason: `Already set to ${shown.join("/")}, your profile says ${want.values.join("/")}` };
    }
  }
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
    if (m && m.strength === "strong" && "value" in m.answer && m.answer.value === "No" && m.answer.strict) {
      return { status: "skipped", reason: "Left unticked: your profile says no", ruleId };
    }
    // Tick "I am 18 or older" style boxes only when the answer is a clear yes.
    if (!m || m.strength !== "strong" || !("value" in m.answer) || m.answer.value !== "Yes" || m.answer.unsure || /\b(not|no)\b/.test(q)) {
      return skip("Checkbox left for you");
    }
    f.group![0].click();
    return { status: "filled", ruleId, value: "checked" };
  }
  if (!m) return f.kind === "checkboxes" ? skip(unmatchedReason) : needs(unmatchedReason);

  if (ruleId === "learned" && "value" in m.answer && f.kind === "checkboxes") {
    const wanted = m.answer.value.split(SEPARATOR);
    const hits = wanted.map((w) => chooseOption(choicesOf(f), { value: w, strict: true }));
    if (hits.some((h) => !h?.sure)) return needs("Your saved answer isn't offered here");
    for (const h of hits) h!.choice.pick();
    return { status: "uncertain", ruleId, value: m.answer.value, reason: m.answer.unsure };
  }

  const a = m.answer;
  if ("needsUser" in a) return needs(a.reason);
  if ("blank" in a) return skip(a.reason);

  let value = a.value;
  let check = a.unsure ?? (m.strength === "weak" ? "Guessed from nearby text, please check" : undefined);

  if (f.kind === "dateparts") {
    const want = partValues(f, value);
    if (!want) return needs("Please pick this date");
    if (!(await fillDateParts(f.segments!, want.values))) return needs("The box didn't take the date: please check it");
    value = want.values.join("/");
    if (want.noDay) check ??= "Your profile has no exact day, used the 1st";
  } else if (f.kind === "combobox" && a.list && f.el instanceof HTMLInputElement) {
    const { missing } = await fillTags(f.el, a.list);
    if (missing.length === a.list.length) return needs("The box didn't take your skills: please add them");
    value = a.list.filter((x) => !missing.includes(x)).join(", ");
    if (missing.length) check = `Couldn't add ${missing.join(", ")}: please add ${missing.length > 1 ? "them" : "it"}`;
  } else if (f.kind === "combobox") {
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
      // A box of a split date goes by its own markings first; a lone box by its label.
      const part = f.kind === "text" ? (segmentPart(f.el) ?? datePart(f.texts) ?? elementDatePart(f.el)) : null;
      if (iso && part) {
        value = part === "month" ? iso[2] : part === "year" ? iso[1] : (iso[3]?.slice(1) ?? "01");
        if (part === "day" && !iso[3]) check ??= "Your profile has no exact day, used the 1st";
      } else value = formatDate(value, input);
      if (iso && !iso[3] && /\d{4}\D\d{2}\D\d{2}|\d{2}\D\d{2}\D\d{4}/.test(value)) check ??= "Your profile has no exact day, used the 1st";
    }
    if (input instanceof HTMLInputElement && input.type === "number") value = formatNumber(value);
    if (input.maxLength > 0 && value.length > input.maxLength) {
      if (f.kind !== "textarea") return needs(`Longer than the ${input.maxLength} characters allowed`);
      const cut = value.slice(0, input.maxLength);
      value = cut.slice(0, cut.lastIndexOf(". ") + 1) || cut.slice(0, cut.lastIndexOf(" "));
      check = `Shortened to fit ${input.maxLength} characters, please check`;
    }
    const isDate = a.kind === "date" || f.kind === "date";
    if (!(await fillAndCheck(input, value, isDate))) {
      return needs(isDate ? "The box didn't take the date: please pick it" : "The box didn't take the answer: please type it");
    }
  }
  return check ? { status: "uncertain", reason: check, ruleId, value } : { status: "filled", ruleId, value };
}

export const ADD_BUTTON = {
  education: /^add( an| another)? (education|school|degree)( entry)?$/,
  experience: /^add( an?| another| more| new)? ((work|professional|employment) )?(experience|job|employment|position|employer|history)( history| entry)?$/,
  languages: /^add( an?| another| more| new)? (spoken )?languages?( skills?| entry)?$/,
  websites: /^add( an?| another| more| new)? (web ?sites?|links?|urls?)( entry)?$/,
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
export async function fillPage(context: RuleContext, hl: Highlighter): Promise<FillReport> {
  const ctx = { ...context, profile: withoutBlankEntries(context.profile) };
  hl.clear();
  /** What we did to each field, so later passes don't mistake our values for existing ones. */
  const done = new Map<string, Outcome>();
  let results: { field: Field; outcome: Outcome; inJobBlock: boolean }[] = [];
  const spoken = get(ctx.profile, "spokenLanguages");
  const languageCount = Array.isArray(spoken) ? spoken.length : 0;
  let openedLanguages = false;
  /** How many language blocks there were when we last pressed "Add". */
  let langBlocksAtAdd = -1;
  let openedWebsites = false;
  /** How many website blocks there were when we last pressed "Add". */
  let webBlocksAtAdd = -1;
  let addedEducation = false;
  let educationTries = 0;
  let openedEducation = false;
  const usableCache = new Map<number, boolean>();
  let quiet = 0;
  let maxPasses = MAX_PASSES;
  /** How many job blocks there were when we last pressed "Add". */
  let jobBlocksAtAdd = -1;

  for (let pass = 0; pass < maxPasses; pass++) {
    const fields = scanFields();
    const blocks = new EducationBlocks(ctx, fields, usableCache);
    const langBlocks = new EntryBlocks(["langName"]);
    let sawLanguages = false;
    const webBlocks = new EntryBlocks(["website"]);
    let sawWebsites = false;
    // A page with its own LinkedIn box gets LinkedIn there, not again under Websites.
    const linkedInElsewhere = fields.some((f) => sectionOf(f.el) !== "websites" && ruleOf(f, ctx) === "linkedin");
    const links = websites({ ...ctx, linkedInElsewhere });
    const jobs = planJobs(fields, ctx, currentValue);
    let changed = false;
    let sawDegree = false;
    let sawEducation = false;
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
      checkStopped();
      const inEducation = sectionOf(field.el) === "education";
      if (inEducation) sawEducation = true;
      let m = matchField(field, ctx);
      let extraBlock = false;
      if (inEducation && !("unmatched" in m)) {
        blocks.enter(m.rule.id, field.el);
        if (m.rule.id === "degree") sawDegree = true;
        if (blocks.index > 0) {
          extraBlock = !(await blocks.usable(blocks.index));
          m = matchField(field, { ...ctx, eduIndex: blocks.index });
        }
      }
      const inLanguages = sectionOf(field.el) === "languages";
      if (inLanguages) sawLanguages = true;
      if (inLanguages && !("unmatched" in m) && m.rule.section === "languages") {
        langBlocks.enter(m.rule.id, field.el);
        extraBlock = langBlocks.index >= languageCount;
        m = matchField(field, { ...ctx, langIndex: langBlocks.index });
      }
      const inWebsites = sectionOf(field.el) === "websites";
      if (inWebsites) sawWebsites = true;
      if (inWebsites && !("unmatched" in m) && m.rule.section === "websites") {
        webBlocks.enter(m.rule.id, field.el);
        extraBlock = webBlocks.index >= links.length;
        m = matchField(field, { ...ctx, webIndex: webBlocks.index, linkedInElsewhere });
      }
      const job = jobs.jobOf.get(field);
      if (job !== undefined && job !== OTHER_JOB) {
        extraBlock = !get(ctx.profile, `experience.${job}`);
        m = matchField(field, { ...ctx, jobIndex: job });
      }
      // Saved answers (extra feature) fill only what the rules couldn't answer or only guessed.
      const key = job === undefined ? learnKey(field) : null;
      const unsure = "unmatched" in m || "needsUser" in m.answer || m.strength === "weak" || ("value" in m.answer && !!m.answer.unsure);
      const saved = ctx.learned && key && unsure && isLearnable(field, "unmatched" in m ? undefined : m.rule.id, false) ? findSaved(ctx.learned, key) : null;
      if (saved && key) {
        const reason = `Your saved answer for ${describeLogic(saved)}: please check`;
        m = { rule: LEARNED_RULE, answer: { value: saved.answer, strict: true, unsure: reason }, strength: "strong", question: key };
      }
      if (!("unmatched" in m) && isAgreement(field, m.rule.id, m.answer)) {
        m = { unmatched: true, reason: "Signatures and agreements are left for you", section: sectionOf(field.el) };
      }
      const match = "unmatched" in m || job === OTHER_JOB ? null : m;

      const doneKey = keyOf(field);
      const before = done.get(doneKey);
      const hasValue = currentValue(field) !== "";
      let outcome: Outcome;
      // A tag box (skills) may already hold some items, e.g. from the résumé: add the rest.
      const tagBox = field.kind === "combobox" && !!match && "value" in match.answer && !!match.answer.list;
      if (tagBox && before) {
        outcome = before;
      } else if (tagBox) {
        outcome = await fillField(field, match, "");
        if (outcome.value !== undefined) changed = true;
      } else if (hasValue) {
        outcome = before?.value !== undefined ? before : reviewExisting(field, match);
      } else if (extraBlock) {
        const reason = inLanguages ? "No more languages in your profile" : inWebsites ? "No more links in your profile" : job === undefined ? "No matching school entry" : "No more jobs in your profile";
        outcome = { status: field.required ? "needs-user" : "skipped", reason };
      } else if (job === OTHER_JOB) {
        outcome = { status: field.required ? "needs-user" : "skipped", reason: "This job isn't in your profile" };
      } else if (
        before && before.value === undefined && before.status === "needs-user" &&
        (field.kind === "combobox" || /^The box didn't take/.test(before.reason ?? ""))
      ) {
        outcome = before; // already tried and the box refused: trying again won't help (and is slow)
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
      done.set(doneKey, outcome);
      // Per-entry answers (a job, a language) aren't offered for saving.
      const perEntry = !("unmatched" in m) && (m.rule.section === "languages" || m.rule.section === "websites");
      results.push({ field, outcome, inJobBlock: job !== undefined || ((inLanguages || inWebsites) && perEntry) });
    }

    // Education that starts as just an "Add" button (Workday): open the first entry.
    if (!changed && !openedEducation && !sawEducation && get(ctx.profile, "education.0")) {
      openedEducation = true;
      const add = addButton("education");
      if (add) {
        add.click();
        maxPasses += 3; // the new entry still has to be filled (and maybe a second one added)
        changed = true;
      }
    }
    // The second school, once the first entry is there (after filling it, nothing left to do).
    if (!changed && !addedEducation && sawDegree && blocks.index === 0 && get(ctx.profile, "education.1")) {
      const add = addButton("education");
      const offered = add ? await blocks.offered(1) : false;
      // Couldn't read the degree list yet (still loading): look again next pass, a few times.
      if (offered === null && educationTries++ < 3) {
        maxPasses++;
        changed = true; // keep going: this isn't the end of the fill
      } else addedEducation = true;
      if (add && offered) {
        add.click();
        maxPasses += 3;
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
    // Languages: open the first entry if there's only an "Add" button, then one more per language.
    if (!changed && languageCount && !openedLanguages && !sawLanguages) {
      openedLanguages = true;
      const add = addButton("languages");
      if (add) {
        add.click();
        maxPasses += 2;
        changed = true;
      }
    }
    if (!changed && sawLanguages && langBlocks.count && langBlocks.count < languageCount && langBlocks.count > langBlocksAtAdd) {
      const add = addButton("languages");
      if (add) {
        langBlocksAtAdd = langBlocks.count;
        maxPasses += 3;
        add.click();
        changed = true;
      }
    }
    // Websites: open the first entry if there's only an "Add" button, then one more per link.
    if (!changed && links.length && !openedWebsites && !sawWebsites) {
      openedWebsites = true;
      const add = addButton("websites");
      if (add) {
        add.click();
        maxPasses += 2;
        changed = true;
      }
    }
    if (!changed && sawWebsites && webBlocks.count && webBlocks.count < links.length && webBlocks.count > webBlocksAtAdd) {
      const add = addButton("websites");
      if (add) {
        webBlocksAtAdd = webBlocks.count;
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

  const report: FillReport = { total: 0, filled: 0, uncertain: 0, needsUser: 0, items: [], attention: [], learnable: [], learnedUsed: 0 };
  for (const { field, outcome, inJobBlock } of results) {
    const { status } = outcome;
    if (outcome.ruleId === "learned" && outcome.value !== undefined && status !== "already-filled") report.learnedUsed++;
    const key = learnKey(field);
    // Optional "select all that apply" groups are skipped rather than red, but worth remembering too.
    const open = status === "needs-user" || status === "uncertain" || (status === "skipped" && field.kind === "checkboxes" && !outcome.ruleId);
    if (open && key && isLearnable(field, outcome.ruleId, inJobBlock)) {
      report.learnable.push({ field, key, label: displayLabel(field.texts), ours: status === "uncertain" ? answerOf(field) : "" });
    }
    report.items.push({ label: displayLabel(field.texts), ...outcome });
    if (status === "skipped") continue;
    report.total++;
    if (status === "needs-user") report.needsUser++;
    else report.filled++;
    if (status === "uncertain") report.uncertain++;
    if (status === "already-filled") continue;
    hl.mark(field.box ?? field.el, status, {
      answered: field.kind === "combobox" ? () => comboValue(field.el) !== "" : undefined,
      options: field.kind === "radio" || field.kind === "checkboxes" ? field.group : undefined,
    });
    if (status !== "filled") {
      report.attention.push({ label: displayLabel(field.texts), status, reason: outcome.reason ?? "", target: field.box ?? field.el });
    }
  }
  return report;
}
