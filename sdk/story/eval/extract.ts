// The eval of zoo/fns/story.extract (plan: prompt functions and evals): a script read back into a story, scored with
// raea/story's own reader and checks against the story it was written from. Offline, never a gate.
//
//   bun eval/extract.ts rows  [--in ~/.vd/story]           stories.jsonl -> rows/extract/{train,val,test}.jsonl
//   bun eval/extract.ts ask   --split val [--limit 50] [--run 1] [--cap 1] [--worst 0.12] [--jobs 8]
//   bun eval/extract.ts score [--split val]
//
// A row is { i, kind, prompt, answer }: kind "script" (the beats as a person writes them) or "lines" (the spoken words
// alone, a transcript's view); answer is the story as the function answers it (no words on screen: those are its input).
// The split is by story (one in ten test, one in ten val), so a held-out number is on stories never seen. `ask` writes
// pred-fn-<version>-r<run>-<split>.jsonl beside the rows and resumes a run already written; a call starts only while
// what's spent, plus --worst for each call still out, stays under --cap (dollars), and short of the rows it stops loudly.
// `score` reads every pred-*.jsonl for the split:
//   valid (reads back with no reference errors), holds (checkStory finds no error), beats (the beat count matches),
//   eventsF1 (each gold event matched by its words), arc (each beat's turn sign agrees)
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { storyExtract, storyExtractFn } from "../../../zoo/fns.ts";
import { FnError } from "../../../zoo/providers/fns.ts";
import { checkStory, fromData, scriptOf, type AnyStory } from "../src/index.ts";

type J = Record<string, any>;
const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const home = (p: string) => p.replace(/^~/, homedir());
const IN = home(arg("--in", join(homedir(), ".vd/story")));
const ROWS = home(arg("--rows", join(IN, "rows"))), DIR = join(ROWS, "extract");
const SPLIT = arg("--split", "val");
const read = (p: string): J[] => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const keyOf = (r: J) => `${r.i}:${r.kind ?? ""}`;

/** A story's split by its index: one in ten test, one in ten val, the rest train. */
const split = (i: number) => { const h = (Math.imul(i + 1, 2654435761) >>> 0) % 10; return h === 0 ? "test" : h === 1 ? "val" : "train"; };
const speaker = (k: string) => (k === "narrator" ? "NARRATOR" : k.replace(/([a-z])([A-Z])/g, "$1 $2").toUpperCase());
/** The story as the function answers it: everything but the words on screen. */
const bare = (s: J): J => ({
  ...(s.title ? { title: s.title } : {}), ...(s.idea ? { idea: s.idea } : {}),
  values: s.values, facts: s.facts ?? {}, agents: s.agents, world: s.world,
  tellings: { main: s.tellings.main.map(({ onScreen: _o, says: _s, id: _i, ...b }: J) => b) },
});

function rows() {
  const out: Record<string, J[]> = {};
  for (const d of read(join(IN, "stories.jsonl"))) {
    const s = d.story, beats: J[] = s?.tellings?.main ?? [];
    if (!beats.length) continue;
    const sp = (out[split(d.i)] ??= []), answer = JSON.stringify(bare(s));
    sp.push({ i: d.i, kind: "script", prompt: scriptOf(beats), answer });
    const spoken = beats.flatMap((b) => (b.says ?? []).map((l: J) => `${speaker(l.who)}: ${l.says}`));
    if (spoken.length >= 2) sp.push({ i: d.i, kind: "lines", prompt: spoken.join("\n"), answer });
  }
  mkdirSync(DIR, { recursive: true });
  for (const [sp, rs] of Object.entries(out)) writeFileSync(join(DIR, `${sp}.jsonl`), rs.map((x) => JSON.stringify(x)).join("\n") + "\n");
  console.log(`rows: ${Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(", ")} -> ${DIR}`);
}

async function ask() {
  const LIMIT = Number(arg("--limit", "0")), RUN = arg("--run", "1");
  const CAP = Number(arg("--cap", "1")), WORST = Number(arg("--worst", "0.12")), JOBS = Number(arg("--jobs", "8"));
  const all = read(join(DIR, `${SPLIT}.jsonl`)), chosen = LIMIT ? all.slice(0, LIMIT) : all;
  const out = join(DIR, `pred-fn-${storyExtractFn.version}-r${RUN}-${SPLIT}.jsonl`);
  const done = new Set(read(out).map((p) => p.key));
  const todo = chosen.filter((r) => !done.has(keyOf(r)));
  console.log(`ask: ${storyExtractFn.version} on ${todo.length} of ${chosen.length} ${SPLIT} rows (run ${RUN}, cap $${CAP}) -> ${out}`);
  let spent = 0, outstanding = 0, n = 0, failed = 0, capped = false;
  const one = async (r: J) => {
    const t = performance.now(), base = { key: keyOf(r), i: r.i, kind: r.kind };
    try {
      const c = await storyExtract({ script: r.prompt }, { title: "story-extract-eval" });
      spent += c.usd;
      appendFileSync(out, JSON.stringify({ ...base, pred: JSON.stringify(c.out), version: c.version, usd: c.usd, tokensIn: c.tokensIn, tokensOut: c.tokensOut, tries: c.tries, secs: c.ms / 1000 }) + "\n");
    } catch (e) {
      if (!(e instanceof FnError)) throw e;
      spent += e.usd; failed++;
      appendFileSync(out, JSON.stringify({ ...base, pred: "", raw: e.raw.slice(0, 2000), version: e.version, usd: e.usd, tries: e.tries, secs: (performance.now() - t) / 1000, error: `${e.kind}: ${e.errors.slice(0, 3).join("; ")}` }) + "\n");
    }
    if (++n % 25 === 0) console.log(`${n}/${todo.length}, ${failed} failed, $${spent.toFixed(3)}`);
  };
  const it = todo[Symbol.iterator]();
  await Promise.all(Array.from({ length: JOBS }, async () => {
    for (let x = it.next(); !x.done; x = it.next()) {
      if (spent + (outstanding + 1) * WORST > CAP) { capped = true; break; }
      outstanding++;
      await one(x.value).finally(() => outstanding--);
    }
  }));
  console.log(`ask: ${n} asked, ${failed} failed, $${spent.toFixed(4)} spent -> ${out}`);
  if (capped) { console.error(`ask: STOPPED at the $${CAP} cap with ${todo.length - n} rows not asked`); process.exit(3); }
}

const words = (s: string) => new Set(String(s ?? "").toLowerCase().match(/[a-z0-9']+/g) ?? []);
const jac = (a: Set<string>, b: Set<string>) => { const i = [...a].filter((x) => b.has(x)).length; const u = new Set([...a, ...b]).size; return u ? i / u : 1; };
const f1 = (tp: number, fp: number, fn: number) => (tp ? (2 * tp) / (2 * tp + fp + fn) : fp + fn ? 0 : 1);
const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const beatSigns = (s: J) => (s.tellings?.main ?? []).map((b: J) => sign((b.shows ?? []).reduce((a: number, e: string) => a + Object.values((s.world?.[e]?.turns ?? {}) as Record<string, number>).reduce((x, y) => x + (Number(y) || 0), 0), 0)));
const parse = (t: string): J | null => { try { const j = JSON.parse(String(t).replace(/^```(json)?|```$/g, "").trim()); return j && typeof j === "object" ? j : null; } catch { return null; } };

/** One answer against its row: the five numbers above. */
export function scoreOne(goldAnswer: string, pred: J | null): Record<string, number> {
  if (!pred) return { valid: 0, holds: 0, beats: 0, eventsF1: 0, arc: 0 };
  const { story, errors } = fromData(pred);
  const valid = story && !errors.length ? 1 : 0;
  let holds = 0;
  try { holds = valid && !checkStory(story as AnyStory, "main").some((f) => f.level === "error") ? 1 : 0; } catch { holds = 0; }
  const g = JSON.parse(goldAnswer);
  const ge = Object.values(g.world).map((e: any) => words(e.does)), pe = Object.values(pred.world ?? {}).map((e: any) => words(e?.does));
  const used = new Set<number>();
  let tp = 0;
  for (const w of ge) {
    let best = -1, bj = 0.25;
    pe.forEach((p, k) => { const j = jac(w, p); if (!used.has(k) && j >= bj) { bj = j; best = k; } });
    if (best >= 0) { used.add(best); tp++; }
  }
  const gs = beatSigns(g), ps = beatSigns(pred);
  return { valid, holds, beats: g.tellings.main.length === (pred.tellings?.main?.length ?? 0) ? 1 : 0, eventsF1: f1(tp, pe.length - tp, ge.length - tp), arc: gs.length ? gs.filter((x: number, k: number) => ps[k] === x).length / gs.length : 0 };
}

/** What a reader of one answer needs to improve it (GEPA's reflection reads it, tools/evals/score.ts): why it doesn't
 *  read back, what checkStory finds, a beat count that's off, and the script's events it missed or made up. */
export function feedbackOne(goldAnswer: string, pred: J | null): string[] {
  if (!pred) return ["the answer isn't a JSON object"];
  const out: string[] = [];
  const { story, errors } = fromData(pred);
  out.push(...errors.slice(0, 6).map((e) => `doesn't read back: ${e.at || "the story"} ${e.says}`));
  if (story && !errors.length) {
    try { out.push(...checkStory(story as AnyStory, "main").filter((f) => f.level === "error").slice(0, 6).map((f) => `checkStory: ${f.about}: ${f.says}`)); } catch (e) { out.push(`checkStory threw: ${(e as Error).message}`); }
  }
  const g = JSON.parse(goldAnswer), gb = g.tellings.main.length, pb = pred.tellings?.main?.length ?? 0;
  if (gb !== pb) out.push(`${pb} beats where the script has ${gb}`);
  const pe = Object.values(pred.world ?? {}).map((e: any) => words(e?.does)), used = new Set<number>();
  for (const e of Object.values(g.world) as J[]) {
    let best = -1, bj = 0.25;
    pe.forEach((p, k) => { const j = jac(words(e.does), p); if (!used.has(k) && j >= bj) { bj = j; best = k; } });
    if (best >= 0) used.add(best); else out.push(`missed the event: ${e.does}`);
  }
  const extra = Object.values(pred.world ?? {}).filter((_, k) => !used.has(k)).map((e: any) => e?.does);
  if (extra.length) out.push(`events the script doesn't show as written: ${extra.slice(0, 5).join("; ")}`);
  return out;
}

function score() {
  const byKey = new Map(read(join(DIR, `${SPLIT}.jsonl`)).map((r) => [keyOf(r), r]));
  const results: J = {};
  for (const f of readdirSync(DIR).filter((x) => x.startsWith("pred-") && x.endsWith(`-${SPLIT}.jsonl`))) {
    const preds = read(join(DIR, f));
    // scripts and transcripts (lines only) are scored apart
    for (const kind of [...new Set(preds.map((p) => p.kind ?? "script"))]) {
      const per = preds.filter((p) => (p.kind ?? "script") === kind && byKey.has(p.key)).map((p) => scoreOne(byKey.get(p.key)!.answer, parse(p.pred)));
      if (!per.length) continue;
      const secs = preds.filter((p) => (p.kind ?? "script") === kind).map((p) => p.secs).filter((x) => typeof x === "number").sort((a, b) => a - b);
      results[`${f.slice(5, -(`-${SPLIT}.jsonl`.length))}/${kind}`] = { n: per.length, ...Object.fromEntries(Object.keys(per[0]).map((k) => [k, per.reduce((a, x) => a + x[k], 0) / per.length])), secsMedian: secs[Math.floor(secs.length / 2)] ?? null };
    }
  }
  const fmt = (x: unknown) => (typeof x === "number" ? (Number.isInteger(x) ? String(x) : x.toFixed(3)) : String(x));
  const cols = [...new Set(Object.values(results).flatMap((r: J) => Object.keys(r)))];
  console.log(["who", ...cols].join("\t"));
  for (const [who, r] of Object.entries(results)) console.log([who, ...cols.map((c) => fmt((r as J)[c]))].join("\t"));
  writeFileSync(join(DIR, `scores-${SPLIT}.json`), JSON.stringify(results, null, 1));
}

if (import.meta.main) {
  const cmd = process.argv[2];
  if (cmd === "rows") rows();
  else if (cmd === "ask") await ask();
  else if (cmd === "score") score();
  else { console.error("eval/extract.ts rows | ask | score"); process.exit(2); }
}
