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
  // Close the settings tab opened on install.
  await new Promise((r) => setTimeout(r, 500));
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
  const inPanel = async (selector) => {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const find = (n) => (n.nodeName === "AUTOAPPLY-PANEL" ? n.shadowRoots[0] : (n.children ?? []).map(find).find(Boolean));
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: find(root).nodeId, selector });
    return Promise.all(
      nodeIds.map(async (nodeId) => {
        const { object } = await cdp.send("DOM.resolveNode", { nodeId });
        const call = (fn) => cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: fn, returnByValue: true }).then((r) => r.result.value);
        return { text: await call("function(){return this.innerText}"), click: () => call("function(){this.click()}") };
      }),
    );
  };
  await check("panel lists what's left, red before yellow", async () => {
    assert.equal((await inPanel(".status"))[0].text, "Filled 23 of 27 fields · 4 need you · 2 to check");
    const items = await inPanel(".item");
    assert.equal(items.length, 6);
    assert.match(items.at(-1).text, /Guessed from nearby text/);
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
