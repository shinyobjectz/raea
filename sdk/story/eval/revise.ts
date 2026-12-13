// The eval of zoo/fns story.revise (docs/story.feature ST6b): the story A/B's question (ST10) asked of the prompt functions.
// For each brief in zoo/fns/story.draft/evals.jsonl, three scripts:
//   plain    story.draft, straight from the brief
//   edited   plain rewritten by story.revise from an editor's checklist (zoo/fns/story.revise/checklist.md): a second
//            pass with no checks, the control
//   checked  plain read back blind by story.extract, checked by raea/story (checkStory with the brief's lenses), and the
//            findings, said by beat (findingsByBeat), handed to story.revise
// Scored two ways: each script read back blind and checked again (blocking findings, fewer is better), and story.rank
// ranking the three with the letters shuffled, on two models of other families (a ranking, not a check). Offline, never a gate.
//
//   bun eval/revise.ts ask   [--split val] [--samples 1] [--run 1] [--cap 3] [--worst 0.8] [--jobs 4]
//   bun eval/revise.ts score [--run 1]
//
// `ask` appends to ~/.vd/story/revise/run-<story.revise version>-r<run>.jsonl and resumes a run already written; a row
// starts only while what's spent, plus --worst for each row still out, stays under --cap (dollars).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mulberry32 } from "@raea/math/rng";
import { storyDraft, storyExtract, storyRank, storyRevise, storyReviseFn } from "../../../zoo/fns.ts";
import { raea } from "../../../zoo/ids.ts";
import { type Called, fill, FnError } from "../../../zoo/providers/fns.ts";
import { checkStory, findingsByBeat, fromData, LENSES, scriptOf, type Finding } from "../src/index.ts";

type J = Record<string, any>;
const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const read = (p: string): J[] => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const ROOT = join(import.meta.dir, "../../..");
const DIR = join(homedir(), ".vd/story/revise");
const RUN = arg("--run", "1");
const OUT = join(DIR, `run-${storyReviseFn.version}-r${RUN}.jsonl`);
const ARMS = ["plain", "edited", "checked"] as const;
const RANKERS = [raea.story_bench.openrouter_ranker, raea.story_bench.openrouter_ranker2];
const TITLE = "story-revise-eval";

/** A call's answer and cost, or null with the reason when the function gave up. */
async function go<O>(f: () => Promise<Called<O>>): Promise<{ out: O | null; usd: number; version?: string; error?: string }> {
  try { const c = await f(); return { out: c.out, usd: c.usd, version: c.version }; } catch (e) {
    if (!(e instanceof FnError)) throw e;
    return { out: null, usd: e.usd, version: e.version, error: `${e.kind}: ${e.errors.slice(0, 3).join("; ")}` };
  }
}
const scriptText = (s: { title: string; beats: J[] }) => `${s.title}\n${scriptOf(s.beats)}`;

/** A script read back blind and checked: the findings that aren't notes, said by beat. */
async function readBack(script: string, lenses: string[]) {
  const ex = await go(() => storyExtract({ script }, { title: TITLE }));
  const story = ex.out ? fromData(ex.out).story : null;
  if (!story) return { usd: ex.usd, found: null as string[] | null, error: ex.error ?? "the read-back isn't a story raea/story loads" };
  try {
    const found: Finding[] = checkStory(story, "main", lenses.map((l) => LENSES[l as keyof typeof LENSES]).filter(Boolean));
    return { usd: ex.usd, found: findingsByBeat(story, found, "main") };
  } catch (e) { return { usd: ex.usd, found: null, error: `checkStory threw: ${(e as Error).message}` }; }
}

/** A seeded shuffle of the arms, so a row's letters are the same on a rerun. */
function lettered(seed: string): Record<string, string> {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = mulberry32(h >>> 0), order: string[] = [...ARMS];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return Object.fromEntries(order.map((arm, i) => ["ABC"[i], arm]));
}

async function one(row: J, sample: number) {
  const { brief } = row.input, lenses: string[] = row.lenses ?? [];
  const arms: J = {}, version: J = {};
  let usd = 0;
  const draft = await go(() => storyDraft({ brief }, { title: TITLE }));
  usd += draft.usd; version.draft = draft.version;
  if (!draft.out) return { usd, error: `draft: ${draft.error}` };
  const plain = scriptText(draft.out);
  const back = await readBack(plain, lenses);
  usd += back.usd;
  arms.plain = { script: plain, found: back.found, error: back.error };
  const [edited, checked] = await Promise.all([
    go(() => storyRevise({ brief, draft: plain, findings: fill(readFileSync(join(ROOT, "zoo/fns/story.revise/checklist.md"), "utf8"), { frame: row.editor }) }, { title: TITLE })),
    back.found?.length ? go(() => storyRevise({ brief, draft: plain, findings: back.found!.join("\n") }, { title: TITLE })) : Promise.resolve(null),
  ]);
  usd += (edited?.usd ?? 0) + (checked?.usd ?? 0); version.revise = edited.version;
  // nothing found: the checked arm is the plain script, unchanged (the checks had nothing to say)
  arms.edited = edited.out ? { script: scriptText(edited.out) } : { script: null, error: edited.error };
  arms.checked = checked === null ? { script: back.found ? plain : null, unchanged: !!back.found, error: back.error } : checked.out ? { script: scriptText(checked.out) } : { script: null, error: checked.error };
  for (const arm of ["edited", "checked"] as const) {
    if (!arms[arm].script || arms[arm].unchanged) { if (arms[arm].unchanged) arms[arm].found = back.found; continue; }
    const b = await readBack(arms[arm].script, lenses);
    usd += b.usd; arms[arm].found = b.found; if (b.error) arms[arm].error = b.error;
  }
  const key = lettered(`${row.id}#${sample}`);
  const ready = Object.entries(key).filter(([, arm]) => arms[arm].script);
  const scripts = ready.map(([l, arm]) => `SCRIPT ${l}\n${arms[arm].script}`).join("\n\n");
  const ranked = await Promise.all(RANKERS.map(async (model) => {
    const j = await go(() => storyRank({ brief, scripts }, { model, title: TITLE }));
    usd += j.usd; version.rank = j.version;
    return j.out ? { model, rank: j.out.rank.map((l) => key[l]).filter(Boolean), scores: Object.fromEntries(j.out.scores.map(({ script, ...s }) => [key[script], s])), why: j.out.why } : { model, error: j.error };
  }));
  return { usd, version, key, arms, ranked };
}

async function ask() {
  const SPLIT = arg("--split", "val"), SAMPLES = Number(arg("--samples", "1"));
  const CAP = Number(arg("--cap", "3")), WORST = Number(arg("--worst", "0.8")), JOBS = Number(arg("--jobs", "4"));
  const rows = read(join(ROOT, "zoo/fns/story.draft/evals.jsonl")).filter((r) => SPLIT === "all" || r.split === SPLIT);
  mkdirSync(DIR, { recursive: true });
  const done = new Set(read(OUT).map((r) => `${r.id}#${r.sample}`));
  const todo = rows.flatMap((r) => Array.from({ length: SAMPLES }, (_, s) => ({ r, s }))).filter(({ r, s }) => !done.has(`${r.id}#${s}`));
  console.log(`ask: ${todo.length} rows (${SPLIT}, ${SAMPLES} sample${SAMPLES > 1 ? "s" : ""}, cap $${CAP}) -> ${OUT}`);
  let spent = 0, outstanding = 0, capped = false;
  const it = todo[Symbol.iterator]();
  await Promise.all(Array.from({ length: JOBS }, async () => {
    for (let x = it.next(); !x.done; x = it.next()) {
      if (spent + (outstanding + 1) * WORST > CAP) { capped = true; break; }
      outstanding++;
      const { r, s } = x.value;
      const res = await one(r, s).finally(() => outstanding--);
      spent += res.usd;
      appendFileSync(OUT, JSON.stringify({ id: r.id, split: r.split, sample: s, ...res }) + "\n");
      console.log(`${r.id}#${s}  ${(res.ranked ?? []).map((j: J) => `${String(j.model).split("/")[1]}: ${(j.rank ?? [j.error]).join(">")}`).join("  ")}  $${spent.toFixed(2)}`);
    }
  }));
  console.log(`ask: $${spent.toFixed(3)} spent -> ${OUT}`);
  if (capped) { console.error(`ask: STOPPED at the $${CAP} cap with rows not asked`); process.exit(3); }
}

function score() {
  const files = readdirSync(DIR).filter((f) => f.startsWith("run-") && f.endsWith(`-r${RUN}.jsonl`));
  for (const f of files) {
    const rows = read(join(DIR, f)).filter((r) => r.arms);
    const per: Record<string, { rank: number[]; found: number[] }> = Object.fromEntries(ARMS.map((a) => [a, { rank: [], found: [] }]));
    const wins: Record<string, [number, number]> = { "checked>plain": [0, 0], "checked>edited": [0, 0], "edited>plain": [0, 0] };
    for (const r of rows) {
      for (const a of ARMS) if (Array.isArray(r.arms[a]?.found)) per[a].found.push(r.arms[a].found.length);
      for (const j of r.ranked) {
        if (!j.rank) continue;
        j.rank.forEach((a: string, i: number) => per[a]?.rank.push(i + 1));
        for (const pair of Object.keys(wins)) {
          const [x, y] = pair.split(">"), ix = j.rank.indexOf(x), iy = j.rank.indexOf(y);
          if (ix >= 0 && iy >= 0) { wins[pair][1]++; if (ix < iy) wins[pair][0]++; }
        }
      }
    }
    const mean = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : "-");
    console.log(`${f}: ${rows.length} rows, $${rows.reduce((a, r) => a + (r.usd ?? 0), 0).toFixed(2)}`);
    console.log("arm\tmean rank (1 best)\tblocking findings read back");
    for (const a of ARMS) console.log(`${a}\t${mean(per[a].rank)}\t${mean(per[a].found)}`);
    for (const [pair, [w, n]] of Object.entries(wins)) console.log(`${pair}\t${w} of ${n} rankings`);
  }
}

if (import.meta.main) {
  const cmd = process.argv[2];
  if (cmd === "ask") await ask();
  else if (cmd === "score") score();
  else { console.error("bun eval/revise.ts ask|score (see the header)"); process.exit(2); }
}
