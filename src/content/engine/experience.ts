import { matchField } from "./match";
import { get, str } from "./profile";
import { segmentPart } from "./question";
import type { RuleContext } from "./rules";
import type { Field } from "./scan";
import { normalize } from "./text";

/** A job block holding a job that isn't in the profile: leave it alone. */
export const OTHER_JOB = -1;

export interface JobPlan {
  /** Which profile job each field belongs to (an index, or OTHER_JOB). */
  jobOf: Map<Field, number>;
  blocks: number;
  /** The next profile job with no block on the page, or null when there's none to add. */
  next: number | null;
}

const BLOCK_RULES = new Set(["jobTitle", "jobCompany", "jobLocation", "jobStart", "jobEnd", "jobDescription"]);

const similar = (a: string, b: string) => a.length > 3 && b.length > 3 && (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `));

/**
 * Split the work experience part of the form into blocks, one per job, and
 * decide which job goes where. Blocks the site already filled (from the résumé)
 * keep their job; empty ones take the remaining jobs in profile order.
 */
export function planJobs(fields: Field[], ctx: RuleContext, valueOf: (f: Field) => string): JobPlan {
  const blocks: { fields: Field[]; title: string; company: string }[] = [];
  let seen = new Set<string>();
  for (const f of fields) {
    const m = matchField(f, ctx);
    if (("unmatched" in m ? m.section : m.rule.section) !== "experience") continue;
    if (!("unmatched" in m) && BLOCK_RULES.has(m.rule.id)) {
      // The same question again means the next job's block has started.
      // The month and year boxes of one date share a question but are one answer.
      const key = `${m.rule.id}|${m.question}|${segmentPart(f.el) ?? ""}`;
      if (!blocks.length || seen.has(key)) {
        blocks.push({ fields: [], title: "", company: "" });
        seen = new Set();
      }
      seen.add(key);
      const block = blocks[blocks.length - 1];
      if (m.rule.id === "jobTitle") block.title ||= normalize(valueOf(f));
      if (m.rule.id === "jobCompany") block.company ||= normalize(valueOf(f));
    }
    blocks[blocks.length - 1]?.fields.push(f);
  }

  const list = get(ctx.profile, "experience");
  const jobs = (Array.isArray(list) ? list : []).map((_, i) => ({
    title: normalize(str(ctx.profile, `experience.${i}.title`) ?? ""),
    company: normalize(str(ctx.profile, `experience.${i}.company`) ?? ""),
  }));
  const free = new Set(jobs.keys());
  const assigned = blocks.map((b) => {
    if (!b.title && !b.company) return null;
    const open = [...free];
    const fits = (i: number) => (!b.company || similar(b.company, jobs[i].company)) && (!b.title || similar(b.title, jobs[i].title));
    // Same employer with a reworded title is still the same job; a same title elsewhere isn't.
    const hit = open.find(fits) ?? open.find((i) => b.company && similar(b.company, jobs[i].company));
    if (hit === undefined) return OTHER_JOB;
    free.delete(hit);
    return hit;
  });

  const jobOf = new Map<Field, number>();
  blocks.forEach((b, n) => {
    let job = assigned[n];
    if (job === null) {
      job = [...free][0] ?? jobs.length;
      free.delete(job);
    }
    for (const f of b.fields) jobOf.set(f, job);
  });
  const known = !assigned.includes(OTHER_JOB);
  return { jobOf, blocks: blocks.length, next: known ? ([...free][0] ?? null) : null };
}
