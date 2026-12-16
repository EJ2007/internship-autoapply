import type { Field } from "./scan";
import { RULES, type Answer, type Rule, type RuleContext } from "./rules";
import { normalize } from "./text";

export type Section = "education" | "experience" | null;

const HEADING = "h1, h2, h3, h4, h5, h6, legend, [role='heading']";

/**
 * Which part of the form a field sits in, from the nearest heading above it.
 * Education / work-experience blocks repeat per entry and need their own logic.
 */
export function sectionOf(el: HTMLElement): Section {
  let node: HTMLElement | null = el.parentElement;
  for (let depth = 0; node && depth < 10; depth++, node = node.parentElement) {
    const headings = Array.from(node.querySelectorAll<HTMLElement>(HEADING)).filter(
      (h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const nearest = headings[headings.length - 1];
    if (!nearest) continue;
    const t = normalize(nearest.innerText ?? "");
    if (/\b(experience|employment|work history|emplois?|professional history)\b/.test(t)) return "experience";
    if (/\b(education|academic|school|etudes|formation)\b/.test(t)) return "education";
    return null; // nearest heading is about something else
  }
  return null;
}

export interface Match {
  rule: Rule;
  answer: Answer;
  /** strong = label/aria/placeholder/autocomplete; weak = nearby text or name/id. */
  strength: "strong" | "weak";
  question: string;
}

export type MatchResult = Match | { unmatched: true; reason: string };

export function matchField(field: Field, ctx: RuleContext): MatchResult {
  const section = sectionOf(field.el);
  if (section === "experience") return { unmatched: true, reason: "Work experience isn’t filled yet" };
  const rules = section === "education" ? RULES.filter((r) => r.section === "education") : RULES.filter((r) => !r.sectionOnly);

  // 1. autocomplete attribute is the most reliable signal.
  const ac = (field.el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/).pop() ?? "";
  if (ac && ac !== "on" && ac !== "off") {
    const rule = rules.find((r) => r.autocomplete?.includes(ac));
    if (rule) return { rule, answer: rule.answer(ctx, ac), strength: "strong", question: ac };
  }

  // 2. question texts, strongest first.
  for (const t of field.texts) {
    const q = normalize(t.text);
    if (!q) continue;
    const rule = rules.find((r) => r.match.test(q) && !(r.exclude && r.exclude.test(q)));
    if (rule) return { rule, answer: rule.answer(ctx, q), strength: t.strength, question: q };
  }
  return { unmatched: true, reason: "Unrecognized question" };
}
