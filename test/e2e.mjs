// End-to-end test: launches Chromium with the built extension, loads the sample
// profile, opens the local test form, runs Fill, and checks the results.
//   npm run build && npm test
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const FIXTURES = join(ROOT, "test", "fixtures");
const HEADED = process.argv.includes("--headed");

if (!existsSync(join(DIST, "manifest.json"))) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}

// --- serve fixtures over http (content scripts don't run on file://) ---
const server = createServer(async (req, res) => {
  try {
    const file = join(FIXTURES, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(FIXTURES)) throw new Error("bad path");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: !HEADED,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
});

/**
 * Ask the background worker to run Fill, retrying until the content script is ready.
 * (No "tabs" permission, so try each tab; only the test page has our content script.)
 */
async function fill() {
  const worker = context.serviceWorkers()[0];
  return worker.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      for (const tab of await chrome.tabs.query({})) {
        try {
          const r = await chrome.tabs.sendMessage(tab.id, { type: "fill" });
          if (r) return r;
        } catch {}
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("content script never answered");
  });
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n    ${e.message.split("\n").join("\n    ")}`);
  }
}

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  // ---------- first use: import a profile on the settings page ----------
  await new Promise((r) => setTimeout(r, 500));
  const settings = context.pages().find((p) => p.url().startsWith("chrome-extension://"));
  await check("settings page opens on install and imports the sample profile", async () => {
    assert.ok(settings, "settings page opened");
    await settings.setInputFiles("#import", join(ROOT, "examples", "sample-profile.json"));
    await settings.waitForFunction(() => /^Imported/.test(document.getElementById("status").textContent));
    assert.ok((await settings.$$("#profile > fieldset")).length > 10);
  });
  await check("blank profile: filled in on the settings page and used; the rest left for the user, no empty entries added", async () => {
    await settings.setInputFiles("#import", join(ROOT, "examples", "blank-profile.json"));
    await settings.waitForFunction(() => /blank-profile/.test(document.getElementById("status").textContent));
    await settings.locator(".row", { hasText: /^First Name$/ }).locator("input").fill("Robin");
    await settings.click("#save");
    await settings.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    const form = await context.newPage();
    await form.goto(`${base}/application.html`);
    const filled = (await fill()).items.filter((i) => i.value !== undefined);
    assert.deepEqual(filled.map((i) => i.value), ["Robin", "LinkedIn"]);
    await form.goto(`${base}/workday-languages.html?add`);
    await fill();
    assert.equal(await form.evaluate(() => window.adds ?? 0), 0);
    await form.close();
  });
  // Close the settings tab opened on install.
  for (const p of context.pages()) if (p.url().startsWith("chrome-extension://")) await p.close();

  const profile = JSON.parse(await readFile(join(ROOT, "examples", "sample-profile.json"), "utf8"));
  await worker.evaluate(async (p) => {
    await chrome.storage.local.set({ profile: p, settings: { foundVia: "LinkedIn" } });
  }, profile);

  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  [page error]", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("  [console]", m.text()));
  await page.goto(`${base}/application.html`);

  const report = await fill();

  const val = (id) => page.$eval(`#${id}`, (el) => el.value);
  const byLabel = (label) => report.items.find((i) => i.label.startsWith(label));

  if (process.env.DEBUG) console.table(report.items);
  console.log(`\nFill report: Filled ${report.filled} of ${report.total} · ${report.needsUser} need you · ${report.uncertain} to check\n`);

  await check("text fields filled from profile", async () => {
    assert.equal(await val("fn"), "Jordan");
    assert.equal(await val("ln"), "Sample");
    assert.equal(await val("ph"), "514-555-0123");
    assert.equal(await val("a1"), "123 Rue Exemple");
    assert.equal(await val("a2"), "Apt 4");
    assert.equal(await val("city"), "Montréal");
    assert.equal(await val("pc"), "H0H 0H0");
    assert.equal(await val("ctry"), "Canada");
  });
  await check("existing value is not overwritten", async () => {
    assert.equal(await val("em"), "already@there.com");
  });
  await check("optional middle name left blank", async () => {
    assert.equal(await val("mn"), "");
  });
  await check("site search, hidden and disabled fields untouched", async () => {
    assert.equal(await page.$eval("input[name=q]", (e) => e.value), "");
    assert.equal(await val("hidden-test"), "");
    assert.equal(await val("dis"), "");
  });
  await check("links (aria-label, nearby text, name attr)", async () => {
    assert.equal(await val("li"), profile.links.linkedin);
    assert.equal(await val("gh"), profile.links.github);
    assert.equal(await val("web"), profile.links.portfolio.value);
    assert.equal(byLabel("GitHub")?.status, "uncertain", "nearby-text match should be yellow");
  });
  await check("education section uses education rules only", async () => {
    assert.equal(await val("school"), "Concordia University");
    assert.equal(await val("major"), "Computer Engineering");
    assert.equal(await val("grad"), "05/2029");
    assert.equal(await val("gpa"), "3.7");
    assert.equal(await val("edcity"), "", "school city must not get home city");
  });
  await check("work experience gets job answers, not personal ones", async () => {
    assert.equal(await val("co"), "Example Robotics Inc.");
    assert.equal(await val("wsd"), "2026-05");
  });
  await check("availability & pay", async () => {
    assert.equal(await val("start"), "2027-05-04");
    assert.equal(await val("rate"), "24");
    assert.equal(await val("annual"), "", "yearly salary must stay blank");
    assert.equal(byLabel("Expected annual salary")?.status, "needs-user");
  });
  await check("how did you hear uses Found via", async () => {
    assert.equal(await val("hear"), "LinkedIn");
  });
  await check("framework-style input events fired", async () => {
    const seen = await page.evaluate(() => window.__inputEvents);
    assert.equal(seen.fn, "Jordan");
    assert.equal(seen.start, "2027-05-04");
  });
  await check("choices filled, agreement left for user, optional checkbox skipped", async () => {
    assert.equal(await val("prov"), "Quebec");
    assert.equal(await page.$eval("input[name=spons]:checked", (e) => e.value), "no");
    assert.equal(byLabel("I certify")?.status, "needs-user");
    assert.equal(byLabel("Send me job alerts")?.status, "skipped");
  });
  await check("free-text essay question left for user", async () => {
    assert.equal(await val("why"), "");
  });

  // ---------- choices: dropdowns, radios, checkboxes ----------
  const radio = (name) => page.$eval(`input[name=${name}]:checked`, (e) => e.value).catch(() => null);
  const item = (r, label) => r.items.find((i) => i.label.startsWith(label));

  await page.goto(`${base}/choices.html`);
  const r2 = await fill();
  if (process.env.DEBUG) console.table(r2.items);
  console.log(`\nChoices form: Filled ${r2.filled} of ${r2.total} · ${r2.needsUser} need you · ${r2.uncertain} to check\n`);

  await check("dropdowns, including options that load late", async () => {
    assert.equal(await val("prefix"), "Mx.");
    assert.equal(await val("country"), "CA");
    assert.equal(await val("prov"), "QC");
    assert.equal(await val("ptype"), "Cell");
    assert.equal(await val("pcode"), "Canada (+1)");
    assert.equal(await val("reloc"), "No");
  });
  await check("source category is yellow, then the revealed question is answered", async () => {
    assert.equal(await val("src"), "Social Media");
    assert.equal(item(r2, "How did you hear")?.status, "uncertain");
    assert.equal(await val("src2"), "LinkedIn");
  });
  await check("site's own wrong source is kept but flagged", async () => {
    assert.equal(await val("preset"), "Indeed Organic");
    assert.equal(item(r2, "Where did you hear")?.status, "uncertain");
  });
  await check("work authorization and sponsorship", async () => {
    assert.equal(await radio("auth"), "1");
    assert.equal(await radio("authus"), "0");
    assert.equal(await radio("nospons"), "1");
    assert.equal(await radio("spons"), "n");
    assert.equal(await radio("neg"), null, "negatively worded question is left for the user");
    assert.equal(await radio("prev"), "0");
    assert.equal(item(r2, "Have you previously")?.status, "filled", "still ours after the site redraws it");
    assert.equal(await radio("coop"), "1");
    assert.equal(await radio("travel"), null, "unrelated yes/no question is left for the user");
  });
  await check("self-identification", async () => {
    assert.equal(await val("gender"), "Non-binary");
    assert.deepEqual(await page.$$eval("input[name=eth]:checked", (l) => l.map((e) => e.value)), ["de"]);
  });
  await check("agreements never ticked, 18+ ticked, never submitted", async () => {
    assert.equal(await page.isChecked("#adult"), true);
    assert.equal(await page.isChecked("#terms"), false);
    assert.equal(await page.evaluate(() => window.submits), 0);
  });
  await check("main school only when the site has no DEC option", async () => {
    assert.equal(await val("school0"), "Concordia University");
    assert.equal(await val("degree0"), "Bachelor's Degree");
    assert.equal(await val("gm0"), "May");
    assert.equal(await val("gy0"), "2029");
    assert.equal(await page.$("#school1"), null);
    assert.equal(await val("highest"), "", "degree in progress must not count as completed");
    assert.equal(item(r2, "Highest level")?.status, "needs-user");
  });
  await check("filling again changes nothing", async () => {
    const snap = () => page.$$eval("input, select", (l) => l.map((e) => (e.type === "radio" || e.type === "checkbox" ? e.checked : e.value)));
    const before = await snap();
    await fill();
    assert.deepEqual(await snap(), before);
  });

  await page.goto(`${base}/choices.html?dec`);
  await fill();
  await check("second school added when the site has a DEC option", async () => {
    assert.equal(await val("school0"), "Concordia University");
    assert.equal(await val("school1"), "Dawson College");
    assert.equal(await val("degree1"), "College Diploma (DEC)");
    assert.equal(await val("gm1"), "May");
    assert.equal(await val("gy1"), "2025");
    assert.equal(await page.$("#school2"), null);
  });

  // ---------- gender identity and LGBTQ+ ----------
  const setProfile = (p) => worker.evaluate((p) => chrome.storage.local.set({ profile: p }), p);
  await page.goto(`${base}/selfid.html`);
  await fill();
  await check("LGBTQ+: prefer not to say", async () => {
    assert.equal(await radio("lgbt"), "d");
    assert.equal(await val("l2"), "Prefer not to answer");
    assert.equal(await radio("trans"), null);
  });
  await setProfile({ ...profile, eeo: { ...profile.eeo, gender: { value: "Male", aliases: ["Man", "M"] }, genderIdentity: "Cisgender", lgbtq: "No" } });
  await page.goto(`${base}/selfid.html`);
  await fill();
  await check("gender identity: cisgender wordings", async () => {
    assert.equal(await val("g1"), "Man");
    assert.equal(await val("g2"), "Cisgender man");
    assert.match(await val("g3"), /^Cisgender/);
    assert.equal(await radio("trans"), "n");
  });
  await check("LGBTQ+: no; network and orientation questions left for the user", async () => {
    assert.equal(await radio("lgbt"), "n");
    assert.equal(await val("l2"), "I do not identify as LGBTQ+");
    assert.equal(await radio("erg"), null);
    assert.equal(await val("so"), "");
  });
  await setProfile(profile);

  // ---------- work experience ----------
  const jobCount = () => page.$$eval("#jobs h3", (l) => l.length);
  for (const start of ["", "?start=1"]) {
    await page.goto(`${base}/experience.html${start}`);
    const r = await fill();
    if (process.env.DEBUG) console.table(r.items);
    await check(`every job added and filled (${start ? "one empty entry" : "no entries"} at first)`, async () => {
      assert.equal(await jobCount(), 2);
      assert.equal(await val("t0"), "Software Developer Intern");
      assert.equal(await val("c0"), "Example Robotics Inc.");
      assert.equal(await val("l0"), "Montreal, QC");
      assert.deepEqual([await val("fm0"), await val("fy0"), await val("tm0"), await val("ty0")], ["May", "2026", "August", "2026"]);
      assert.equal(await page.isChecked("#cur0"), false);
      assert.equal(await val("t1"), "Teaching Assistant");
      assert.equal(await page.isChecked("#cur1"), true);
      assert.deepEqual([await val("fm1"), await val("fy1"), await val("tm1"), await val("ty1")], ["September", "2026", "", ""]);
      assert.equal(await val("d0"), "Built a Python dashboard to monitor robot telemetry.", "shortened at a sentence");
      assert.equal(await val("sup0"), "");
      assert.equal(await page.evaluate(() => window.submits), 0);
    });
  }
  await check("questions after the jobs aren't treated as jobs", async () => {
    assert.equal(await radio("py"), null);
    assert.equal(await val("after"), "Montreal, QC");
    assert.equal(await val("yrs"), "");
  });
  await check("filling jobs again adds nothing", async () => {
    await fill();
    assert.equal(await jobCount(), 2);
  });
  await page.goto(`${base}/experience.html?resume=known`);
  await fill();
  await check("résumé-filled job is completed, only the missing one is added", async () => {
    assert.equal(await jobCount(), 2);
    assert.equal(await page.isChecked("#cur0"), true);
    assert.equal(await val("fm0"), "September");
    assert.equal(await val("c1"), "Example Robotics Inc.");
  });
  await page.goto(`${base}/experience.html?resume=other`);
  await fill();
  await check("a job that isn't in the profile is left alone", async () => {
    assert.equal(await jobCount(), 1);
    assert.equal(await val("c0"), "Somewhere Else Ltd.");
    assert.equal(await val("fm0"), "");
  });
  await page.goto(`${base}/experience.html?stuck`);
  await fill();
  await check("an Add button that does nothing is pressed once", async () => {
    assert.equal(await page.evaluate(() => window.adds), 1);
  });

  // ---------- postal code wordings ----------
  await page.goto(`${base}/postcode.html`);
  await fill();
  await check("postal code: postcode, post code, zipcode, zip code, zip…", async () => {
    for (const id of ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "zipcode"]) assert.equal(await val(id), "H0H 0H0", id);
    assert.equal(await val("company"), "Example Robotics Inc.");
    assert.deepEqual([await val("cz"), await val("cp")], ["", ""], "an employer's postal code is neither mine nor the employer's name");
  });

  // ---------- other people ----------
  await page.goto(`${base}/people.html`);
  const rPeople = await fill();
  await check("co-op advisor's name and email", async () => {
    const { name, email } = profile.coopAdvisor;
    const ids = ["an", "ae", "both", "co", "ean", "hf", "hl", "he"];
    assert.deepEqual(await Promise.all(ids.map(val)), [name, email, `${name}, ${email}`, name, name, "Alex", "Placeholder", email]);
    assert.equal(item(rPeople, "Co-op coordinator")?.status, "uncertain");
  });
  await check("my own details never go to someone else's fields", async () => {
    assert.deepEqual(await Promise.all(["name", "email"].map(val)), ["Jordan Sample", profile.personal.email]);
    for (const id of ["ap", "ac", "ec", "rn", "re"]) assert.equal(await val(id), "", id);
  });

  // ---------- spoken languages ----------
  await page.goto(`${base}/languages.html`);
  await fill();
  await check("spoken languages use the overall level; programming-language questions left alone", async () => {
    const want = "English (Fluent), French (Fluent), Spanish (Intermediate)";
    assert.deepEqual(await Promise.all(["ls", "wl", "pl", "cl", "fr"].map(val)), [want, want, "", "", ""]);
  });
  await check("an older profile with one level per language still works", async () => {
    const old = structuredClone(profile);
    old.spokenLanguages = [{ language: "English", level: "Native" }, { language: "French", level: "Professional working" }];
    old.skills = { languages: ["Java"] };
    await worker.evaluate((p) => chrome.storage.local.set({ profile: p }), old);
    try {
      await page.reload();
      await fill();
      assert.equal(await val("ls"), "English (Fluent), French (Advanced)");
      assert.equal(await val("pl"), "");
    } finally {
      await worker.evaluate((p) => chrome.storage.local.set({ profile: p }), profile);
    }
  });

  // ---------- saved answers (extra feature) ----------
  const cdpL = await context.newCDPSession(page);
  /** Elements inside the closed "save your answer" card. */
  const inCard = async (selector) => {
    const { root } = await cdpL.send("DOM.getDocument", { depth: -1, pierce: true });
    const find = (n) => (n.nodeName === "AUTOAPPLY-SAVE" ? n.shadowRoots?.[0] : (n.children ?? []).map(find).find(Boolean));
    const shadow = find(root);
    if (!shadow) return [];
    const { nodeIds } = await cdpL.send("DOM.querySelectorAll", { nodeId: shadow.nodeId, selector });
    return Promise.all(nodeIds.map(async (nodeId) => {
      const { object } = await cdpL.send("DOM.resolveNode", { nodeId });
      const call = (fn) => cdpL.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: fn, returnByValue: true }).then((r) => r.result.value);
      return { text: await call("function(){return this.isConnected ? this.innerText : ''}"), call };
    }));
  };
  const cardText = async () => (await inCard(".card"))[0]?.text ?? "";
  const press = async (sel) => (await inCard(sel))[0].call("function(){this.click()}");
  const answerThen = async (act) => { await act(); await page.click("h2"); await page.waitForTimeout(800); };
  const saveWith = async (keywords) => {
    await press(".yes");
    if (keywords !== undefined) await (await inCard("#kw"))[0].call(`function(){this.value=${JSON.stringify(keywords)}}`);
    await press(".save");
    await page.waitForTimeout(1200);
  };
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get("learnedAnswers")).learnedAnswers ?? []);

  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "Other", savedAnswers: true }, learnedAnswers: [] }));
  await page.goto(`${base}/learn.html`);
  await fill();
  await answerThen(() => page.fill("#sn", "260999999"));
  await check("answering a red question asks before saving; No saves nothing", async () => {
    const t = await cardText();
    assert.match(t, /Save your answer for next time\?/);
    assert.match(t, /McGill student ID number/);
    assert.match(t, /260999999/);
    await press(".no");
    await page.waitForTimeout(300);
    assert.equal(await cardText(), "");
    assert.deepEqual(await stored(), []);
  });
  await answerThen(() => page.check("input[name=pp][value=y]"));
  await check("Yes shows suggested keywords you can change, Save stores them", async () => {
    await press(".yes");
    const kw = await (await inCard("#kw"))[0].call("function(){return this.value}");
    assert.equal(kw, "hold, valid, passport");
    const edit = async (sel, value) => (await inCard(sel))[0].call(`function(){this.value=${JSON.stringify(value)};this.dispatchEvent(new Event("input"))}`);
    const matches = async () => (await inCard(".logic"))[0].text;
    assert.equal(await matches(), "✓ Matches: hold AND valid AND passport");
    await edit("#kw", "own or hold, passport");
    await edit("#not", "expired");
    assert.equal(await matches(), "✓ Matches: (own OR hold) AND passport, NOT expired");
    await edit("#kw", "visa");
    assert.equal(await matches(), "Doesn't match this question: visa, NOT expired");
    await edit("#kw", "passport");
    await edit("#not", "");
    await press(".save");
    await page.waitForTimeout(1200);
    const [a] = await stored();
    assert.deepEqual([a.include, a.exclude, a.answer], [[["passport"]], [], "Yes"]);
  });
  await answerThen(() => page.selectOption("#team", "Platform"));
  await saveWith();
  await answerThen(async () => { await page.check("input[name=ar][value=emb]"); await page.check("input[name=ar][value=ml]"); });
  await saveWith("programming areas");
  await answerThen(async () => {
    await page.fill("#hear", "A friend");
    await page.fill("#why", "Because");
    await page.fill("#today", "2026-12-17");
    await page.check("#ok");
  });
  await check("per-application answers, essays, dates and agreements are never offered", async () => {
    assert.equal(await cardText(), "");
    assert.deepEqual((await stored()).map((a) => a.answer), ["Yes", "Platform", "Embedded | Machine learning"]);
  });

  await page.goto(`${base}/learn.html?v2`);
  const rL2 = await fill();
  await check("saved answers fill differently worded questions, marked yellow", async () => {
    assert.equal(await radio("pp"), "y");
    assert.equal(await val("team"), "Platform");
    assert.deepEqual(await page.$$eval("input[name=ar]:checked", (l) => l.map((e) => e.value)), ["emb", "ml"]);
    assert.equal(await val("sn"), "", "declined answer isn't used");
    assert.equal(rL2.learnedUsed, 3);
    assert.equal(item(rL2, "Do you currently have")?.status, "uncertain");
  });

  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "Other", savedAnswers: false } }));
  await page.goto(`${base}/learn.html?v2`);
  const rL3 = await fill();
  await answerThen(() => page.fill("#sn", "1"));
  await check("switched off: saved answers unused and nothing is offered", async () => {
    assert.equal(await radio("pp"), null);
    assert.equal(rL3.learnedUsed, 0);
    assert.equal(await cardText(), "");
  });
  // ---------- saved answers: AND / OR / NOT ----------
  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "LinkedIn", savedAnswers: true },
    learnedAnswers: [{ question: "your public profile", keywords: ["public profile"], originalQuestion: "Your public profile", answer: "from before 0.3.0", source: "example.com", updatedAt: 1 }] }));
  const rulesPage = await context.newPage();
  await rulesPage.goto(`chrome-extension://${new URL(worker.url()).host}/options/index.html`);
  const addRule = async (include, exclude, answer) => {
    await rulesPage.click("#add-answer");
    const card = rulesPage.locator(".answer").last();
    for (const [i, text] of [include, exclude, answer].entries()) await card.locator("input").nth(i).fill(text);
    const line = await card.locator(".logic").textContent();
    await card.locator("input").last().blur();
    return line;
  };
  await check("saved answers: rules written on the settings page, with what they mean shown", async () => {
    assert.equal(await addRule("serve or service, military", "family, spouse", "Yes"), "✓ Matches: (serve OR service) AND military, NOT family, NOT spouse");
    assert.equal(await addRule("first name", "", "Wrong"), "✓ Matches: first name");
    assert.match(await addRule("half done", "", ""), /^Not saved yet: add an answer$/);
    await rulesPage.waitForTimeout(200);
    assert.deepEqual((await stored()).map((a) => [a.include, a.exclude, a.answer]), [
      [[["public profile"]], [], "from before 0.3.0"],
      [[["serve", "service"], ["military"]], ["family", "spouse"], "Yes"],
      [[["first name"]], [], "Wrong"],
    ]);
  });
  await rulesPage.close();
  await page.goto(`${base}/logic.html`);
  const rLogic = await fill();
  await check("saved answers: AND, OR, NOT and word endings", async () => {
    assert.deepEqual([await val("served"), await val("service")], ["Yes", "Yes"]);
    assert.deepEqual([await val("family"), await val("customers")], ["", ""], "NOT family; no military");
    assert.equal(item(rLogic, "Have you ever served")?.status, "uncertain", "always yellow");
  });
  await check("saved answers: a sure built-in answer comes first, a built-in guess doesn't", async () => {
    assert.equal(await val("first"), "Jordan");
    assert.equal(await val("guess"), "from before 0.3.0");
    assert.equal(await val("guess2"), profile.links.github, "no saved answer: the guess stays");
    assert.equal(item(rLogic, "Your online handle")?.status, "uncertain");
  });
  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "LinkedIn", savedAnswers: true }, learnedAnswers: [] }));

  // ---------- signatures and agreements ----------
  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "LinkedIn", savedAnswers: true },
    learnedAnswers: [{ question: "", originalQuestion: "", include: [["ethics"]], exclude: [], answer: "Yes", source: "", updatedAt: 1 }] }));
  await page.goto(`${base}/agreements.html`);
  const rAgree = await fill();
  await check("signatures and agreements are left for you, whatever kind of box", async () => {
    for (const id of ["sign", "bytyping", "certify18", "signdate", "consentdata", "french"]) assert.equal(await val(id), "", id);
    for (const id of ["terms", "understand", "ethics"]) assert.equal(await page.isChecked(`#${id}`), false, id);
    for (const name of ["certifywork", "ethicsyn"]) assert.equal(await radio(name), null, name);
    assert.deepEqual([item(rAgree, "Signature")?.status, item(rAgree, "Signature")?.reason], ["needs-user", "Signatures and agreements are left for you"]);
  });
  await check("ordinary questions next to agreements are still filled", async () => {
    assert.deepEqual([await val("name"), await val("over18"), await radio("work")], ["Jordan Sample", "Yes", "yes"]);
    assert.equal(await page.isChecked("#adult"), true);
    assert.equal(await val("email"), profile.personal.email);
    assert.notEqual(await val("phone"), "", "a phone box that mentions consent still gets the phone number");
  });
  await worker.evaluate(() => chrome.storage.local.set({ settings: { foundVia: "LinkedIn", savedAnswers: true }, learnedAnswers: [] }));

  // ---------- date boxes ----------
  for (const [v, desc] of [["wd", "Workday-style month / year segments"], ["wd-shared", "segments sharing a label that says month"], ["wd-plain", "segments with no markings (by position)"], ["wd-real", "Workday box that spills a full month into the year"], ["readonly", "read-only box with a calendar"], ["masked", "box that only takes key presses"]]) {
    await page.goto(`${base}/dates.html?v=${v}`);
    const rD = await fill();
    if (process.env.DEBUG) console.table(rD.items);
    await check(`dates: ${desc}`, async () => {
      const got = v.startsWith("wd")
        ? await Promise.all(["from-md", "from-yd", "to-md", "to-yd"].map((id) => page.$eval(`#${id}`, (e) => e.textContent)))
        : [await val("from"), await val("to")];
      assert.deepEqual(got, v.startsWith("wd") ? ["05", "2026", "08", "2026"] : ["05/2026", "08/2026"]);
      assert.ok(rD.items.filter((i) => i.status === "needs-user").length === 0, "nothing left red");
    });
  }
  await page.goto(`${base}/dates.html?v=stuck`);
  const rS = await fill();
  await check("dates: a box that refuses typing is red, not skipped, and left empty", async () => {
    const reds = rS.items.filter((i) => i.status === "needs-user");
    assert.deepEqual(reds.map((i) => i.label), ["From", "To"]);
    assert.match(reds[0].reason, /pick/);
    assert.deepEqual([await val("from"), await val("to")], ["", ""]);
  });

  await page.goto(`${base}/dates.html?v=wd-real&pre`);
  const rPre = await fill();
  await check("dates: an existing wrong date (09/2009) is left alone but flagged yellow", async () => {
    const from = rPre.items.find((i) => i.label === "From");
    assert.equal(from.status, "uncertain");
    assert.match(from.reason, /09\/2009.*05\/2026/);
    assert.equal(await page.$eval("#from-yd", (e) => e.textContent), "2009");
  });

  // ---------- Workday-style education ----------
  // ---------- Workday websites ----------
  const urls = () => page.$$eval("[id^=webAddress]", (es) => es.map((e) => e.value));
  await page.goto(`${base}/workday-websites.html`);
  const rWeb = await fill();
  await check("Workday websites: opened with Add, one entry per link, LinkedIn kept in its own box", async () => {
    assert.deepEqual(await urls(), [profile.links.portfolio.value, profile.links.github]);
    assert.equal(await page.$eval("#socialNetworkAccounts--linkedInAccount", (e) => e.value), profile.links.linkedin);
    assert.equal(rWeb.items.find((i) => i.label === "Twitter:")?.status, "skipped", "optional Twitter box not red");
  });
  await check("Workday websites: filling again adds nothing", async () => {
    await fill();
    assert.equal(await page.evaluate(() => window.adds), 2);
    assert.equal((await urls()).length, 2);
  });
  await page.goto(`${base}/workday-websites.html?nolinkedin`);
  await fill();
  await check("Workday websites: no LinkedIn box elsewhere: LinkedIn goes under Websites too", async () => {
    assert.deepEqual(await urls(), [profile.links.portfolio.value, profile.links.github, profile.links.linkedin]);
  });

  // ---------- Workday languages ----------
  const langs = async () => page.evaluate(() => [...document.querySelectorAll("h5")].map((h) =>
    [...h.parentElement.querySelectorAll("button[aria-haspopup], input[type=checkbox]")].map((b) => (b.type === "checkbox" ? (b.checked ? "fluent" : "-") : b.textContent)).join(" | ")));
  await page.goto(`${base}/workday-languages.html`);
  const rLang = await fill();
  await check("Workday languages: one entry per language, each level from its own setting", async () => {
    assert.deepEqual(await langs(), [
      "English | fluent | Fluent | Fluent | Fluent | Fluent",
      "French | fluent | Fluent | Fluent | Fluent | Fluent",
      "Spanish | - | Intermediate | Advanced | Intermediate | Beginner",
    ]);
    assert.equal(await page.evaluate(() => window.adds), 2);
    assert.equal(await page.$eval("#skills", (e) => e.value), "", "skills box isn't a language");
    assert.ok(!rLang.items.some((i) => i.status === "needs-user" && /^lang/.test(i.ruleId ?? "")), "no language box left red");
  });
  await check("Workday languages: filling again adds nothing", async () => {
    await fill();
    assert.equal(await page.evaluate(() => window.adds), 2);
    assert.equal((await langs()).length, 3);
  });
  const SAMPLE_SKILLS = "Java, Python, C, JavaScript, React, Flask, JUnit, Git, Docker, Linux, VS Code, Arduino, Verilog";
  const skillTags = () => page.$$eval("#skill-tags [data-automation-id=promptOption]", (ts) => ts.map((t) => t.textContent).join(", "));
  await check("Workday skills: every skill typed in as a tag, in résumé order", async () => {
    assert.equal(await skillTags(), SAMPLE_SKILLS);
    assert.equal(await page.$eval("#skills", (e) => e.value), "", "nothing half-typed left behind");
    assert.equal(rLang.items.find((i) => i.ruleId === "skills")?.status, "filled");
  });
  await check("Workday skills: filling again types nothing", async () => {
    const searches = await page.evaluate(() => window.skillSearches);
    await fill();
    assert.equal(await page.evaluate(() => window.skillSearches), searches);
    assert.equal(await skillTags(), SAMPLE_SKILLS);
  });
  await page.goto(`${base}/workday-languages.html?numbered`);
  const rNum = await fill();
  await check("Workday languages: numbered levels (5 - Fluent) are picked, Comprehension included", async () => {
    assert.deepEqual(await langs(), [
      "English | fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent",
      "French | fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent | 5 - Fluent",
      "Spanish | - | 4 - Advanced | 3 - Intermediate | 4 - Advanced | 3 - Intermediate | 1 - Beginner",
    ]);
    assert.ok(rNum.items.filter((i) => /^lang/.test(i.ruleId ?? "")).every((i) => i.status === "filled" || i.ruleId === "langFluent"), "all green (Spanish isn't fluent, so that box stays unticked)");
  });
  await page.goto(`${base}/workday-languages.html?preskills=Python,Git`);
  await fill();
  await check("Workday skills: ones already there (from the résumé) aren't added twice", async () => {
    assert.equal(await skillTags(), "Python, Git, Java, C, JavaScript, React, Flask, JUnit, Docker, Linux, VS Code, Arduino, Verilog");
  });
  await page.goto(`${base}/workday-languages.html?skills=catalog`);
  const rCat = await fill();
  await check("Workday skills: from a results list, exact picks (C, not C++ or C#); missing ones listed in yellow", async () => {
    assert.equal(await skillTags(), "Java, Python, C, JavaScript, React, Flask, JUnit, Git, Docker, Linux, Arduino");
    const item = rCat.items.find((i) => i.ruleId === "skills");
    assert.equal(item?.status, "uncertain");
    assert.match(item?.reason ?? "", /VS Code, Verilog/);
  });
  await check("Workday languages: opens the section from its Add button; Mandarin is offered as Chinese; fluent can be yes with Advanced levels", async () => {
    const two = structuredClone(profile);
    two.spokenLanguages = [
      { language: "Korean", overall: "native", speaking: "", reading: "", writing: "" },
      { language: "Mandarin", overall: "beginner", speaking: "", reading: "", writing: "" },
      { language: "French", fluent: true, overall: "advanced", speaking: "advanced", reading: "advanced", writing: "advanced" },
    ];
    await worker.evaluate((p) => chrome.storage.local.set({ profile: p }), two);
    try {
      await page.goto(`${base}/workday-languages.html?add`);
      await fill();
      assert.deepEqual(await langs(), [
        "Korean | fluent | Fluent | Fluent | Fluent | Fluent",
        "Chinese | - | Beginner | Beginner | Beginner | Beginner",
        "French | fluent | Advanced | Advanced | Advanced | Advanced",
      ]);
    } finally {
      await worker.evaluate((p) => chrome.storage.local.set({ profile: p }), profile);
    }
  });

  await page.goto(`${base}/workday-education.html`);
  const rW = await fill();
  if (process.env.DEBUG) console.table(rW.items);
  const text = (sel) => page.$eval(sel, (e) => e.textContent.trim());
  await check("workday: school and field of study searched with Enter and picked", async () => {
    assert.equal(await text("#school-pill"), "Concordia University");
    assert.equal(await text("#fos-pill"), "Computer Engineering");
    assert.equal(await val("school"), "", "no search text left behind");
  });
  await check("workday: year-only From / To boxes", async () => {
    assert.deepEqual([await text("#from-d"), await text("#to-d")], ["2025", "2029"]);
  });
  await check("workday: degree picked, GPA filled, nothing red, never submitted", async () => {
    assert.equal(await text("#degree"), "Bachelors");
    assert.equal(await val("gpa"), "3.7");
    assert.deepEqual(rW.items.filter((i) => i.status === "needs-user" && !/GPA/.test(i.reason ?? "")).map((i) => i.label), []); // the DEC entry has no GPA
    assert.equal(await page.evaluate(() => window.submits), 0);
  });

  await page.goto(`${base}/workday-education.html?add`);
  await fill();
  await check("workday: education that starts as only an Add button is opened and filled", async () => {
    assert.equal(await text("#school-pill"), "Concordia University");
    assert.equal(await text("#fos-pill"), "Computer Engineering");
    assert.deepEqual([await text("#from-d"), await text("#to-d")], ["2025", "2029"]);
    assert.equal(await text("#degree"), "Bachelors");
  });
  await check("workday: ...and the second school is added in the same fill", async () => {
    assert.equal(await text("#school2-pill"), "Dawson College");
    assert.equal(await text("#degree2"), "Associate's Degree/Cegep");
  });

  await page.goto(`${base}/workday-education.html?add&slowdeg`);
  await fill();
  await check("workday: degree list that draws its rows late: the second school is still added in one fill", async () => {
    assert.equal(await text("#school-pill"), "Concordia University");
    assert.equal(await text("#school2-pill"), "Dawson College");
    assert.deepEqual([await text("#degree"), await text("#degree2")], ["Bachelors", "Associate's Degree/Cegep"]);
  });

  for (const [offered, expected] of [
    ["DEC|Associate's Degree|College Diploma", "DEC"],
    ["CEGEP|Associate's Degree|College Diploma", "CEGEP"],
    ["Associate's Degree|College Diploma", "Associate's Degree"],
    ["Associates Degree|College Diploma", "Associates Degree"],
    ["College Diploma", "College Diploma"],
  ]) {
    await page.goto(`${base}/workday-education.html?degrees=${encodeURIComponent(offered)}`);
    await fill();
    await check(`DEC degree, offered ${offered.replaceAll("|", " / ")}: picks ${expected}`, async () => {
      assert.deepEqual([await text("#degree"), await text("#degree2")], ["Bachelors", expected]);
    });
  }

  for (const mode of ["nomatch", "ignore"]) {
    await page.goto(`${base}/workday-education.html?fos=${mode}`);
    const rL = await fill();
    await check(`workday: long Field of Study list (${mode}) settles on the fallback, no endless searching`, async () => {
      assert.equal(await text("#fos-pill"), "Electrical Engineering");
      const item = rL.items.find((i) => i.label === "Field of Study");
      assert.equal(item.status, "uncertain");
      const searches = (await page.evaluate(() => window.searches)).filter((x) => x.startsWith("fos:"));
      assert.ok(searches.length <= 5, `searched ${searches.length} times: ${searches.join(", ")}`);
      if (mode === "nomatch") assert.ok(searches.includes("fos:electrical engineering"), "the fallback was searched for");
    });
  }

  await page.goto(`${base}/workday-education.html`);
  const rTwo = await fill();
  await check("workday: second entry (optional DEC) gets its own school, degree, field and years", async () => {
    assert.deepEqual(
      [await text("#school2-pill"), await text("#degree2"), await text("#fos2-pill"), await text("#from2-d"), await text("#to2-d")],
      ["Dawson College", "Associate's Degree/Cegep", "Pure and Applied Science", "2023", "2025"],
    );
    assert.equal(await text("#degree"), "Bachelors", "the first entry's degree is untouched");
    const schoolSearches = (await page.evaluate(() => window.searches)).filter((x) => x.startsWith("school"));
    assert.deepEqual(schoolSearches, ["school:concordia", "school2:dawson"], "each school searched once (the site picked a lone result itself)");
    assert.deepEqual(rTwo.items.filter((i) => i.status === "needs-user" && !/GPA/.test(i.reason ?? "")).map((i) => i.label), []);
  });

  await page.goto(`${base}/workday-education.html?nopas`);
  const rNo = await fill();
  await check("workday: second entry's field not offered: searched for, then left blank (never the first entry's)", async () => {
    assert.equal(await text("#fos2-pill"), "");
    assert.equal(await val("fos2"), "", "no search text left behind");
    assert.equal(await text("#fos-pill"), "Computer Engineering");
    const fos2 = (await page.evaluate(() => window.searches)).filter((x) => x.startsWith("fos2:"));
    assert.ok(fos2.includes("fos2:pure and applied"), `searched: ${fos2.join(", ")}`);
    assert.ok(!fos2.some((x) => /computer|electrical/.test(x)), "never searched the first entry's answers");
    const item = rNo.items.filter((i) => i.label === "Field of Study")[1];
    assert.equal(item.status, "needs-user");
  });

  await page.goto(`${base}/workday-education.html?nopas&onesci`);
  const rSci = await fill();
  await check("workday: a one-word alias ('Science') never picks 'Actuarial Science'", async () => {
    assert.equal(await text("#fos2-pill"), "");
    assert.equal(await val("fos2"), "", "no search text left behind");
    assert.deepEqual(await page.evaluate(() => window.removed), ["Actuarial Science"], "the site's own pick was taken back");
    const item = rSci.items.filter((i) => i.label === "Field of Study")[1];
    assert.equal(item.status, "needs-user", item.reason);
  });

  // ---------- searchable dropdowns ----------
  await page.goto(`${base}/searchable.html`);
  const r3 = await fill();
  if (process.env.DEBUG) console.table(r3.items);
  console.log(`\nSearchable form: Filled ${r3.filled} of ${r3.total} · ${r3.needsUser} need you · ${r3.uncertain} to check\n`);
  const picked = () => page.evaluate(() => window.picked);

  await check("types, waits for results and picks from the list", async () => {
    const p = await picked();
    assert.equal(p.city, "Montréal, Quebec, Canada");
    assert.equal(p.country, "Canada");
    assert.equal(p.school0, "Concordia University");
    assert.equal(p.degree0, "Bachelor's Degree");
    assert.equal(p.program0, "Engineering - Computer", "found through an alias");
  });
  await check("no match: search text cleared and left for user", async () => {
    assert.equal(await val("nomatch"), "");
    assert.equal(item(r3, "Pronouns")?.status, "needs-user");
  });
  await check("no DEC option: no second school, no list left open", async () => {
    assert.equal(await page.$("#school1"), null);
    assert.equal(await page.locator("[role=listbox]").count(), 0);
  });
  await page.goto(`${base}/searchable.html?dec`);
  await fill();
  await check("DEC option: second school picked from the lists", async () => {
    const p = await picked();
    assert.equal(p.school1, "Dawson College");
    assert.equal(p.degree1, "College Diploma (DEC)");
    assert.equal(p.program1, "Pure and Applied Science");
    assert.equal(await page.$("#school2"), null);
  });

  await page.goto(`${base}/searchable.html?noprogram`);
  const r4 = await fill();
  await check("program not offered: second choice picked and marked yellow", async () => {
    assert.equal((await picked()).program0, "Electrical Engineering");
    assert.equal(item(r4, "Program")?.status, "uncertain");
  });

  // ---------- report panel (closed shadow root, so read it through the debugger) ----------
  await page.setViewportSize({ width: 1000, height: 500 });
  await page.goto(`${base}/application.html`);
  await fill();
  const cdp = await context.newCDPSession(page);
  const inPanel = async (selector, tag = "AUTOAPPLY-PANEL") => {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const find = (n) => (n.nodeName === tag ? n.shadowRoots[0] : (n.children ?? []).map(find).find(Boolean));
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: find(root).nodeId, selector });
    return Promise.all(
      nodeIds.map(async (nodeId) => {
        const { object } = await cdp.send("DOM.resolveNode", { nodeId });
        const call = (fn) => cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: fn, returnByValue: true }).then((r) => r.result.value);
        return { text: await call("function(){return this.innerText}"), visible: await call("function(){return this.getClientRects().length > 0}"), box: await call("function(){const r = this.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, mark: this.firstElementChild?.getAttribute('class') }}"), click: () => call("function(){this.click()}") };
      }),
    );
  };
  await check("panel lists what's left, red before yellow", async () => {
    assert.equal((await inPanel(".status"))[0].text, "Filled 23 of 27 fields · 4 need you · 2 to check");
    const items = await inPanel(".item");
    assert.equal(items.length, 6);
    assert.match(items.at(-1).text, /Guessed from nearby text/);
  });
  await check("a circle beside each field, not on top of it; checkboxes have it on the left, away from their text", async () => {
    const dots = (await inPanel(".box", "AUTOAPPLY-HIGHLIGHTS")).map((d) => d.box);
    const dotOf = async (sel, side) => {
      const f = await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
      return dots.find((d) => d.top < f.bottom && d.bottom > f.top && (side === "right" ? d.left >= f.right && d.left < f.right + 12 : d.right <= f.left && d.right > f.left - 12));
    };
    assert.equal((await dotOf("#fn", "right"))?.mark, "dot filled");
    assert.equal((await dotOf("#gh", "right"))?.mark, "dot uncertain");
    assert.equal((await dotOf("#why", "right"))?.mark, "dot needs-user");
    assert.equal((await dotOf("#cert", "left"))?.mark, "dot needs-user");
  });
  await check("the panel leaves the bottom of the page free for the site's Next button", async () => {
    const { bottom } = (await inPanel(".panel"))[0].box;
    assert.ok((await page.evaluate(() => innerHeight)) - bottom >= 90);
  });
  await check("clicking an item jumps to the field; answering it updates the list", async () => {
    await (await inPanel(".item")).find((i) => i.text.startsWith("Why do you want")).click();
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => document.activeElement.id), "why");
    assert.ok(await page.$eval("#why", (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    await page.keyboard.type("Because");
    assert.equal((await inPanel(".status"))[0].text, "Filled 24 of 27 fields · 3 need you · 2 to check");
    assert.equal((await inPanel(".item")).length, 5);
  });
  // ---------- circles for groups of choices ----------
  await page.goto(`${base}/radios.html`);
  await fill();
  await check("Yes / No groups: the circle is beside the question, never beside or on one of the choices", async () => {
    const dots = (await inPanel(".box", "AUTOAPPLY-HIGHLIGHTS")).map((d) => d.box);
    assert.equal(dots.length, 5);
    const where = await page.evaluate(() => [1, 2, 3, 4, 5].map((n) => {
      const flat = (r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(`#q${n} span:not(.sr):not([style])`) ?? document.getElementById(`q${n}`));
      return { line: flat([...range.getClientRects()].at(-1)), choices: [...document.querySelectorAll(`[name=r${n}]`)].map((i) => flat(i.parentElement.getBoundingClientRect())) };
    }));
    where.forEach(({ line, choices }, i) => {
      const dot = dots.find((d) => (d.top + d.bottom) / 2 > line.top && (d.top + d.bottom) / 2 < line.bottom);
      assert.ok(dot, `question ${i + 1}: circle on the question's last line`);
      const gap = i === 2 ? line.left - dot.right : dot.left - line.right; // 3: choices follow on the same line, so it goes before
      assert.ok(gap >= 0 && gap < 30, `question ${i + 1}: right next to the text (${gap}px)`);
      if (i === 1) assert.ok(gap >= 14, "clear of the * added by CSS");
      assert.ok(!choices.some((c) => c.left < dot.right && c.right > dot.left && c.top < dot.bottom && c.bottom > dot.top), `question ${i + 1}: not on a choice`);
    });
  });
  // ---------- Stop button ----------
  const stopVisible = async () => (await inPanel(".stop"))[0].visible;
  const pressPanel = async (sel) => (await inPanel(sel))[0].click();
  const fillEnds = async () => { while (await stopVisible()) await page.waitForTimeout(100); };
  const defaultPanel = async () => {
    assert.equal(await stopVisible(), false, "Stop is hidden again");
    assert.equal((await inPanel(".status"))[0].text, "", "no report");
    assert.equal((await inPanel(".item")).length, 0);
    assert.equal(await page.$("autoapply-highlights"), null, "no circles");
  };
  await page.goto(`${base}/workday-languages.html`);
  await pressPanel(".pill");
  await check("Stop button: shown only while filling; ends the fill at once, back to the default panel", async () => {
    await defaultPanel();
    await pressPanel(".fill");
    assert.equal(await stopVisible(), true);
    assert.equal((await inPanel(".fill"))[0].visible, false, "Stop takes the place of Fill");
    const tags = () => page.$$eval("#skill-tags [data-automation-id=promptOption]", (ts) => ts.length);
    await page.waitForSelector("#skill-tags [data-automation-id=promptOption]", { state: "attached" });
    await pressPanel(".stop");
    await defaultPanel();
    await page.waitForTimeout(1500);
    const soFar = await tags();
    assert.ok(soFar < 13, "stopped partway through the skills");
    await page.waitForTimeout(1500);
    assert.equal(await tags(), soFar, "nothing more is typed");
    assert.equal(await val("skills"), "", "nothing half-typed left behind");
    await defaultPanel();
  });
  await check("Stop button: filling again finishes the job as usual", async () => {
    await pressPanel(".fill");
    await fillEnds();
    assert.equal((await inPanel(".status"))[0].text, "Filled 18 of 18 fields");
    assert.equal(await page.evaluate(() => window.adds), 2, "no extra language entry");
    assert.equal(await page.$$eval("#skill-tags [data-automation-id=promptOption]", (ts) => ts.length), 13);
  });
  await page.goto(`${base}/workday-education.html?nopas&onesci`);
  await pressPanel(".pill");
  await check("Stop button: a search already sent leaves no half-typed text and no wrong pick", async () => {
    await pressPanel(".fill");
    // Enter was just pressed on "science": the site is about to choose "Actuarial Science" by itself.
    await page.waitForFunction(() => window.searches.includes("fos2:science"), null, { polling: 20 });
    await pressPanel(".stop");
    await defaultPanel();
    await page.waitForTimeout(2000);
    assert.equal(await val("fos2"), "");
    assert.equal(await text("#fos2-pill"), "");
  });

  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  if (HEADED) {
    console.log("\nBrowser left open for inspection. Press Ctrl+C to exit.");
    await new Promise(() => {});
  }
} finally {
  if (!HEADED) {
    await context.close();
    server.close();
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
