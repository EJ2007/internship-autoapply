// Packs the built extension into release/internship-autoapply.zip, for people who
// just want to use it. Run with `npm run package` (macOS / Linux: uses the `zip` command).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const NAME = "internship-autoapply";
const OUT = join(ROOT, "release", `${NAME}.zip`);
/** Everything that goes in the zip. Nothing else is ever added (personal/ least of all). */
const CONTENTS = {
  dist: "extension",
  "examples/blank-profile.json": "blank-profile.json",
  "examples/sample-profile.json": "sample-profile.json",
  "docs/HOW-TO-INSTALL.txt": "HOW-TO-INSTALL.txt",
  LICENSE: "LICENSE.txt",
};

if (!existsSync(join(ROOT, "dist", "manifest.json"))) {
  console.error("dist/ not found. Run `npm run build` first.");
  process.exit(1);
}
const staging = mkdtempSync(join(tmpdir(), "autoapply-"));
try {
  const skipJunk = (src) => basename(src) !== ".DS_Store";
  for (const [from, to] of Object.entries(CONTENTS)) cpSync(join(ROOT, from), join(staging, NAME, to), { recursive: true, filter: skipJunk });
  mkdirSync(join(ROOT, "release"), { recursive: true });
  rmSync(OUT, { force: true });
  execFileSync("zip", ["-qrX", OUT, NAME], { cwd: staging });
  console.log(`Wrote ${OUT}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
