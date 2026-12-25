// Draws the toolbar icons in public/icons/ from the logo in src/shared/logo.ts.
// Run with `npm run icons` after changing the logo (needs Node 22.18+ and Playwright's Chromium).
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { logoSvg } from "../src/shared/logo.ts";

const OUT = resolve(import.meta.dirname, "..", "public", "icons");
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  // Solid behind the tint: an icon can't tell whether the toolbar is light or dark.
  await page.setContent(`<style>
    body { margin: 0; }
    div { width: ${size}px; height: ${size}px; box-sizing: border-box; border-radius: 22%; display: grid; place-items: center; color: #123c9c; --aa-tick: #e23a52;
      border: ${Math.max(1, size / 64)}px solid #a9bff5;
      background: linear-gradient(180deg, #ffffff8c, #ffffff0d 50%), linear-gradient(50deg, #c0d6ff 35%, #d8cff2 68%, #ffb9c0), #fff; }
    svg { width: ${size < 32 ? 96 : 84}%; height: ${size < 32 ? 96 : 84}%; }
  </style><div>${logoSvg(size <= 32)}</div>`);
  await page.screenshot({ path: join(OUT, `icon-${size}.png`), omitBackground: true });
}
await browser.close();
console.log(`Wrote ${OUT}`);
