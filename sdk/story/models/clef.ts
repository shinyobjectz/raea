// Clef as the zero-shot baseline for the story decision model: the same states and typed questions
// (models/decide-rows.ts), answered by Cloudflare's decision models on Workers AI, normalised to per-option
// probabilities like every other model's predictions (decide-score.ts reads them alike).
//   bun models/clef.ts [--model ID] [--split test] [--limit 200] [--jobs 8]
// --model is one of raea.clef's ids (zoo/ids.tsv), clef-flash by default; the zoo's Workers AI client asks it.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { raea } from "../../../zoo/ids.ts";
import { clef, clefUsd } from "../../../zoo/providers/cloudflare/workers-ai.ts";

type J = Record<string, any>;
const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MODEL = arg("--model", raea.clef.cloudflare_flash), SPLIT = arg("--split", "test"), LIMIT = +arg("--limit", "200"), JOBS = +arg("--jobs", "8");
const DIR = arg("--rows", join(homedir(), ".vd/story/rows/decide")).replace(/^~/, homedir());
export const keyOf = (r: J) => `${r.i}:${r.kind}:${r.at}:${r.as}`;
/** Clef's answer to one question as {option: probability}. */
export function probsOf(q: J, a: J): Record<string, number> {
  if (!a) return {};
  if (q.type === "noul") { const p = typeof a.noul === "number" ? a.noul : 0.5; return { no: 1 - p, yes: p }; }
  return a.probabilities ?? {};
}

const rows: J[] = readFileSync(join(DIR, `${SPLIT}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((_, j, all) => j % Math.max(1, Math.floor(all.length / LIMIT)) === 0).slice(0, LIMIT);
const out = join(DIR, `pred-${MODEL}-${SPLIT}.jsonl`);
const done = new Set(existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).key) : []);
let usd = 0, n = 0, failed = 0;
const queue = rows.filter((r) => !done.has(keyOf(r)));
async function one(r: J) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const t = Date.now();
    const result = await clef(MODEL, { state: r.state, questions: r.questions }).catch((e: Error) => ({ failed: e.message }));
    if (result.failed) { if (attempt === 2) { failed++; console.error("failed", keyOf(r), result.failed); } continue; }
    usd += clefUsd(result);
    const probs = Object.fromEntries(Object.entries(r.questions as J).map(([id, q]) => [id, probsOf(q, result.answers?.[id])]));
    appendFileSync(out, JSON.stringify({ key: keyOf(r), probs, secs: (Date.now() - t) / 1000 }) + "\n");
    if (++n % 25 === 0) console.log(`${n}/${queue.length}, $${usd.toFixed(3)}`);
    return;
  }
}
const it = queue[Symbol.iterator]();
await Promise.all(Array.from({ length: JOBS }, async () => { for (let x = it.next(); !x.done; x = it.next()) await one(x.value); }));
console.log(`done: ${n} answered, ${failed} failed, spent $${usd.toFixed(3)} -> ${out}`);
