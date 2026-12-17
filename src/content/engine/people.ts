import { str } from "./profile";
import type { Answer, Rule, RuleContext } from "./rules";

/**
 * Questions about someone other than the applicant. Checked before every other
 * rule, so "Co-op advisor email" never gets the applicant's own email.
 */
export const ADVISOR = /\bco ?op\b.*\b(advis[eo]r|coordinator|conseill\w+)\b|\b(advis[eo]r|coordinator|conseill\w+)\b.*\bco ?op\b/;
export const PERSON =
  /\b(advis[eo]r|coordinator|supervisor|manager|references?|referee|referr(er|al|ed by)|who referred|emergency contact|next of kin|parent|guardian|spouse)\b/;
export const DETAIL = /\b(name|e ?mail|courriel|phone|telephone|mobile|contact|address)\b/;

const needsUser = (reason: string): Answer => ({ needsUser: true, reason });

function advisorAnswer(ctx: RuleContext, q: string): Answer {
  if (/^(do|does|did|have|has|is|are|may|can|should|will)\b/.test(q)) return needsUser("Question about your co-op advisor");
  if (/phone|telephone|mobile|\btitle\b|department|address(?<!e ?mail address)/.test(q)) return needsUser("Not in your profile");
  const name = str(ctx.profile, "coopAdvisor.name");
  const email = str(ctx.profile, "coopAdvisor.email");
  const wantsEmail = /e ?mail|courriel/.test(q);
  const wantsBoth = /contact/.test(q) || (wantsEmail && /\bname\b|\bnom\b/.test(q));
  let value: string | undefined;
  if (wantsBoth) value = name && email ? `${name}, ${email}` : undefined;
  else if (wantsEmail) value = email;
  else if (/first name|given name/.test(q)) value = name?.split(" ")[0];
  else if (/last name|family name|surname/.test(q)) value = name?.split(" ").slice(1).join(" ");
  else value = name;
  if (!value) return needsUser("No co-op advisor in your profile");
  return /coordinator/.test(q) && !/advis/.test(q) ? { value, unsure: "Asks for a coordinator, used your co-op advisor" } : { value };
}

export const PEOPLE_RULES: Rule[] = [
  { id: "coopAdvisor", match: ADVISOR, answer: advisorAnswer },
  { id: "otherPerson", match: PERSON, answer: () => needsUser("About someone else: left for you") },
];

/** Whether the text asks for another person's details (not just mentions one). */
export function asksAboutPerson(q: string): boolean {
  return ADVISOR.test(q) || (PERSON.test(q) && DETAIL.test(q));
}

/** Whether a section heading says the fields below belong to someone else. */
export function isPersonHeading(t: string): boolean {
  return t.split(" ").length <= 6 && (ADVISOR.test(t) || /\b(advis[eo]r|supervisor|emergency contact|next of kin|guardian)\b|^(professional )?references?( \d+)?$/.test(t));
}
