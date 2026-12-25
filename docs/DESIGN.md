# Internship AutoApply — Design

A Chrome extension that fills job application forms with one click. The user watches
the fill, corrects anything missed, uploads résumé/cover letter, and submits manually.
Inspired by the Jobright Autofill extension, but rules-based and fully local.

## Decisions

| Area | Decision |
|---|---|
| Form factor | Chrome extension, Manifest V3 |
| Language / build | TypeScript, Vite |
| Trigger | Floating "Fill" button on the page + toolbar icon |
| Matching | Generic rules engine (no LLM, no per-site code to start) |
| File uploads | Out of scope — user uploads résumé / cover letter |
| Submit | Never automatic |
| Application tracking | Out of scope — already handled elsewhere |
| Data | `chrome.storage.local` only; nothing leaves the browser |

## Target sites

Most applications are on company career sites (often an ATS such as Workday or
Greenhouse underneath). The engine must therefore work generically on any form;
site adapters are added later only for sites that repeatedly break (likely Workday).

## Fill pipeline

1. **Scan** — collect visible, enabled form controls, including those added
   dynamically (MutationObserver) and on multi-step pages.
2. **Identify** — build a "question text" per field from `<label>`, `aria-label`,
   `aria-labelledby`, placeholder, nearby text/legend, and `name`/`id`. Normalize
   and match against profile keys via synonym lists (English + French).
   Saved answers (see below) fill what the rules leave open.
3. **Fill** by control type:
   - text / email / tel / number / date / textarea
   - native `<select>` — fuzzy-match option text against value + aliases
   - radio groups and checkboxes — match option labels
   - custom & searchable dropdowns (`role="combobox"` / `listbox` / `option`,
     React-Select style) — open, type search term, wait for options, pick best
     fuzzy match above a threshold
   - Values set via native setters + `input` / `change` / `blur` events so
     React/Vue/Angular forms register them.
   - File inputs are skipped.
   - Every text value is checked after filling. If the page undid it, the value
     is typed one key at a time (dates also digits-only, for masks that add "/");
     if it still didn't stick, the box is emptied and marked red.
   - Date inputs hidden behind a styled "MM / YYYY" cover, or read-only date boxes
     with a calendar, are filled like the rest; the cover is what gets marked.
4. **Highlight** — green = filled, yellow = low-confidence, red = unfilled.
   A small circle beside each field (✓, ?, !), or on its corner when there's no room;
   lone checkboxes have it on the left, away from their text, and groups of choices (Yes / No)
   have it beside the question. Drawn as overlays inside the extension's own shadow DOM; the site's inputs are
   never restyled or modified beyond their values. Nothing is submitted to the employer.
5. **Report panel** — after each fill: "Filled 18 of 22 fields", with a list of
   skipped/uncertain fields; clicking one scrolls to and focuses it.
6. **Saved answers (extra feature, on/off in settings)** — after the user answers a
   red / yellow field, a card asks "Save your answer for next time?" (Yes / No).
   Yes shows keywords suggested from the question (filler words removed) to edit,
   then Save. Two boxes decide which later questions get the answer: "Must
   include" (comma = AND, "or" = OR) and "Must not include" (NOT). Word endings
   are ignored here, but not in the built-in rules. Answers can also be written on
   the settings page.
   Signatures and agreements are always left for the user, whichever of these
   could answer them (`engine/agreement.ts`).
   Order for each field: a sure built-in answer; else a matching saved answer
   (always yellow); else the built-in guess (yellow); else left for the user (red).
   Never offered: essays, "How did you hear", salary, preferred location, GPA,
   per-school / per-job fields, signatures, dates of signing, agreements.
   Code: `shared/logic.ts`, `engine/learn.ts`, `savePrompt.ts` and one block in `content.ts`; with the
   switch off (or that code removed) filling is unchanged.

## Look

Blue-to-red "glass" theme with light and dark versions (follows the system setting).
Colors and buttons are in `shared/theme.css`, used by the panel, the save card and the
settings page. Closed, the panel is a slim bar with a capital AA on the right edge; open,
it's a box in the bottom right corner. Both sit about 96px up, so they don't cover a
site's Next button. While filling, Stop takes the place of Fill. The logo everywhere else is
a lowercase aa; both have a red check mark and were drawn for this project (`shared/logo.ts`).

## "How did you hear about us?" selector

The floating panel has a small **Found via** selector next to the Fill button:
LinkedIn / Indeed / Jobright / Other (defaults to the last choice). The
engine fuzzy-matches the choice to the site's options (e.g. "LinkedIn" → "Social
Media – LinkedIn"); **Other** leaves the field blank and red for the user.

## Profile

Edited on the extension options page; import/export as JSON. Draft built from the
user's résumé plus a Q&A session.

- Personal & contact info, address
- Education: school, program (+ search terms / accepted aliases), degree, GPA,
  start and graduation dates
- Work authorization, sponsorship, relocation, availability / start date, term length
- Links: LinkedIn, GitHub, portfolio
- Optional EEO / demographic answers (incl. "prefer not to say" defaults)
- Saved answers (add / edit keywords and answer / delete)

**Education entries** are listed most-important first. The first entry is always
filled (and is the one used when a form has room for only one school). Entries
with `"optional": true` (e.g. a Quebec DEC) are only added when the site's degree
dropdown has an option matching the entry's degree value/aliases (for a DEC, in
order: DEC or CEGEP, Associate's Degree, College Diploma); otherwise the
engine skips them and never clicks "Add another education". With a free-text
degree field, optional entries are filled normally.

**Work experience** is split into blocks, one per job, filled in profile order.
"Add" is pressed once per missing job. Blocks the site pre-filled from a résumé are
matched by employer/title and only completed; if one isn't in the profile, it is left
alone and nothing is added.

Fields that need searching store a search term and accepted variants, e.g.

```json
"program": {
  "value": "Software Engineering",
  "search": "Software Eng",
  "aliases": ["Engineering - Software", "B.Eng Software Engineering"]
}
```

## Build order

1. Scaffold (MV3 + TS + Vite), profile storage, options page
2. Scanner + identifier + text-field filling + highlighting
3. Native selects, radios, checkboxes
4. Custom / searchable dropdowns
5. Report panel ("Filled X of Y")
6. Work experience sections
7. Saved answers (extra feature)
8. Test on real application URLs; add site adapters where needed

## Out of scope (for now)

LLM answers, written/essay answers, résumé/cover-letter upload, auto-submit,
application tracking, match scoring.
