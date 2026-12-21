import { asksAboutPerson, isPersonHeading, PEOPLE_RULES } from "./people";
import { dateGroupText } from "./question";
import type { Field } from "./scan";
import { RULES, type Answer, type Rule, type RuleContext } from "./rules";
import { normalize } from "./text";

export type Section = "education" | "experience" | "languages" | "websites" | null;

const HEADING = "h1, h2, h3, h4, h5, h6, legend, [role='heading']";

/** Headings inside a block that don't start a new topic: "From", "End date", "2". */
export const EXPERIENCE_HEADING = /^(job|position|employer) \d+$|\b(experience|employment|work history|emplois?|professional history)\b/;
export const EDUCATION_HEADING = /\b(education|academic|school|etudes|formation)\b/;
/** "Languages", "Language 2", "Langues": spoken languages, never "Programming languages". */
export const LANGUAGES_HEADING = /^((spoken )?languages?( skills| spoken)?|langues?( parlees)?|competences linguistiques)( \d+)?$/;
/** "Websites", "Websites 2", "Links": one link per entry. Not "Social Network URLs". */
export const WEBSITES_HEADING = /^((personal |other )?(web ?sites?|links|urls?)|sites? web|liens)( \d+)?$/;
/** Labels of a date's parts, not headings of a section ("From", "To (Actual or Expected)"). */
export const MINOR_HEADING = /^(from|to)( (date|month|year|actual|or|expected|anticipated|present|current))*$|^(dates?|start( date)?|end( date)?|(entry )?\d+)$/;
export const QUESTION_HEADING = /\?\s*\*?\s*$|^(do|did|have|has|are|is|how|what|which|why|can|will)\b|\byears of\b/i;

/** The text of the nearest heading above a field. */
export function headingOf(el: HTMLElement): string {
  let node: HTMLElement | null = el.parentElement;
  // Workday nests some boxes 10+ levels below their entry's heading ("Education 2").
  for (let depth = 0; node && depth < 20; depth++, node = node.parentElement) {
    const headings = Array.from(node.querySelectorAll<HTMLElement>(HEADING)).filter(
      (h) =>
        h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING &&
        // A legend only speaks for the fields inside its own fieldset.
        (h.tagName !== "LEGEND" || h.parentElement?.contains(el)) &&
        !MINOR_HEADING.test(normalize(h.innerText ?? "")),
    );
    const nearest = headings[headings.length - 1];
    if (nearest) return (nearest.innerText ?? "").trim();
  }
  return "";
}

/**
 * Which part of the form a field sits in, from the nearest heading above it.
 * Education / work-experience blocks repeat per entry and need their own logic.
 */
export function sectionOf(el: HTMLElement): Section {
  const heading = headingOf(el);
  const t = normalize(heading);
  if (QUESTION_HEADING.test(heading)) return null;
  if (EXPERIENCE_HEADING.test(t)) return "experience";
  if (EDUCATION_HEADING.test(t)) return "education";
  if (LANGUAGES_HEADING.test(t)) return "languages";
  if (WEBSITES_HEADING.test(t)) return "websites";
  return null; // the nearest heading is about something else
}

export interface Match {
  rule: Rule;
  answer: Answer;
  /** strong = label/aria/placeholder/autocomplete; weak = nearby text or name/id. */
  strength: "strong" | "weak";
  question: string;
}

export type MatchResult = Match | { unmatched: true; reason: string; section: Section };

/** General questions that also show up under a "Work experience" heading. */
const ALSO_IN_EXPERIENCE = new Set(["workedHere", "linkedin", "github"]);

export function matchField(field: Field, ctx: RuleContext): MatchResult {
  const section = sectionOf(field.el);
  const rules = RULES.filter((r) =>
    section === "experience"
      ? r.section === "experience" || ALSO_IN_EXPERIENCE.has(r.id)
      : section === "education" || section === "languages"
        ? r.section === section || (section === "languages" && r.id === "spokenLanguages")
        : section === "websites"
          ? r.section === "websites" || !r.sectionOnly // a "LinkedIn" box under "Links" is still LinkedIn
          : !r.sectionOnly,
  );

  // 0. someone else's details: an advisor, reference, emergency contact…
  const heading = normalize(headingOf(field.el));
  const under = isPersonHeading(heading) ? `${heading} ` : "";
  for (const t of field.texts) {
    const own = normalize(t.text);
    if (!own || (t.strength === "weak" && own.length > 60)) continue;
    const q = asksAboutPerson(own) ? own : under + own;
    const rule = (under || asksAboutPerson(own)) && PEOPLE_RULES.find((r) => r.match.test(q));
    if (rule) return { rule, answer: rule.answer(ctx, q), strength: t.strength, question: q };
  }

  // 1. autocomplete attribute is the most reliable signal.
  const ac = (field.el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/).pop() ?? "";
  if (ac && ac !== "on" && ac !== "off") {
    const rule = rules.find((r) => r.autocomplete?.includes(ac));
    if (rule) return { rule, answer: rule.answer(ctx, ac), strength: "strong", question: ac };
  }

  // 2. question texts, strongest first. A bare "Month" borrows its group's "From".
  const dateGroup = section && dateGroupText(field.el, field.texts);
  for (const t of dateGroup ? [dateGroup, ...field.texts] : field.texts) {
    const q = normalize(t.text);
    if (!q) continue;
    const rule = rules.find((r) => r.match.test(q) && !(r.exclude && r.exclude.test(q)));
    if (rule) return { rule, answer: rule.answer(ctx, q), strength: t.strength, question: q };
  }
  return { unmatched: true, reason: "Unrecognized question", section };
}
