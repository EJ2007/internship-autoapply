// Writes docs/KEYWORDS.md: every phrase the extension recognizes, read straight
// from the rules, so the list can't drift from what the code really does.
//   npm run keywords           regenerate the file
//   npm run keywords -- --check  fail if the file is out of date (run by npm test)
import { build } from "vite";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "docs", "KEYWORDS.md");
const CHECK = process.argv.includes("--check");

// ---- load the engine's patterns (bundled to plain JS in a temp folder) ----
const tmp = await mkdtemp(join(tmpdir(), "autoapply-keywords-"));
const entries = ["rules", "people", "match", "learn", "scan", "choose", "index", "agreement"];
await build({
  configFile: false,
  logLevel: "silent",
  build: {
    outDir: tmp,
    emptyOutDir: true,
    minify: false,
    lib: {
      entry: Object.fromEntries(entries.map((e) => [e, join(ROOT, "src/content/engine", `${e}.ts`)])),
      formats: ["es"],
      fileName: (_format, name) => `${name}.mjs`,
    },
  },
});
const load = (name) => import(pathToFileURL(join(tmp, `${name}.mjs`)).href);
const [rules, people, match, learn, scan, choose, engine, agreement] = await Promise.all(entries.map(load));
await rm(tmp, { recursive: true, force: true });

// ---- regex -> readable phrases ----
/** Split on "|" that isn't inside parentheses or brackets. */
function topLevel(source) {
  const parts = [];
  let depth = 0, inClass = false, cur = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") { cur += c + source[++i]; continue; }
    if (c === "[") inClass = true;
    if (c === "]") inClass = false;
    if (!inClass && c === "(") depth++;
    if (!inClass && c === ")") depth--;
    if (!inClass && depth === 0 && c === "|") { parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

function readable(alt) {
  let s = alt
    .replace(/\(\?<!.*?\)|\(\?=.*?\)|\(\?!.*?\)/g, "") // lookarounds
    .replace(/\(\?:/g, "(")
    .replace(/\\b|\^|\$/g, "")
    .replace(/\\s\*|\\s\+|\\s/g, " ")
    .replace(/\.\*\??|\.\+\??/g, " … ")
    .replace(/\\w[*+]/g, "…")
    .replace(/\\d\+|\\d/g, "#")
    .replace(/\\W\*?/g, "")
    .replace(/\[([^\]]+)\]/g, (_, c) => `[${c.split("").join("/")}]`)
    .replace(/\\(.)/g, "$1");
  // (a|b) -> (a / b)
  for (let i = 0; i < 5; i++) s = s.replace(/\(([^()]*)\)/g, (_, inner) => `⟨${topLevel(inner).join(" / ")}⟩`);
  return s.replace(/⟨/g, "(").replace(/⟩/g, ")").replace(/\s+/g, " ").trim();
}

/** "(a|b|c)" covering a whole alternative -> its parts. */
function unwrap(alt) {
  const m = /^(?:\\b|\^)?\((?!\?)(.*)\)(?:\\b|\$)?$/.exec(alt);
  if (!m) return [alt];
  // only when those outer parentheses are one group, not "(a) b (c)"
  let depth = 0;
  for (let i = 0; i < m[1].length; i++) {
    const c = m[1][i];
    if (c === "\\") { i++; continue; }
    if (c === "(") depth++;
    if (c === ")" && --depth < 0) return [alt];
  }
  return topLevel(m[1]).flatMap(unwrap);
}

/** "co ?op" -> "coop", "co op" (one optional space per phrase). */
function spaces(alt) {
  const i = alt.indexOf(" ?");
  if (i < 0 || alt.indexOf(" ?", i + 1) >= 0) return [alt];
  return [alt.slice(0, i) + alt.slice(i + 2), alt.slice(0, i) + " " + alt.slice(i + 2)];
}

const phrases = (re) => (re ? [...new Set(topLevel(re.source).flatMap(unwrap).flatMap(spaces).map(readable).filter(Boolean))] : []);
const cell = (re) => {
  const list = phrases(re);
  return list.length ? list.map((p) => `\`${p.replace(/`/g, "'").replace(/\|/g, "\\|")}\``).join(", ") : "–";
};
const words = (set) => [...set].map((w) => `\`${w}\``).join(", ");

// ---- what each rule fills ----
const NAMES = {
  email: "Email", prefix: "Prefix (Mr / Ms / Mx)", preferredName: "Preferred name", pronouns: "Pronouns",
  middleName: "Middle name (left blank)", firstName: "First name", lastName: "Last name", fullName: "Full name",
  phoneCountryCode: "Phone country code", phoneType: "Phone type", phoneExtension: "Phone extension (left blank)",
  phone: "Phone number", addressLine2: "Address line 2 / apartment", postalCode: "Postal code", street: "Street address",
  preferredLocation: "Preferred work location (left for you)", currentLocation: "Current location", city: "City",
  province: "Province", immigrationStatus: "Immigration / permit status", workAuthorization: "Allowed to work in Canada",
  sponsorship: "Needs visa sponsorship", citizenOrPR: "Canadian citizen or permanent resident", citizenship: "Citizenship",
  country: "Country", linkedin: "LinkedIn", github: "GitHub", portfolio: "Portfolio / website",
  eduStart: "School start date", eduEnd: "School end date", coop: "Co-op program questions", gradDate: "Graduation date",
  yearOfStudy: "Year of study", gpa: "GPA", highestDegree: "Highest degree completed (left for you)", degree: "Degree",
  program: "Program / major", school: "School", jobCurrent: "I currently work here", jobDescription: "Job description",
  jobStart: "Job start date", jobEnd: "Job end date", jobTitle: "Job title", jobLocation: "Job location", jobCompany: "Employer",
  startAvailability: "Available start date", endAvailability: "Available end date", termLength: "Work term length",
  salary: "Expected pay (hourly only)", relocate: "Willing to relocate", targetTerm: "Work term (e.g. Summer 2027)",
  transgender: "Transgender question", gender: "Gender / gender identity", hispanic: "Hispanic or Latino",
  visibleMinority: "Visible minority", ethnicity: "Ethnicity", indigenous: "Indigenous", disability: "Disability",
  veteran: "Veteran", lgbtq: "LGBTQ+", over18: "18 or older", driversLicense: "Driver's license",
  workedHere: "Worked here before", hearAboutUs: "How did you hear about us (uses Found via)",
  spokenLanguages: "Languages spoken (free-text box)", langFluent: "I am fluent in this language (your Fluent setting)",
  langOverall: "Overall level", langReading: "Reading level", langSpeaking: "Speaking level", langWriting: "Writing level",
  langLevel: "Level / proficiency (uses overall)", langName: "Language", coopAdvisor: "Co-op advisor name / email",
  socialOther: "Twitter / X, Facebook, Instagram… (left blank unless in your links)",
  website: "Link (portfolio, GitHub, other links, then LinkedIn if the page has no LinkedIn box)",
  otherPerson: "Someone else's details (always left for you)",
};
const GROUPS = [
  ["Asked about someone else (checked before everything)", (r) => people.PEOPLE_RULES.includes(r)],
  ["Education section", (r) => r.section === "education"],
  ["Work experience section", (r) => r.section === "experience"],
  ["Languages section (one entry per spoken language)", (r) => r.section === "languages"],
  ["Websites section (one entry per link)", (r) => r.section === "websites"],
  ["Everywhere else", () => true],
];

const all = [...people.PEOPLE_RULES, ...rules.RULES];
const seen = new Set();
let md = `# Keyword reference

Every word and phrase Internship AutoApply uses to recognize a question.
**Generated from the code by \`npm run keywords\`: don't edit by hand.**

How to read it:

- Questions are lowercased first, with accents and punctuation removed ("Prénom *" → \`prenom\`).
- A field matches a row when its question contains one of the **Triggers** and none of the **Blocked by** words.
- Rows are in priority order: the first matching row wins, so specific rows come before general ones.
- \`(a / b)\` means either word, \`…\` means anything in between, \`[e/o]\` means either letter,
  \`s?\` means the letter is optional, \`#\` means a number.
- Inside an Education or Work experience section, only that section's rows are used.

`;

for (const [title, test] of GROUPS) {
  const group = all.filter((r) => !seen.has(r) && test(r));
  if (!group.length) continue;
  group.forEach((r) => seen.add(r));
  md += `## ${title}\n\n| Fills | Triggers | Blocked by |\n|---|---|---|\n`;
  for (const r of group) {
    const ac = r.autocomplete?.length ? `<br>or autocomplete=${r.autocomplete.map((a) => `\`${a}\``).join(", ")}` : "";
    md += `| ${NAMES[r.id] ?? r.id} | ${cell(r.match)}${ac} | ${cell(r.exclude)} |\n`;
  }
  md += "\n";
}

md += `## Other word lists

| List | What it does | Words |
|---|---|---|
| Work experience heading | Fields under it are filled per job | ${cell(match.EXPERIENCE_HEADING)} |
| Education heading | Fields under it are filled per school | ${cell(match.EDUCATION_HEADING)} |
| Minor heading | Ignored inside a section (doesn't start a new one) | ${cell(match.MINOR_HEADING)} |
| Question heading | A heading that is really a question doesn't start a section | ${cell(match.QUESTION_HEADING)} |
| Someone else's details | With a person word above, these mean "not you" | ${cell(people.DETAIL)} |
| Fields never filled | Site search, login, captcha… | ${cell(scan.SKIP_PATTERN)} |
| Agreements | Checkboxes never ticked | ${cell(agreement.CONSENT)} |
| Signatures | Any box with these is left for you | ${cell(agreement.SIGNATURE)} |
| Agreeing | With these, a name or a Yes / No is left for you | ${cell(agreement.AGREEING)} |
| "Add education" button | Pressed to add a second school | ${cell(engine.ADD_BUTTON.education)} |
| "Add job" button | Pressed once per missing job | ${cell(engine.ADD_BUTTON.experience)} |
| Placeholder options | Dropdown options that mean "nothing chosen" | ${cell(choose.PLACEHOLDER)} |
| United States | A question naming it is about the US, not Canada | ${cell(rules.US)} |
| Other countries | A question naming one is left for you | ${cell(rules.ELSEWHERE)} |

### "How did you hear about us?" fallbacks

If the site has no option named after your **Found via** choice, these are tried (marked yellow):

| Found via | Also accepted |
|---|---|
${Object.entries(rules.FOUND_VIA_FALLBACKS).map(([k, v]) => `| ${k} | ${v.length ? v.map((x) => `\`${x}\``).join(", ") : "–"} |`).join("\n")}

### Saved answers (extra feature)

| List | Words |
|---|---|
| Never offered for saving: questions containing | ${cell(learn.NOT_LEARNED_QUESTIONS)} |
| Never offered for saving: answers from | ${[...learn.NOT_LEARNED_RULES].map((id) => NAMES[id] ?? id).join(", ")} |
| Left out of suggested keywords | ${words(learn.STOPWORDS)} |
`;

if (CHECK) {
  const current = await readFile(OUT, "utf8").catch(() => "");
  if (current !== md) {
    console.error("docs/KEYWORDS.md is out of date. Run `npm run keywords`.");
    process.exit(1);
  }
  console.log("docs/KEYWORDS.md is up to date.");
} else {
  await writeFile(OUT, md);
  console.log(`Wrote docs/KEYWORDS.md (${all.length} rules).`);
}
