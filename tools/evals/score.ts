// One function at one prompt over eval rows, offline: each row's input asked of the function (with a candidate prompt
// in its own's place, GEPA's: tools/evals/optimize.py), each answer scored by the function's own metric, with feedback
// a reflection model reads. Never a gate, never in a run. Each call's cost goes to antsy spend as the eval layer's, and
// no row is asked when the layer's month is at or over its cap (spend.ts: read with raea cloud's flags, --key needed).
//
//   bun tools/evals/score.ts FN --key KEY|@FILE [--workspace WS] [--api URL] [--rows ROWS.jsonl] [--split S]
//       [--system CANDIDATE.txt] [--out SCORES.jsonl] [--cap 2] [--jobs 8]
//
// ROWS.jsonl holds eval rows ({id, split, input, expect, attach?}, zoo/fns/<fn>/evals.jsonl's shape); without it, the
// function's own eval set (zoo/fns/<fn>/evals.jsonl, read by apps/app/host/evals/fns.ts rows), --split S of it. A candidate replaces the
// function's [system] text only; it's versioned by content hash, `<fn's version>+<sha256 of the text, 8 hex>`. A row's
// score is 0-1: story.extract's eventsF1 (sdk/story/eval/extract.ts, whose expect is the gold story), else 1 when the
// answer holds the row's expect (apps/app/host/evals/fns.ts misses) and 0 when it doesn't. Out, one line a row:
// {id, score, feedback, out, version, usd}, then a last line {done, mean, usd}.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { misses, rows as evalRows } from "../../apps/app/host/evals/fns.ts";
import { feedbackOne, scoreOne } from "../../sdk/story/eval/extract.ts";
import { ALL } from "../../zoo/fns.ts";
import { call, FnError, type Fn } from "../../zoo/providers/fns.ts";
import { beforeSpending, cloudFlags, logSpend } from "./spend.ts";

type J = Record<string, any>;
export type Row = { id: string; split?: string; input: J; expect: unknown; attach?: J[] };
export type Scored = { id: string; score: number; feedback: string[]; failed?: boolean; out: unknown; version: string; usd: number; parts?: Record<string, number> };

/** A function's own metric: the row's score and what a reader needs to improve it. */
const METRICS: Record<string, (expect: unknown, out: unknown) => { score: number; feedback: string[]; parts?: Record<string, number> }> = {
  "story.extract": (expect, out) => {
    const parts = scoreOne(String(expect), (out ?? null) as J | null);
    return { score: parts.eventsF1, feedback: feedbackOne(String(expect), (out ?? null) as J | null), parts };
  },
};
const held = (expect: unknown, out: unknown) => { const m = misses(expect, out); return { score: m.length ? 0 : 1, feedback: m }; };

/** The function with a candidate [system] text in its own's place, versioned by the text's hash. */
export function withSystem<I, O>(fn: Fn<I, O>, system?: string): Fn<I, O> {
  if (system === undefined || system === fn.system) return fn;
  return { ...fn, system, version: `${fn.version}+${createHash("sha256").update(system).digest("hex").slice(0, 8)}` };
}

export async function score(fnId: string, rows: Row[], o: { system?: string; cap?: number; jobs?: number; out?: string } = {}) {
  const base = (ALL as readonly Fn<J, unknown>[]).find((f) => f.id === fnId);
  if (!base) throw new Error(`score: ${fnId} isn't one of ${ALL.map((f) => f.id).join(", ")}`);
  const fn = withSystem(base, o.system), metric = METRICS[fnId] ?? held, cap = o.cap ?? 2;
  const done: Scored[] = [];
  let spent = 0, capped = false;
  const it = rows[Symbol.iterator]();
  await Promise.all(Array.from({ length: o.jobs ?? 8 }, async () => {
    for (let x = it.next(); !x.done; x = it.next()) {
      if (spent >= cap) { capped = true; break; }
      const r = x.value;
      let s: Scored;
      try {
        const c = await call(fn, r.input as J, { title: `evals score ${fn.id}`, ...(r.attach ? { attach: r.attach } : {}) });
        spent += c.usd;
        s = { id: r.id, ...metric(r.expect, c.out), out: c.out, version: c.version, usd: c.usd };
      } catch (e) {
        if (!(e instanceof FnError)) throw e;
        spent += e.usd;
        s = { id: r.id, score: 0, failed: true, feedback: [`no answer: ${e.message.slice(0, 400)}`], out: e.raw.slice(0, 2000), version: fn.version, usd: e.usd };
      }
      done.push(s);
      if (o.out) appendFileSync(o.out, JSON.stringify(s) + "\n");
    }
  }));
  logSpend(spent, `evals score ${fn.version} (${fn.model}), ${done.length} rows`);
  if (capped) throw new Error(`score: STOPPED at the $${cap} cap with ${rows.length - done.length} of ${rows.length} rows not asked`);
  return { version: fn.version, scored: done, mean: done.reduce((a, s) => a + s.score, 0) / Math.max(1, done.length), usd: spent };
}

if (import.meta.main) {
  const [fnId, ...rest] = process.argv.slice(2);
  const flag = (k: string, d = "") => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : d);
  const rows = (flag("--rows") ? readFileSync(flag("--rows"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : (evalRows(fnId) as Row[]))
    .filter((r) => !flag("--split") || r.split === flag("--split"));
  const system = flag("--system") ? readFileSync(flag("--system"), "utf8") : undefined;
  await beforeSpending(cloudFlags(rest));
  const r = await score(fnId, rows, { system, cap: Number(flag("--cap", "2")), jobs: Number(flag("--jobs", "8")), out: flag("--out") || undefined });
  const last = { done: r.scored.length, version: r.version, mean: r.mean, usd: r.usd };
  if (flag("--out")) appendFileSync(flag("--out"), JSON.stringify(last) + "\n");
  console.log(JSON.stringify(last));
}
