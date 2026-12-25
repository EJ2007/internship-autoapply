# Internship AutoApply

A Chrome extension that fills out job application forms in one click, using a
profile that is stored **only in your browser**. You stay in control: watch it
fill, fix anything it missed, upload your résumé, and press Submit yourself.

[![Download for Chrome](docs/download-button.svg)](https://github.com/EJ2007/internship-autoapply/releases/latest/download/internship-autoapply.zip)

Free · about 65 KB · [How to install](#option-a-download-it) · [Build from source](#option-b-build-it-from-source)

> **Status:** early development. Filling works one page at a time, including
> work experience and optional saved answers (see [Roadmap](#roadmap)).

## Features

- **Fills whole sections.** Education, work experience, languages, skills and
  links, clicking "Add" for each entry you have.
- **Not tied to one job portal.** A generic rules engine reads each field's label
  and matches it to your profile. Sites with unusual forms may still need fixes.
- **Handles real-world form controls.** Text boxes, dropdowns, radio buttons,
  checkboxes, and searchable dropdowns (it types "Software Eng" and picks
  *Software Engineering* from the list).
- **"Filled 18 of 22 fields" report.** Skipped fields are listed. Click one to jump to it.
- **Colored circles only you can see.** Beside each field: green ✓ = filled,
  yellow ? = unsure, red ! = needs you. Nothing is added to what gets submitted.
- **Doesn't guess.** Unclear questions are left for you, existing answers are never
  overwritten, and signatures and agreements are never filled.
- **Your own answers.** Save an answer once and it's reused for similar questions.
  You choose the keywords: `serve or service, military` but not `family`. Always
  marked yellow for you to check.
- **Stop button.** Replaces **Fill this page** while it's filling. Stop any time and carry on by hand,
  or click **Fill this page** again.
- **"Found via" picker.** Choose LinkedIn / Indeed / Jobright / Other once per
  application to answer "How did you hear about us?".
- **Private by design.** No accounts, no servers, no AI calls. Your data lives in
  `chrome.storage.local`.

Curious what it recognizes? [docs/KEYWORDS.md](docs/KEYWORDS.md) lists every
phrase, generated from the rules.

## Install

Pick one. Both give you the same extension.

| | For | You need |
|---|---|---|
| [**Option A: download**](#option-a-download-it) | using it | Google Chrome |
| [**Option B: build from source**](#option-b-build-it-from-source) | reading or changing the code | Chrome, Git, Node.js |

### Option A: download it

1. Download [**internship-autoapply.zip**](https://github.com/EJ2007/internship-autoapply/releases/latest/download/internship-autoapply.zip)
   and unzip it somewhere permanent. Chrome runs the extension from that
   folder, so don't move or delete it afterwards.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension` folder inside
   `internship-autoapply`.
4. The settings page opens. Continue with [Add your info](#add-your-info).

To update, download the new zip, replace the files in your `extension` folder,
and click ↻ on the extension's card in `chrome://extensions`. Don't click
**Remove**: that deletes your profile and saved answers.

### Option B: build it from source

Requires [Node.js](https://nodejs.org) 20.19+ or 22.12+.

```sh
git clone https://github.com/EJ2007/internship-autoapply.git
cd internship-autoapply
npm install
npm run build
```

Then follow steps 2 to 4 above, selecting the `dist/` folder instead.

To try it on a practice form, run `npm run demo`. To update, run `git pull`,
`npm install` and `npm run build`, then click ↻ on the extension's card.

## Add your info

1. On the settings page, click **Import JSON** and choose `blank-profile.json`
   (in the zip, or in `examples/`).
2. Fill in your details and click **Save**. Anything you leave blank is left for
   you to answer on the form.
3. Click **Export JSON** to keep a backup.

To look around first, import `sample-profile.json`, a fictional person. Import
your own profile before applying anywhere: it replaces the sample completely.

## Use it

1. Open a job application page. If it was open before you installed, refresh it.
2. Click the bar with the AA logo on the right edge, then **Fill this page**. No
   bar? Click the extension's toolbar icon (pin it from the puzzle menu). If it gets stuck,
   click **Stop**.
3. Check every answer, fix what's yellow or red, upload your résumé, and submit
   yourself. On multi-page applications, click **Fill this page** on each page.

### Good to know

- **Made for internships in Canada.** Work permit, co-op and Quebec diploma (DEC)
  questions follow Canadian wording. Questions about other countries are mostly
  left for you.
- **Tested most on Workday.** Other sites vary.
- **Permissions:** Chrome says it can read and change data on all websites. It
  needs that because application forms can be on any site. It sends nothing
  anywhere.

## Where autofill doesn't work

**It can't fill these yet:**

- **Forms embedded inside another page (iframes).** Some companies show the
  application form in a frame on their own careers page. The extension only sees
  the outer page, so the panel usually doesn't appear and nothing in the form is
  filled. If the site lets you open the form in its own tab, it should work there.
- **Lists where you can pick several options at once.** Some of these are left for
  you to choose.
- **Boxes with no clear label.** If it can't tell what a box is asking, it guesses
  (yellow) or leaves it for you (red).

**It leaves these to you on purpose:**

- **Signatures**, including "type your full name to sign".
- **Agreements and consent**, such as terms, privacy, code of ethics, background
  checks, and questions like "Do you certify that…". Read these and answer them
  yourself.
- **File uploads**, such as your résumé, cover letter and transcript.
- **Essay questions**, such as "Why do you want to work here?"
- **Passwords and CAPTCHAs.**
- **Submitting.** It never presses Submit.

## Editing the profile file

You can also edit the JSON in a text editor and import it. If you cloned the repo,
keep it at `personal/profile.json`: that folder is git-ignored, so your profile and
résumé never get committed.

Profile fields that appear in searchable dropdowns can store a search term and
accepted spellings:

```json
"program": {
  "value": "Software Engineering",
  "search": "Software Eng",
  "aliases": ["Engineering - Software", "B.Eng Software Engineering"],
  "fallbacks": ["Computer Engineering"]
}
```

`fallbacks` are second choices: used only when nothing else matches, and
highlighted yellow so you can check them.

## Development

```sh
npm run build       # type-check + build into dist/
npm run watch       # rebuild on save (macOS / Linux)
npm run typecheck   # types only
npm test            # end-to-end test (needs a build first)
npm run demo        # open a practice form in your browser
npm run keywords    # regenerate docs/KEYWORDS.md after changing rules
npm run icons       # redraw the toolbar icons after changing the logo
npm run package     # build the zip for a release (macOS / Linux)
```

### Testing

Tests use [Playwright](https://playwright.dev) to launch Chromium with the built
extension, load the fictional sample profile, and fill the local test forms
in `test/fixtures/`. First time only: `npx playwright install chromium`.

```sh
npm test                          # run checks headless
node test/e2e.mjs --headed        # watch it fill, browser stays open
node test/probe.mjs <url>         # try a real application page (sample profile, never submits)
```

After a rebuild, click ↻ on the extension's card in `chrome://extensions` and
refresh any open application tabs.

### Project structure

```
├── docs/
│   ├── DESIGN.md            design decisions and fill pipeline
│   ├── KEYWORDS.md          every phrase it recognizes (generated)
│   ├── HOW-TO-INSTALL.txt   instructions included in the zip
│   └── download-button.svg  button at the top of this page
├── examples/
│   ├── blank-profile.json   empty profile to fill in
│   └── sample-profile.json  fictional profile for testing and demos
├── personal/                your own data (git-ignored; create it yourself)
├── scripts/
│   ├── icons.mjs            draws the toolbar icons from the logo
│   ├── keywords.mjs         writes docs/KEYWORDS.md from the rules
│   └── package.mjs          packs the zip for a release
├── public/
│   ├── icons/               toolbar icons (generated)
│   └── manifest.json        Chrome extension manifest (MV3)
├── src/
│   ├── background.ts        toolbar button, opens settings
│   ├── content/             runs on web pages
│   │   ├── content.ts       entry point; shows the panel on form pages
│   │   ├── panel.ts         floating panel (shadow DOM)
│   │   ├── savePrompt.ts    "save this answer?" card
│   │   ├── marks.ts         green/yellow/red circles
│   │   └── engine/          the fill engine
│   │       ├── scan.ts      find visible, fillable fields
│   │       ├── question.ts  work out what each field is asking
│   │       ├── rules.ts     question → profile answer rules
│   │       ├── people.ts    questions about someone else (left for you)
│   │       ├── experience.ts  which job goes in which block
│   │       ├── learn.ts     saved answers
│   │       ├── agreement.ts signatures and agreements (left for you)
│   │       ├── match.ts     section detection + rule matching
│   │       ├── profile.ts   read answers and spellings from the profile
│   │       ├── choose.ts    pick the matching option in a list
│   │       ├── combobox.ts  open, search and pick in custom dropdowns
│   │       ├── text.ts      text clean-up helpers
│   │       ├── fill.ts      set values so React/Vue/Angular notice
│   │       ├── stop.ts      the Stop button: breaks out of any wait
│   │       ├── highlight.ts puts a circle beside each field
│   │       └── index.ts     runs a fill, builds the report
│   ├── options/             settings page: profile editor, saved answers
│   └── shared/              storage, types, theme, logo, language levels, saved-answer keywords
├── test/
│   ├── e2e.mjs              end-to-end test
│   ├── probe.mjs            try the extension on a real URL
│   └── fixtures/            local test forms
├── vite.config.ts           builds options page + background
└── vite.content.config.ts   builds the content script
```

## Roadmap

- [x] Project setup, profile storage, settings page, on-page panel
- [x] Field detection + text field filling + highlights
- [x] Dropdowns, radio buttons, checkboxes
- [x] Custom & searchable dropdowns
- [x] "Filled X of Y" report panel
- [x] Work experience sections
- [x] Saved answers (optional): asks before saving, reuses them by keywords (AND / OR / NOT)
- [ ] Testing on real application sites and site-specific fixes

## Inspiration

Inspired by the [Jobright](https://jobright.ai) autofill extension, rebuilt
to be rules-based, free, and fully local.

## License

[MIT](LICENSE)
