// A zoo prompt function run over a story model's labelled rows (models/rows.ts), its answers written as predictions
// that models/score.ts scores like any other model's: pred-fn-<version>-r<run>-<split>.jsonl beside the rows, each line
// with the version that answered, its cost, tokens and time (a call that failed scores nothing: its pred is empty, the
// start of its raw answer kept beside it). A run already written is resumed, never asked twice. It
// never passes --cap (dollars): a call starts only while what's spent, plus --worst (the dearest one call can be: an
// answer cut off at max_tokens) for each call still out, stays under it; short of the rows, it stops loudly.
//
//   bun models/fn-rows.ts extract --split val --limit 50 --run 1 [--cap 1] [--worst 0.12] [--jobs 8] [--rows ~/.vd/story/rows]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { storyExtract, storyExtractFn } from "../../../zoo/fns.ts";
import { FnError } from "../../../zoo/providers/fns.ts";

type J = Record<string, any>;
const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TASK = process.argv[2];
const ROWS = arg("--rows", join(homedir(), ".vd/story/rows")).replace(/^~/, homedir());
const SPLIT = arg("--split", "val"), LIMIT = Number(arg("--limit", "0")), RUN = arg("--run", "1");
const CAP = Number(arg("--cap", "1")), WORST = Number(arg("--worst", "0.12")), JOBS = Number(arg("--jobs", "8"));

// each task the zoo has a function for: the function's version and how a row asks it
const TASKS: Record<string, { version: string; ask: (r: J) => ReturnType<typeof storyExtract> }> = {
  extract: { version: storyExtractFn.version, ask: (r) => storyExtract({ script: r.prompt }, { title: "story-fn-rows" }) },
};
const task = TASKS[TASK];
if (!task) throw new Error(`fn-rows: no zoo function for ${TASK}; one of ${Object.keys(TASKS).join(", ")}`);

const rows: J[] = readFileSync(join(ROWS, TASK, `${SPLIT}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const chosen = LIMIT ? rows.slice(0, LIMIT) : rows;
const keyOf = (r: J) => `${r.i}:${r.at ?? r.kind ?? ""}`;
const out = join(ROWS, TASK, `pred-fn-${task.version}-r${RUN}-${SPLIT}.jsonl`);
const done = new Set(existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).key) : []);
const todo = chosen.filter((r) => !done.has(keyOf(r)));
console.log(`fn-rows: ${task.version} on ${todo.length} of ${chosen.length} ${SPLIT} rows (run ${RUN}, cap $${CAP}) -> ${out}`);

let spent = 0, outstanding = 0, n = 0, failed = 0, capped = false;
async function one(r: J) {
  const t = performance.now(), base = { key: keyOf(r), i: r.i, at: r.at, kind: r.kind };
  try {
    const c = await task.ask(r);
    spent += c.usd;
    appendFileSync(out, JSON.stringify({ ...base, pred: JSON.stringify(c.out), version: c.version, usd: c.usd, tokensIn: c.tokensIn, tokensOut: c.tokensOut, tries: c.tries, secs: c.ms / 1000 }) + "\n");
  } catch (e) {
    if (!(e instanceof FnError)) throw e;
    spent += e.usd;
    failed++;
    appendFileSync(out, JSON.stringify({ ...base, pred: "", raw: e.raw.slice(0, 2000), version: e.version, usd: e.usd, tries: e.tries, secs: (performance.now() - t) / 1000, error: `${e.kind}: ${e.errors.slice(0, 3).join("; ")}` }) + "\n");
  }
  if (++n % 25 === 0) console.log(`${n}/${todo.length}, ${failed} failed, $${spent.toFixed(3)}`);
}
const it = todo[Symbol.iterator]();
await Promise.all(Array.from({ length: JOBS }, async () => {
  for (let x = it.next(); !x.done; x = it.next()) {
    if (spent + (outstanding + 1) * WORST > CAP) { capped = true; break; }
    outstanding++;
    await one(x.value).finally(() => outstanding--);
  }
}));
console.log(`fn-rows: ${n} asked, ${failed} failed, $${spent.toFixed(4)} spent -> ${out}`);
if (capped) { console.error(`fn-rows: STOPPED at the $${CAP} cap with ${todo.length - n} rows not asked`); process.exit(3); }
