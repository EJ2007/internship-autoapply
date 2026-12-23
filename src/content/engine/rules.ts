import type { FoundVia, LearnedAnswer, Profile } from "../../shared/types";
import { ASK_PER_APPLICATION, get, str, USE_JOB_LOCATION, variants } from "./profile";
import { normalize } from "./text";
import { isFluent, languageLevel, type LanguageLevel, type LanguageSkill } from "../../shared/languages";

export interface RuleContext {
  profile: Profile;
  foundVia: FoundVia;
  /** Which education entry the current form block is for (0 = main school). */
  eduIndex?: number;
  /** Which job the current work experience block is for. */
  jobIndex?: number;
  /** Which spoken language the current Languages block is for. */
  langIndex?: number;
  /** Which link the current Websites block is for. */
  webIndex?: number;
  /** The page has its own LinkedIn box, so LinkedIn isn't repeated under Websites. */
  linkedInElsewhere?: boolean;
  /** Extra feature: answers the user saved on earlier forms. Leave out to turn it off. */
  learned?: LearnedAnswer[];
}

/**
 * What a rule decided for a field:
 *  - { value }           fill this
 *  - { blank, reason }   intentionally leave empty (highlighted only if required)
 *  - { needsUser, reason } can't answer; highlight for the user
 */
export type Answer =
  | {
      value: string;
      kind?: "date" | "number";
      /** Other accepted spellings, for dropdowns and choices. */
      options?: string[];
      /** Groups of accepted options, best first: a later group counts only if no earlier one is offered. */
      ranked?: string[][];
      /** What to type into a searchable dropdown ("Software Eng"). */
      search?: string;
      /** Acceptable but approximate options: filled yellow. */
      fallbacks?: string[];
      /** Only accept options that equal or start with the answer (yes/no, personal questions). */
      strict?: boolean;
      /** Fill, but ask the user to check. */
      unsure?: string;
      /** Several answers (skills): a tag box gets each one; a text box gets them comma-separated. */
      list?: string[];
    }
  | { blank: true; reason: string }
  | { needsUser: true; reason: string };

export interface Rule {
  id: string;
  /** Education and work experience sections use only the rules marked for them. */
  section?: "education" | "experience" | "languages" | "websites";
  /** Only applies inside its section (e.g. a bare "Start date" under Education). */
  sectionOnly?: boolean;
  /** Patterns tested against normalized question text. */
  match: RegExp;
  /** If any of these match, the rule doesn't apply. */
  exclude?: RegExp;
  /** HTML autocomplete tokens that identify this field with certainty. */
  autocomplete?: string[];
  answer: (ctx: RuleContext, question: string) => Answer;
}

/** Profile value -> Answer, treating missing values as "needs you". */
function fromProfile(ctx: RuleContext, path: string, what: string): Answer {
  const v = str(ctx.profile, path);
  if (v === undefined) return { needsUser: true, reason: `No ${what} in your profile` };
  if (v === "") return { blank: true, reason: `${what} left blank in your profile` };
  const fallbacks = get(ctx.profile, `${path}.fallbacks`);
  return {
    value: v,
    options: variants(ctx.profile, path).slice(1),
    search: str(ctx.profile, `${path}.search`),
    fallbacks: Array.isArray(fallbacks) ? fallbacks.map(String) : undefined,
  };
}

/** Yes/No answer from a profile value such as "Yes, anywhere in Canada". */
function yesNo(ctx: RuleContext, path: string, what: string): Answer {
  const v = normalize(str(ctx.profile, path) ?? "");
  const word = /^(yes|no)\b/.exec(v)?.[1];
  if (word) return { value: word === "yes" ? "Yes" : "No", options: word === "yes" ? ["Oui"] : ["Non"], strict: true };
  return personal(ctx, path, what);
}

/** Self-identification: match options strictly, never by a loose mention. */
function personal(ctx: RuleContext, path: string, what: string): Answer {
  const a = fromProfile(ctx, path, what);
  return "value" in a ? { ...a, strict: true } : a;
}

const job = (c: RuleContext) => `experience.${c.jobIndex ?? 0}`;

const isCisgender = (ctx: RuleContext) => /^cis/.test(normalize(str(ctx.profile, "eeo.genderIdentity") ?? ""));

/** Gender, also accepting "Cisgender man" or plain "Cisgender" when the profile says so. */
function genderAnswer(ctx: RuleContext): Answer {
  const a = personal(ctx, "eeo.gender", "gender");
  if (!("value" in a) || !isCisgender(ctx)) return a;
  const words = variants(ctx.profile, "eeo.gender").filter((w) => w.length > 1);
  const combined = words.flatMap((w) => [`Cisgender ${w}`, `Cis ${w}`, `${w} (cisgender)`]);
  return { ...a, options: [...(a.options ?? []), ...combined, "Cisgender"] };
}

const askUser = (reason: string): Answer => ({ needsUser: true, reason });

export const US = /\b(united states|usa|u s a?|us)\b/;
export const ELSEWHERE = /\b(united kingdom|uk|europe|european|eu|australia|india|france|germany|mexico|singapore)\b/;

/** "Are you authorized to work…", including the "…without sponsorship" wording. */
function workAuthorization(ctx: RuleContext, q: string): Answer {
  if (/\b(not|unable|restrictions?|limitations?)\b/.test(q)) return askUser("Please read this one carefully");
  if (ELSEWHERE.test(q) || (US.test(q) && /canada/.test(q))) return askUser("Asks about another country");
  const auth = yesNo(ctx, US.test(q) ? "workAuthorization.authorizedUS" : "workAuthorization.authorizedCanada", "work authorization");
  if (/sponsor/.test(q)) {
    if (!/without/.test(q) || US.test(q)) return askUser("Asks two things at once");
    const sponsor = yesNo(ctx, "workAuthorization.requiresSponsorship", "sponsorship answer");
    return "value" in auth && auth.value === "Yes" && "value" in sponsor && sponsor.value === "No"
      ? auth
      : askUser("Work authorization without sponsorship");
  }
  return auth;
}

/** Immigration status -> the wordings used in status dropdowns. */
function immigrationStatus(ctx: RuleContext): Answer {
  const a = personal(ctx, "workAuthorization.status", "immigration status");
  if (!("value" in a)) return a;
  const v = normalize(a.value);
  if (/study permit/.test(v)) return { ...a, options: ["Study permit", "Student permit", "Student visa", "International student"] };
  if (/permanent resident/.test(v)) return { ...a, options: ["Permanent resident"] };
  if (/citizen/.test(v)) return { ...a, options: ["Canadian citizen", "Citizen"] };
  return a;
}

/** "Have you worked for RBC?": sure only when the question is clearly about this employer. */
function workedHere(ctx: RuleContext, q: string): Answer {
  const jobs = get(ctx.profile, "experience");
  const page = `${q} ${normalize(document.title)} ${normalize(location.hostname)}`;
  for (const j of Array.isArray(jobs) ? jobs : []) {
    const company = typeof j === "object" && j && !Array.isArray(j) ? normalize(String(j.company ?? "")) : "";
    if (company && page.includes(company.split(" ")[0])) return askUser("This employer may be in your work history");
  }
  const a = yesNo(ctx, "misc.previouslyWorkedHere", "previous employment answer");
  if (!("value" in a)) return a;
  const host = normalize(location.hostname).split(" ").filter((w) => w.length > 2 && !/^(www|com|jobs|careers?|apply)$/.test(w));
  const aboutThem = /\b(here|us|our|this (company|organi[sz]ation|employer))\b/.test(q) || host.some((w) => q.split(" ").includes(w));
  return aboutThem ? a : { ...a, unsure: "Assumed this asks about the company you're applying to" };
}

/** City answers also accept "Montreal, Quebec, Canada" style options. */
function cityAnswer(ctx: RuleContext, path: string, what: string): Answer {
  const a = fromProfile(ctx, path, what);
  if (!("value" in a)) return a;
  const cities = [a.value, ...(a.options ?? [])].map((c) => c.split(",")[0].trim());
  const places = cities.flatMap((c) => variants(ctx.profile, "address.province").map((p) => `${c}, ${p}`));
  return { ...a, options: [...(a.options ?? []), ...places], search: cities[0] };
}

export const FOUND_VIA_FALLBACKS: Record<FoundVia, string[]> = {
  LinkedIn: ["Social Media", "Social Network", "Job Board", "Online Job Board", "Job Site", "Internet"],
  Indeed: ["Job Board", "Online Job Board", "Job Site", "Job Posting", "Internet"],
  Jobright: ["Job Board", "Online Job Board", "Job Site", "Job Posting", "Internet"],
  Other: [],
};

/** A Quebec college diploma, and what to pick for it, best first. */
const QUEBEC_DEC = /^dec\b|\bcegep\b|diploma of college studies|diplome d etudes collegiales/;
const DEC_OPTIONS = [
  ["DEC", "CEGEP", "Diploma of College Studies", "Diplôme d'études collégiales"],
  ["Associate's Degree", "Associate Degree", "Associates Degree"],
  ["College Diploma"],
];

/** Programming languages are never spoken languages. */
const PROGRAMMING = /programming|coding|\bcode\b|software|computer|technical|framework|scripting|langages? de programmation/;

const edu = (c: RuleContext) => `education.${c.eduIndex ?? 0}`;

/**
 * Ordered: the first matching rule wins, so specific rules come before general
 * ones ("preferred name" before "first name", "email address" before "address").
 */
export const RULES: Rule[] = [
  // ---- identity ----
  { id: "email", match: /\be ?mail\b|\bcourriel\b|adresse electronique/, autocomplete: ["email"],
    answer: (c) => fromProfile(c, "personal.email", "email") },
  { id: "prefix", match: /^(name )?prefix$|salutation|^title$|^civilite$|courtesy title/,
    answer: (c) => personal(c, "personal.prefix", "prefix") },
  { id: "preferredName", match: /preferred (first )?name|nickname|nom prefere|prenom usuel|goes by/,
    answer: (c) => fromProfile(c, "personal.preferredName", "preferred name") },
  { id: "pronouns", match: /pronoun/,
    answer: (c) => fromProfile(c, "personal.pronouns", "pronouns") },
  { id: "middleName", match: /middle (name|initial)/, autocomplete: ["additional-name"],
    answer: () => ({ blank: true, reason: "No middle name" }) },
  { id: "firstName", match: /first name|given name|forename|\bprenom\b|^first$/, exclude: /last|family/,
    autocomplete: ["given-name"], answer: (c) => fromProfile(c, "personal.firstName", "first name") },
  { id: "lastName", match: /last name|family name|surname|nom de famille|^nom$|^last$/,
    autocomplete: ["family-name"], answer: (c) => fromProfile(c, "personal.lastName", "last name") },
  { id: "fullName", match: /^(your |full |legal |applicant )?name$|full name|legal name|nom complet/,
    autocomplete: ["name"], answer: (c) => {
      const f = str(c.profile, "personal.firstName"), l = str(c.profile, "personal.lastName");
      return f && l ? { value: `${f} ${l}` } : { needsUser: true, reason: "Name missing from profile" };
    } },

  // ---- phone ----
  { id: "phoneCountryCode", match: /country code|country phone code|dialing code|calling code|indicatif/, autocomplete: ["tel-country-code"],
    answer: (c) => {
      const a = fromProfile(c, "personal.phoneCountryCode", "phone country code");
      // "+1" is shared by several countries, so dropdowns also match on the country name.
      return "value" in a ? { ...a, options: variants(c.profile, "address.country") } : a;
    } },
  { id: "phoneType", match: /phone (device )?type|type of phone|device type/,
    answer: (c) => {
      const a = fromProfile(c, "personal.phoneType", "phone type");
      return "value" in a && a.value === "Mobile" ? { ...a, options: ["Cell", "Cellular", "Cell phone"] } : a;
    } },
  { id: "phoneExtension", match: /\bextension\b|\bext\b/, autocomplete: ["tel-extension"],
    answer: () => ({ blank: true, reason: "No phone extension" }) },
  { id: "phone", match: /phone|mobile|\bcell\b|telephone|\btel\b/, exclude: /\btype\b|device/,
    autocomplete: ["tel", "tel-national"], answer: (c) => fromProfile(c, "personal.phone", "phone") },

  // ---- address ----
  { id: "addressLine2", match: /address line 2|address 2|\bapt\b|apartment|suite|\bunit\b|appartement/,
    autocomplete: ["address-line2"], answer: (c) => fromProfile(c, "address.unit", "unit / apartment") },
  { id: "postalCode", match: /postal|\bpost ?code\b|\bzip\b|\bzip ?code\b|code postal/, autocomplete: ["postal-code"],
    answer: (c) => fromProfile(c, "address.postalCode", "postal code") },
  { id: "street", match: /address line 1|address 1|street|^address$|home address|mailing address|residential address|\badresse\b|^(current )?address/,
    exclude: /e ?mail|line 2|\bweb\b|\burl\b|\bip\b/, autocomplete: ["street-address", "address-line1"],
    answer: (c) => fromProfile(c, "address.street", "street address") },
  { id: "preferredLocation", match: /preferred (work |job |office )?location|location preference|which (office|location|city)|preferred city/,
    answer: (c) => str(c.profile, "availability.preferredLocations") === USE_JOB_LOCATION
      ? { needsUser: true, reason: "Use the job's location" }
      : fromProfile(c, "availability.preferredLocations", "preferred location") },
  { id: "currentLocation", match: /current (location|city)|where are you (currently )?(located|based)|^location$|city of residence/,
    answer: (c) => cityAnswer(c, "address.currentMetroArea", "current location") },
  { id: "city", match: /\bcity\b|\btown\b|\bville\b|municipality/, autocomplete: ["address-level2"],
    answer: (c) => cityAnswer(c, "address.city", "city") },
  { id: "province", match: /province|\bstate\b|\bregion\b|territory/, exclude: /united states|statement/,
    autocomplete: ["address-level1"], answer: (c) => fromProfile(c, "address.province", "province") },
  // ---- work authorization (before citizenship / country, which also match these questions) ----
  { id: "immigrationStatus", match: /(citizenship|immigration|residency|work authori[sz]ation) status|status in canada/, exclude: /^(are|do|will) you/,
    answer: immigrationStatus },
  { id: "workAuthorization", match: /authori[sz]ed to (legally )?work|legally (entitled|authori[sz]ed|able|eligible|permitted|allowed)|eligible to (legally )?work|eligib\w+ to work|right to work|entitled to work/,
    answer: workAuthorization },
  { id: "sponsorship", match: /sponsor/,
    answer: (c, q) => US.test(q) || ELSEWHERE.test(q) || /without|\bnot\b/.test(q)
      ? askUser("Sponsorship question with unusual wording")
      : yesNo(c, "workAuthorization.requiresSponsorship", "sponsorship answer") },
  { id: "citizenOrPR", match: /^(are|do) you .*(citizen|permanent resident)/,
    answer: (c, q) => {
      if (US.test(q) || ELSEWHERE.test(q) || /permit|visa|protected|refugee|\bnot\b/.test(q)) return askUser("Please read this one carefully");
      const either = yesNo(c, "workAuthorization.canadianCitizenOrPR", "citizen / PR answer");
      if (/citizen/.test(q) && /permanent resident/.test(q)) return either;
      // Asks about only one of the two: "No" to both settles it, "Yes" doesn't say which.
      return "value" in either && either.value === "No" ? either : askUser("Citizen or permanent resident: please pick");
    } },
  { id: "citizenship", match: /citizenship|nationality|citoyennete|nationalite/,
    answer: (c) => fromProfile(c, "workAuthorization.citizenship", "citizenship") },
  { id: "country", match: /\bcountry\b|\bpays\b/, exclude: /citizenship|authori[sz]ed|code/,
    autocomplete: ["country", "country-name"], answer: (c) => fromProfile(c, "address.country", "country") },

  // ---- links ----
  { id: "linkedin", match: /linked ?in/, answer: (c) => fromProfile(c, "links.linkedin", "LinkedIn URL") },
  { id: "github", match: /git ?hub/, answer: (c) => fromProfile(c, "links.github", "GitHub URL") },
  // Other social accounts: filled from links.<name> if there, otherwise left blank (red only if required).
  { id: "socialOther", match: /^(twitter|x( twitter)?|facebook|instagram|tiktok|threads|mastodon|bluesky)( (url|profile|handle|account|username))?$/,
    answer: (c, q) => {
      const first = q.split(" ")[0];
      const name = first === "x" ? "twitter" : first;
      const url = str(c.profile, `links.${name}`);
      return url ? { value: url } : { blank: true, reason: "Not in your profile" };
    } },
  // One link per block of a "Websites" section (Workday "Websites 1": URL).
  { id: "website", section: "websites", sectionOnly: true, match: /\burl\b|web ?site|web address|\blink\b|adresse (web|url)|lien/,
    answer: (c) => {
      const url = websites(c)[c.webIndex ?? 0];
      return url ? { value: url } : { needsUser: true, reason: "No more links in your profile" };
    } },
  { id: "portfolio", match: /portfolio|personal (web ?)?site|\bwebsite\b|web site|\bblog\b|other (url|link)|site web/,
    autocomplete: ["url"], answer: (c) => fromProfile(c, "links.portfolio", "portfolio URL") },

  // ---- education (first / main entry) ----
  { id: "eduStart", section: "education", sectionOnly: true, match: /start (date|month|year)|^from\b|date from/,
    answer: (c) => dateAnswer(c, `${edu(c)}.startDate`, "school start date") },
  { id: "eduEnd", section: "education", sectionOnly: true, match: /end (date|month|year)|^to\b|date to\b/,
    answer: (c) => dateAnswer(c, `${edu(c)}.endDate`, "school end date") },
  { id: "coop", section: "education", exclude: /^(which|what|how|when)\b|\bnot\b|letter|completed|previous/,
    match: /(enrol\w*|registered|participat\w*|student) .*co ?op|co ?op (program|student)|(part of|required (by|for|as)|requirement (of|for)|mandatory) .*(co ?op|program|curriculum|degree|studies)|required work term/,
    answer: (c, q) => {
      const v = get(c.profile, `education.0.${/part of|requir|mandatory/.test(q) ? "coopWorkTermRequired" : "coop"}`);
      return typeof v === "boolean" ? { value: v ? "Yes" : "No", options: [v ? "Oui" : "Non"], strict: true } : askUser("Co-op question: not in your profile");
    } },
  { id: "gradDate", section: "education", match: /graduation|expected grad|date of graduation|completion date|date de fin d etudes/,
    answer: (c) => dateAnswer(c, `${edu(c)}.endDate`, "graduation date") },
  { id: "yearOfStudy", section: "education", match: /year of study|current year|academic (year|standing)|year in (school|program)|annee d etudes/,
    answer: (c) => fromProfile(c, `${edu(c)}.currentYearOfStudy`, "year of study") },
  { id: "gpa", section: "education", match: /\bgpa\b|grade point|cumulative average|\bcgpa\b|moyenne/,
    answer: (c) => fromProfile(c, `${edu(c)}.gpa`, "GPA") },
  // A degree in progress isn't the highest one completed: don't overstate it.
  { id: "highestDegree", section: "education", match: /(highest|completed|obtained|attained|earned).*(degree|education|diploma)|(degree|education|diploma).*(completed|obtained|attained|earned)/,
    answer: () => askUser("Highest vs. completed degree: please pick") },
  { id: "degree", section: "education", match: /\bdegree\b|diplome|level of education|education level/,
    answer: (c) => {
      const a = fromProfile(c, `${edu(c)}.degree`, "degree");
      if ("value" in a && [a.value, ...(a.options ?? [])].some((v) => QUEBEC_DEC.test(normalize(v)))) return { ...a, ranked: DEC_OPTIONS };
      return "value" in a && /^bachelor/i.test(a.value) ? { ...a, options: [...(a.options ?? []), "Bachelors", "Bachelors Degree", "Bachelor Degree", "Bachelor"] } : a;
    } },
  { id: "program", section: "education", match: /\bmajor\b|\bprogram\b|field of study|discipline|area of study|specialization|concentration|programme|domaine d etudes/,
    exclude: /co ?op program/, answer: (c) => fromProfile(c, `${edu(c)}.program`, "program") },
  { id: "school", section: "education", match: /school|university|institution|\bcollege\b|\becole\b|universite|etablissement/,
    exclude: /high school|graduat/, answer: (c) => fromProfile(c, `${edu(c)}.school`, "school") },

  // ---- work experience (one block per job) ----
  { id: "jobCurrent", section: "experience", sectionOnly: true, match: /(currently|still|presently) (work|employ)|(current|present) (job|position|role|employer)|poste actuel/,
    exclude: /title|name|company|salary|\bnot\b|contact/,
    answer: (c) => {
      const v = get(c.profile, `${job(c)}.current`);
      return typeof v === "boolean" ? { value: v ? "Yes" : "No", options: [v ? "Oui" : "Non"], strict: true } : askUser("Not in your profile");
    } },
  { id: "jobDescription", section: "experience", sectionOnly: true, match: /description|responsibilit|duties|accomplishment|achievement|\btaches\b/,
    answer: (c) => fromProfile(c, `${job(c)}.description`, "job description") },
  { id: "jobStart", section: "experience", sectionOnly: true, match: /start(ed)? ?(date|month|year)|^from\b|date from|from date|date de debut/, exclude: /salary/,
    answer: (c) => dateAnswer(c, `${job(c)}.startDate`, "job start date") },
  { id: "jobEnd", section: "experience", sectionOnly: true, match: /end(ed)? ?(date|month|year)|^to\b|date to\b|to date|date de fin/, exclude: /salary/,
    answer: (c) => get(c.profile, `${job(c)}.current`) === true ? { blank: true, reason: "You still work here" } : dateAnswer(c, `${job(c)}.endDate`, "job end date") },
  { id: "jobTitle", section: "experience", sectionOnly: true, match: /\btitle\b|^(position|role|poste)( held)?$|intitule du poste/, exclude: /supervisor|manager s|reference/,
    answer: (c) => fromProfile(c, `${job(c)}.title`, "job title") },
  { id: "jobLocation", section: "experience", sectionOnly: true, match: /\blocation\b|\bcity\b|\blieu\b|\bville\b/,
    answer: (c, q) => {
      const a = fromProfile(c, `${job(c)}.location`, "job location");
      return "value" in a && /\b(city|ville)\b/.test(q) && !/province|state/.test(q) ? { ...a, value: a.value.split(",")[0].trim() } : a;
    } },
  { id: "jobCompany", section: "experience", sectionOnly: true, match: /\bcompany\b|\bemployer\b|organi[sz]ation|entreprise|employeur/,
    exclude: /phone|address|website|\burl\b|contact|supervisor|industry|\btype\b|\bsize\b|province|country|postal|\bpost ?code\b|\bzip\b|\bzip ?code\b|\bwhy\b/,
    answer: (c) => fromProfile(c, `${job(c)}.company`, "employer") },

  // ---- availability & pay ----
  { id: "startAvailability", match: /(earliest|available|availability).*start|start date|when can you start|date available|disponibilite/,
    answer: (c) => dateAnswer(c, "availability.startDate", "start date") },
  { id: "endAvailability", match: /latest end|end date|available until|finish date/,
    answer: (c) => dateAnswer(c, "availability.endDate", "end date") },
  { id: "termLength", match: /(term|internship|co ?op|work term) (length|duration)|how many months|\bduration\b/,
    answer: (c) => {
      const m = get(c.profile, "availability.termLengthMonths");
      const n = typeof m === "object" && m !== null && !Array.isArray(m) ? m.preferred : m;
      return n ? { value: String(n), kind: "number", options: [`${n} months`, `${n} month`] } : { needsUser: true, reason: "No term length in profile" };
    } },
  { id: "salary", match: /salary|compensation|pay (rate|expectation)|hourly rate|\bwage\b|remuneration|salaire|desired pay/,
    answer: (c, q) => /year|annual|annuel|per annum/.test(q)
      ? { needsUser: true, reason: "Yearly salary: left for you" }
      : (() => {
          const h = str(c.profile, "compensation.expectedHourly");
          return h ? { value: h, kind: "number" as const } : { needsUser: true, reason: "No expected pay in profile" };
        })() },

  { id: "relocate", match: /relocat/, exclude: /assist|reimburs|expens|support|package/,
    answer: (c, q) => US.test(q) || ELSEWHERE.test(q) ? askUser("Relocation outside Canada") : yesNo(c, "availability.willingToRelocate", "relocation answer") },
  { id: "targetTerm", match: /which (work |co ?op |internship )?term|(co ?op|internship|work) (term|season)|what term/, exclude: /length|duration|how many|completed|previous/,
    answer: (c) => fromProfile(c, "availability.targetTerm", "work term") },

  // ---- self-identification ----
  { id: "transgender", match: /\b(are you|identify as|consider yourself)\b.*\btrans(gender)?\b/, exclude: /lgbt|cisgender|\bnot\b/,
    answer: (c) => isCisgender(c) ? { value: "No", options: ["Non"], strict: true } : askUser("Left for you") },
  { id: "gender", match: /\bgender\b|\bsex\b|\bgenre\b/, exclude: /transgender|orientation|same gender|at birth|lgbt/,
    answer: genderAnswer },
  { id: "hispanic", match: /hispanic|latino/, exclude: /ethnicity|\brace\b/,
    answer: (c) => yesNo(c, "eeo.hispanicOrLatino", "answer") },
  { id: "visibleMinority", match: /visible minorit|raciali[sz]ed|minorite visible/,
    answer: (c) => yesNo(c, "eeo.visibleMinority", "visible minority answer") },
  { id: "ethnicity", match: /ethnic|\brace\b|racial/,
    answer: (c) => personal(c, "eeo.ethnicity", "ethnicity") },
  { id: "indigenous", match: /indigenous|aboriginal|first nations|autochtone/,
    answer: (c) => yesNo(c, "eeo.indigenous", "Indigenous answer") },
  { id: "disability", match: /disabilit|\bhandicap/, exclude: /accommodat/,
    answer: (c) => yesNo(c, "eeo.disability", "disability answer") },
  { id: "veteran", match: /veteran/,
    answer: (c) => {
      const a = yesNo(c, "eeo.veteran", "veteran answer");
      return "value" in a ? { ...a, options: [...(a.options ?? []), ...variants(c.profile, "eeo.veteran").slice(1)] } : a;
    } },

  // After the rules above: a question listing several groups at once isn't only about this one.
  { id: "lgbtq", match: /lgbt/, exclude: /\b(ally|allies|network|resource|support|interested|join|not|women|minorit\w*|disabilit\w*)\b/,
    answer: (c) => {
      const a = yesNo(c, "eeo.lgbtq", "LGBTQ+ answer");
      return "value" in a && a.value === "No" ? { ...a, options: [...(a.options ?? []), "I do not identify", "I am not"] } : a;
    } },

  // ---- misc ----
  { id: "over18", match: /\b18\b.*(years|older|age|over)|(over|least|age of) 18\b/, exclude: /under|younger|18 months|hours/,
    answer: (c) => yesNo(c, "misc.over18", "18+ answer") },
  { id: "driversLicense", match: /driver s? ?licen[cs]e|driving licen[cs]e|permis de conduire/, exclude: /class|number|vehicle|\bcar\b|expir/,
    answer: (c) => yesNo(c, "misc.driversLicense", "driver's license answer") },
  { id: "workedHere", match: /(have you|previously|ever) .*(worked (for|at|here)|employed (by|at|here)|been an? employee)|former employee/,
    answer: workedHere },
  // Every skill in the profile (all categories), e.g. Workday's "Type to Add Skills".
  { id: "skills", match: /^(type to |click to )?(add |list |enter )?(your |any )?((technical|key|relevant|core|professional) )?skills( and (tools|technologies|competencies))?( \(.*\))?$|^competences( techniques)?$/,
    answer: (c) => {
      const list = allSkills(c.profile);
      return list.length ? { value: list.join(", "), list } : { needsUser: true, reason: "No skills in your profile" };
    } },
  { id: "hearAboutUs", match: /how did you (hear|find|learn)|where did you (hear|find|see|learn)|referral source|\bsource\b|comment avez vous/,
    answer: (c) => {
      const v = str(c.profile, "misc.hearAboutUs");
      if (v && v !== ASK_PER_APPLICATION) return { value: v };
      return c.foundVia === "Other" ? { needsUser: true, reason: "Found via: Other" } : { value: c.foundVia, fallbacks: FOUND_VIA_FALLBACKS[c.foundVia] };
    } },
  // Spoken languages only: questions about programming/coding languages are left alone.
  { id: "spokenLanguages", match: /languages? (spoken|you speak)|what languages|language skills|langues parlees/,
    exclude: PROGRAMMING,
    answer: (c) => {
      const langs = get(c.profile, "spokenLanguages");
      if (!Array.isArray(langs) || !langs.length) return { needsUser: true, reason: "No languages in profile" };
      return { value: langs.map(spokenLanguageText).filter(Boolean).join(", ") };
    } },

  // ---- one spoken language per block (Workday "Language 1": language, fluent?, levels) ----
  { id: "langFluent", section: "languages", sectionOnly: true, match: /fluent in (this|the) language|i am fluent|native (speaker|language)|mother tongue|first language|langue maternelle/, exclude: PROGRAMMING,
    answer: (c) => {
      const fluent = isFluent(get(c.profile, lang(c)));
      if (fluent === null) return { needsUser: true, reason: "Your profile doesn't say if you're fluent in this language" };
      return { value: fluent ? "Yes" : "No", options: fluent ? ["Oui"] : ["Non"], strict: true };
    } },
  { id: "langOverall", section: "languages", sectionOnly: true, match: /overall|general (level|proficiency)|global/, exclude: PROGRAMMING,
    answer: (c) => langLevel(c, "overall") },
  { id: "langReading", section: "languages", sectionOnly: true, match: /\bread(ing)?\b|comprehension|\blecture\b/, exclude: PROGRAMMING,
    answer: (c) => langLevel(c, "reading") },
  { id: "langSpeaking", section: "languages", sectionOnly: true, match: /\bspeak(ing)?\b|\bspoken\b|\boral\b|conversation|\bparle\b|expression orale/, exclude: PROGRAMMING,
    answer: (c) => langLevel(c, "speaking") },
  { id: "langWriting", section: "languages", sectionOnly: true, match: /\bwrit(e|ing|ten)\b|\becrit|redaction/, exclude: PROGRAMMING,
    answer: (c) => langLevel(c, "writing") },
  { id: "langLevel", section: "languages", sectionOnly: true, match: /proficien|fluency|\blevel\b|competenc|abilit|\bskill|niveau|maitrise|assessment/, exclude: PROGRAMMING,
    answer: (c) => langLevel(c, "overall") },
  { id: "langName", section: "languages", sectionOnly: true, match: /\blanguages?\b|\blangues?\b/, exclude: PROGRAMMING,
    answer: (c) => {
      const name = str(c.profile, `${lang(c)}.language`);
      if (!name) return { needsUser: true, reason: "No language for this entry in your profile" };
      return { value: name, options: LANGUAGE_ALIASES[normalize(name)] ?? [], strict: true };
    } },
];

/** Wording for a free-text "languages spoken" box, e.g. "French (Advanced)". */
const LEVEL_TEXT: Record<LanguageLevel, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced", native: "Fluent" };

/**
 * Links for a Websites section, each once: portfolio, GitHub, any other link, then LinkedIn
 * (left out when the page asks for LinkedIn in its own box).
 */
export function websites(c: Pick<RuleContext, "profile" | "linkedInElsewhere">): string[] {
  const links = get(c.profile, "links");
  const keys = links && typeof links === "object" ? Object.keys(links).filter((k) => !k.startsWith("_")) : [];
  const order = ["portfolio", "github", ...keys.filter((k) => !["portfolio", "github", "linkedin"].includes(k)), "linkedin"];
  const out: string[] = [];
  for (const k of order) {
    if (k === "linkedin" && c.linkedInElsewhere) continue;
    const url = str(c.profile, `links.${k}`)?.trim();
    if (url && /^(https?:\/\/|www\.)/i.test(url) && !out.some((u) => sameUrl(u, url))) out.push(url);
  }
  return out;
}
const sameUrl = (a: string, b: string) => {
  const bare = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  return bare(a) === bare(b);
};

const lang = (c: RuleContext) => `spokenLanguages.${c.langIndex ?? 0}`;

/** Other names sites use for a language ("Chinese" for Mandarin). */
const LANGUAGE_ALIASES: Record<string, string[]> = {
  mandarin: ["Chinese (Mandarin)", "Mandarin Chinese", "Chinese - Mandarin", "Chinese"],
  cantonese: ["Chinese (Cantonese)", "Cantonese Chinese", "Chinese - Cantonese", "Chinese"],
  chinese: ["Mandarin", "Chinese (Mandarin)", "Mandarin Chinese"],
  persian: ["Farsi"], farsi: ["Persian"],
  filipino: ["Tagalog"], tagalog: ["Filipino"],
  french: ["Français", "Francais"], english: ["Anglais"], spanish: ["Español", "Espagnol"],
};

/** How sites word each level: exact names first, close ones (filled yellow) as fallbacks. */
const LEVEL_OPTIONS: Record<LanguageLevel, { value: string; options: string[]; fallbacks: string[] }> = {
  native: { value: "Native", options: ["Fluent", "Native or Bilingual", "Native or bilingual proficiency", "Bilingual", "Native speaker", "Mother tongue", "Expert", "Langue maternelle", "Courant"], fallbacks: ["Full professional proficiency"] },
  advanced: { value: "Advanced", options: ["Proficient", "Professional working proficiency", "Full professional proficiency", "Very good", "Avancé", "Avance"], fallbacks: [] },
  intermediate: { value: "Intermediate", options: ["Conversational", "Limited working proficiency", "Working knowledge", "Good", "Moderate", "Intermédiaire", "Intermediaire"], fallbacks: [] },
  beginner: { value: "Beginner", options: ["Basic", "Elementary", "Elementary proficiency", "Novice", "Débutant", "Debutant", "Notions"], fallbacks: ["Classroom Study"] },
};

function langLevel(c: RuleContext, skill: LanguageSkill): Answer {
  const entry = get(c.profile, lang(c));
  const name = str(c.profile, `${lang(c)}.language`) ?? "this language";
  if (!entry) return { needsUser: true, reason: "No language for this entry in your profile" };
  const lv = languageLevel(entry, skill);
  if (!lv) return { needsUser: true, reason: `No ${skill} level for ${name} in your profile` };
  return { ...LEVEL_OPTIONS[lv], strict: true };
}

function spokenLanguageText(l: unknown): string {
  if (typeof l !== "object" || !l || Array.isArray(l)) return String(l ?? "");
  const name = String((l as { language?: unknown }).language ?? "").trim();
  const level = languageLevel(l as never, "overall");
  return name && level ? `${name} (${LEVEL_TEXT[level]})` : name;
}

/** Chrome's storage hands keys back alphabetically, so categories go in résumé order. */
const SKILL_ORDER = ["programmingLanguages", "languages", "frameworks", "libraries", "databasesAndTesting", "databases", "testing", "tools", "cloud", "engineering"];

/** All skills, category by category, without duplicates. Spoken languages aren't skills here. */
function allSkills(profile: Profile): string[] {
  const skills = get(profile, "skills");
  const rank = (k: string) => (SKILL_ORDER.includes(k) ? SKILL_ORDER.indexOf(k) : SKILL_ORDER.length);
  const lists = Array.isArray(skills)
    ? [skills]
    : skills && typeof skills === "object"
      ? Object.keys(skills).sort((a, b) => rank(a) - rank(b)).map((k) => (skills as Record<string, unknown>)[k])
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const s of Array.isArray(list) ? list : [list]) {
      const name = typeof s === "string" ? s.trim() : "";
      // Plain lowercase, not normalize(): "C", "C++" and "C#" are different skills.
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        out.push(name);
      }
    }
  }
  return out;
}

function dateAnswer(c: RuleContext, path: string, what: string): Answer {
  const a = fromProfile(c, path, what);
  return "value" in a ? { value: a.value, kind: "date" } : a;
}
