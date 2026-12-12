// The story corpus (docs/story.feature ST6a): stories written as raea/story JSON by a cheap model, across a matrix of
// kinds and made-up premises, each read back with fromData and checked with checkStory. A story with errors gets one
// repair with its findings; what still fails is kept apart (rejects.jsonl, the critic's real-world negatives). Every
// beat carries the words a viewer gets (onScreen and lines), so a telling reads as a script with no annotations: what
// the extractor reads and the critic judges.
//
//   bun models/corpus.ts N [--out ~/.vd/story] [--model anthropic/claude-haiku-5.5] [--jobs 16] [--seed 0] [--long]
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { storyWrite } from "../../../zoo/fns.ts";
import { raea } from "../../../zoo/ids.ts";
import { FnError } from "../../../zoo/providers/fns.ts";
import { checkStory, fromData, rng } from "../src/index.ts";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(process.argv[2] ?? 10);
const OUT = arg("--out", join(homedir(), ".vd/story"));
const MODEL = arg("--model", raea.story_bench.openrouter_corpus);
const JOBS = Number(arg("--jobs", "16"));
const SEED = Number(arg("--seed", "0"));
mkdirSync(OUT, { recursive: true });

// made-up names only (never a real brand)
const A = ["Halden", "Northwind", "Lumen", "Bramble", "Quillfield", "Tidewell", "Ferrow", "Ashgrove", "Calloway", "Merrin", "Oxley", "Pellam", "Rookery", "Saltmarsh", "Thistledown", "Umberly", "Vantor", "Wrenfield", "Yarrowby", "Zephyrine", "Cobblestone", "Driftmark", "Emberline", "Foxhollow", "Glimmerton", "Hearthway", "Ironvale", "Juniper Row", "Kestrel", "Larkspur"];
const B = { product: ["Outdoor", "Coffee", "Skincare", "Bikes", "Audio", "Notes", "Tea", "Running", "Garden", "Pet Food", "Sleep", "Bank", "Studio", "Analytics", "Kitchen", "Robotics", "Maps", "Language", "Insurance", "Fitness"] };
const KINDS: [string, number, string][] = [
  ["launch film for a software product", 30, "30 to 45 seconds, 4 to 7 beats; the customer is the hero, the product the mentor; a claim backed by proof"],
  ["launch film for a physical product", 15, "30 to 45 seconds, 4 to 7 beats; the customer is the hero, the product the mentor or gift"],
  ["30-second brand ad", 15, "3 to 6 beats; one value turns; a person's problem, agitated, then solved"],
  ["short drama scene", 12, "4 to 8 beats; two or three characters, a want against a need, a dilemma, a secret the audience learns before a character does"],
  ["game quest", 10, "4 to 8 beats; a player character, a quest giver, an obstacle, a reward; setups paid off"],
  ["explainer film", 8, "4 to 6 beats; a question raised early and answered late"],
  ["fable", 5, "4 to 7 beats; animals or objects; a lie the hero believes and drops"],
  ["documentary short", 5, "4 to 7 beats; real-feeling people, a turn from bad to better or worse"],
];
// --long: films told a beat a shot, as a short film's shot list is (the shape of a held-out story like models/validate.ts
// reads): one event can span several shots in a row, so the long telling is 20 to 40 beats over 12 to 30 events
const LONG: [string, number, string][] = [
  ["wordless animated short film, told a beat a shot", 40, "20 to 40 beats, a beat a shot; 12 to 30 events; one event can span several shots in a row; few or no lines; a journey with a mentor, a threshold, an ordeal, a reward and a return"],
  ["short live-action drama, told a beat a shot", 30, "20 to 35 beats, a beat a shot; 12 to 25 events; a want against a need, a secret, a dilemma late"],
  ["game's story mission, told a beat a shot", 15, "20 to 30 beats; 12 to 20 events; a quest giver, an obstacle, a betrayal, a reward; setups paid off"],
  ["long brand film, told a beat a shot", 15, "20 to 30 beats; 12 to 20 events; the customer is the hero, the product the mentor; a claim backed by proof shown"],
];
const LONG_RUN = process.argv.includes("--long");
if (LONG_RUN) KINDS.splice(0, KINDS.length, ...LONG);
const MOODS = ["hopeful", "funny", "tense", "quiet", "bittersweet", "urgent", "warm", "dry", "eerie", "triumphant"];

function premise(i: number): { kind: string; shape: string; brand: string; mood: string } {
  const r = rng(SEED * 100003 + i);
  const total = KINDS.reduce((a, k) => a + k[1], 0);
  let x = r() * total, k = KINDS[0];
  for (const c of KINDS) { if ((x -= c[1]) < 0) { k = c; break; } }
  const brand = `${A[Math.floor(r() * A.length)]} ${B.product[Math.floor(r() * B.product.length)]}`;
  return { kind: k[0], shape: k[2], brand, mood: MOODS[Math.floor(r() * MOODS.length)] };
}

// written by the zoo function story.write (zoo/fns/story.write/prompt.md) on the corpus model, with its own length and
// reasoning budget; the checker's findings are re-asked by the function, up to two rounds
const PARAMS = LONG_RUN ? { max_tokens: 14000, reasoning: { enabled: false } } : { max_tokens: 9000, reasoning: { max_tokens: 1500 } };

function judgeIt(j: unknown) {
  const { story, errors } = fromData(j);
  if (!story) return { story, errors: errors.map((e) => `${e.at}: ${e.says}`), findings: [] as string[] };
  let findings: string[] = [];
  const n = ((j as any)?.tellings?.main ?? []).length, ev = Object.keys((j as any)?.world ?? {}).length;
  if (LONG_RUN && (n < 20 || ev < 12)) findings.push(`the telling has ${n} beats over ${ev} events; it needs 20 to 40 beats (a beat a shot) over 12 to 30 events`);
  if (!errors.length) {
    try { findings = findings.concat(checkStory(story, "main").filter((f) => f.level === "error").map((f) => `${f.check} at ${f.about}: ${f.says}`)); }
    catch (e) { findings = [`the checker couldn't read it: ${(e as Error).message}`]; }
  }
  return { story, errors: errors.map((e) => `${e.at}: ${e.says}`), findings };
}

let spent = 0, kept = 0, rejected = 0, done = 0;
const start = existsSync(join(OUT, "stories.jsonl")) ? readFileSync(join(OUT, "stories.jsonl"), "utf8").split("\n").filter(Boolean).length + (existsSync(join(OUT, "rejects.jsonl")) ? readFileSync(join(OUT, "rejects.jsonl"), "utf8").split("\n").filter(Boolean).length : 0) : 0;

async function one(i: number) {
  const p = premise(i);
  const brief = `Write a ${p.mood} ${p.kind}${p.kind.includes("launch") || p.kind.includes("ad") ? ` for ${p.brand} (a made-up company: invent what it makes, in its line)` : ""}. Shape: ${p.shape}. Make it specific and surprising, not generic.${LONG_RUN ? " This is a long telling: tellings.main must have between 20 and 40 beats, one per shot (number them in your head as you go), over 12 to 30 world events. A run of shots can show the same event." : ""}`;
  const rounds: { story: unknown; found: string[] }[] = [];
  const check = (j: unknown) => { const r = judgeIt(j); const found = [...r.errors, ...r.findings]; rounds.push({ story: j, found }); return found; };
  let j: unknown = null, found: string[] = [], version = "";
  try {
    const r = await storyWrite({ brief }, { model: MODEL, params: PARAMS, check, reasks: 2, title: "story-corpus" });
    spent += r.usd;
    [j, version] = [r.out, r.version];
  } catch (e) {
    if (!(e instanceof FnError)) throw e;
    spent += e.usd;
    [j, found, version] = [e.kind === "check" ? e.out : null, e.errors, e.version];
    if (e.kind !== "check") appendFileSync(join(OUT, "unparsed.txt"), `--- ${i} (${e.kind}: ${e.errors.slice(0, 3).join("; ")})\n${e.raw.slice(0, 400)}\n...\n${e.raw.slice(-300)}\n`);
  }
  for (let k = 1; k < rounds.length; k++) appendFileSync(join(OUT, "repairs.jsonl"), JSON.stringify({ i, round: k - 1, before: rounds[k - 1].story, found: rounds[k - 1].found, after: rounds[k].story, fixed: !rounds[k].found.length }) + "\n");
  const ok = !!j && !found.length;
  appendFileSync(join(OUT, ok ? "stories.jsonl" : "rejects.jsonl"), JSON.stringify({ i, premise: p, repaired: rounds.length > 1, model: MODEL, version, story: j, found }) + "\n");
  ok ? kept++ : rejected++;
  if (++done % 10 === 0) console.log(`${done}/${N}: kept ${kept}, rejected ${rejected}, spent $${spent.toFixed(3)}`);
}

let next = start;
const end = start + N;
await Promise.all(Array.from({ length: JOBS }, async () => {
  while (next < end) {
    const i = next++;
    try { await one(i); } catch (e) { console.log(`story ${i}: ${(e as Error).message}`); }
  }
}));
console.log(`done: kept ${kept}, rejected ${rejected} of ${N}, spent $${spent.toFixed(3)} (${OUT})`);
