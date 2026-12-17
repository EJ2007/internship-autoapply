# Internship AutoApply

A Chrome extension that fills out job application forms in one click, using a
profile that is stored **only in your browser**. You stay in control: watch it
fill, fix anything it missed, upload your résumé, and press Submit yourself.

> **Status:** early development. Single-page filling works, including work
> experience and optional saved answers; multi-page filling is planned
> (see [Roadmap](#roadmap)).

## Features

- **Not tied to one job portal.** A generic rules engine reads each field's label
  and matches it to your profile. Sites with unusual forms may still need fixes.
- **Handles real-world form controls.** Text boxes, dropdowns, radio buttons,
  checkboxes, and searchable dropdowns (it types "Software Eng" and picks
  *Software Engineering* from the list).
- **"Filled 18 of 22 fields" report.** Skipped fields are listed. Click one to jump to it.
- **Color highlights only you can see.** Green = filled, yellow = unsure,
  red = needs you. Nothing is added to what gets submitted.
- **Doesn't guess.** Unclear questions are left for you, existing answers are never
  overwritten, and "I agree" boxes are never ticked.
- **"Found via" picker.** Choose LinkedIn / Indeed / Jobright / Other once per
  application to answer "How did you hear about us?".
- **Private by design.** No accounts, no servers, no AI calls. Your data lives in
  `chrome.storage.local`.

Curious what it recognizes? [docs/KEYWORDS.md](docs/KEYWORDS.md) lists every
phrase, generated from the rules.

## Getting started

Requires Node.js 20+ and Google Chrome.

```sh
git clone https://github.com/EJ2007/internship-autoapply.git
cd internship-autoapply
npm install
npm run build
```

Then load it into Chrome:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and select the `dist/` folder.
3. The settings page opens. Click **Import JSON** and choose
   `examples/sample-profile.json` to try it with a fictional person,
   or your own profile (see below).
4. Pin the extension (puzzle icon → pin).

## Using your own profile

1. Copy `examples/sample-profile.json` to `personal/profile.json`.
2. Replace the sample details with yours (or import the sample and edit it on
   the settings page, then **Export JSON**).
3. Import it on the settings page.

The `personal/` folder is git-ignored, so your profile, résumé and other
personal files never get committed.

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
npm run watch       # rebuild on save
npm run typecheck   # types only
npm test            # end-to-end test (needs a build first)
npm run keywords    # regenerate docs/KEYWORDS.md after changing rules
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
│   └── KEYWORDS.md          every phrase it recognizes (generated)
├── examples/
│   └── sample-profile.json  fictional profile for testing and demos
├── personal/                your own data (git-ignored)
├── scripts/
│   └── keywords.mjs         writes docs/KEYWORDS.md from the rules
├── public/
│   └── manifest.json        Chrome extension manifest (MV3)
├── src/
│   ├── background.ts        toolbar button, opens settings
│   ├── content/             runs on web pages
│   │   ├── content.ts       entry point; shows the panel on form pages
│   │   ├── panel.ts         floating panel (shadow DOM)
│   │   └── engine/          the fill engine
│   │       ├── scan.ts      find visible, fillable fields
│   │       ├── question.ts  work out what each field is asking
│   │       ├── rules.ts     question → profile answer rules
│   │       ├── match.ts     section detection + rule matching
│   │       ├── profile.ts   read answers and spellings from the profile
│   │       ├── choose.ts    pick the matching option in a list
│   │       ├── combobox.ts  open, search and pick in custom dropdowns
│   │       ├── text.ts      text clean-up helpers
│   │       ├── fill.ts      set values so React/Vue/Angular notice
│   │       ├── highlight.ts green/yellow/red overlays
│   │       └── index.ts     runs a fill, builds the report
│   ├── options/             settings page: profile editor, saved answers
│   └── shared/              storage + types used everywhere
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
- [x] Saved answers (optional): asks before saving, reuses them by keywords
- [ ] Multi-page fill sessions
- [ ] Testing on real application sites and site-specific fixes

## Inspiration

Inspired by the [Jobright](https://jobright.ai) autofill extension, rebuilt
to be rules-based, free, and fully local.

## License

[MIT](LICENSE)
