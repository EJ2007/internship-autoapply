// Try the extension on a real page with the FAKE sample profile and print the report.
// Never submits anything.  Usage: node test/probe.mjs <url> [--headed]
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const url = process.argv[2];
const HEADED = process.argv.includes("--headed");
if (!url) {
  console.error("Usage: node test/probe.mjs <url> [--headed]");
  process.exit(1);
}

const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: !HEADED,
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const profile = JSON.parse(await readFile(join(ROOT, "examples", "sample-profile.json"), "utf8"));
  await worker.evaluate((p) => chrome.storage.local.set({ profile: p, settings: { foundVia: "LinkedIn" } }), profile);
  for (const p of context.pages()) if (p.url().startsWith("chrome-extension://")) await p.close();

  const page = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2500); // let SPA forms render
  console.log("Landed on:", page.url());

  const report = await worker.evaluate(async () => {
    for (let i = 0; i < 50; i++) {
      for (const tab of await chrome.tabs.query({})) {
        try {
          const r = await chrome.tabs.sendMessage(tab.id, { type: "fill" });
          if (r) return r;
        } catch {}
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return { error: "content script never answered" };
  });
  if (report.error) console.log(report.error);
  else {
    console.table(report.items.map(({ label, status, reason, ruleId, value }) => ({ label, status, rule: ruleId ?? "", value: value ?? reason ?? "" })));
    console.log(`Filled ${report.filled} of ${report.total} · ${report.needsUser} need you · ${report.uncertain} to check`);
  }
  const shot = process.argv.find((a) => a.startsWith("--shot="))?.slice(7);
  if (shot) await page.screenshot({ path: shot, fullPage: true });
  if (HEADED) await new Promise(() => {});
} finally {
  if (!HEADED) await context.close();
}
