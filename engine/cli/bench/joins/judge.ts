// The joins bench's judge: each clip heard again (parakeet-mlx, OUT/heard/*.json, run.sh), and each edge graded.
//   bun judge.ts OUT
//
// An edge's word is its span's first (last) word that isn't a filler or bare punctuation. lost: it isn't among the
// first (last) three words heard in the clip. bleed: it is, but a word was heard before (after) it: the neighbour's.
// A defect is either. Heard words go to the clip their middle falls in; a clip heard empty (parakeet sometimes skips
// a file's tail) is left out of every comparison it's in. Paired comparisons are A against each arm on the same edges
// (an exact sign test on the edges where they differ); B cuts different spans and is only compared overall.
// Then: does "no pause beside the edge" (joins.ts) find the defects, and does a gap in the transcript?
import { readFileSync } from "node:fs";
import { wordsOf } from "../../src/heard.ts";

const out = process.argv[2];
if (!out) throw new Error("judge.ts OUT");
type Clip = { take: string; a: number; b: number; at: number; len: number; want?: [number, number]; q?: [boolean, boolean] };
const clips = JSON.parse(readFileSync(`${out}/clips.json`, "utf8")) as Record<string, Clip[]>;
const words = JSON.parse(readFileSync(`${out}/words.json`, "utf8")) as Record<string, { text: string; from: number; to: number }[]>;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
const FILL = new Set(["uh", "um", "uhm", "mm", "hmm", "er", "ah", "oh"]);
const real = (n: string) => !!n && !FILL.has(n);

type Edge = { lost: boolean; bleed: boolean; quiet?: boolean; gap?: number } | null;
const graded: Record<string, Edge[]> = {};
for (const [key, cs] of Object.entries(clips)) {
  const heard = JSON.parse(readFileSync(`${out}/heard/${key}.json`, "utf8")) as { sentences: { tokens: { text: string; start: number; end: number }[] }[] };
  const byClip = cs.map(() => [] as string[]);
  for (const w of heard.sentences.flatMap((s) => wordsOf(s.tokens))) {
    const n = norm(w.text);
    if (!real(n)) continue;
    const m = (w.start + w.end) / 2;
    const k = cs.findIndex((c) => m >= c.at - 0.3 && m < c.at + c.len + 0.3);
    if (k >= 0) byClip[k].push(n);
  }
  graded[key] = cs.flatMap((c, i) => {
    const ws = words[c.take];
    const span = c.want ? ws.slice(c.want[0], c.want[1] + 1) : ws.filter((w) => (w.from + w.to) / 2 >= c.a && (w.from + w.to) / 2 <= c.b);
    const exp = span.map((w) => norm(w.text)).filter(real);
    return [0, 1].map((side): Edge => {
      if (!exp.length || !byClip[i].length) return null;
      const want = side === 0 ? exp[0] : exp[exp.length - 1];
      const seq = side === 0 ? byClip[i] : [...byClip[i]].reverse();
      const k = seq.slice(0, 3).indexOf(want);
      const gap = c.want && (side === 0 ? (c.want[0] > 0 ? ws[c.want[0]].from - ws[c.want[0] - 1].to : 9) : (c.want[1] + 1 < ws.length ? ws[c.want[1] + 1].from - ws[c.want[1]].to : 9));
      return { lost: k < 0, bleed: k > 0, quiet: c.q?.[side], gap };
    });
  });
}

const pct = (x: number, n: number) => `${((100 * x) / Math.max(1, n)).toFixed(1)}%`;
const arms = [...new Set(Object.keys(graded).map((k) => k.split("-")[0]))].sort();
console.log("Overall (every judged edge of each arm)");
for (const arm of arms) {
  const e = Object.entries(graded).filter(([k]) => k.startsWith(`${arm}-`)).flatMap(([, v]) => v).filter((x): x is NonNullable<Edge> => !!x);
  const [l, b] = [e.filter((x) => x.lost).length, e.filter((x) => x.bleed).length];
  console.log(`  ${arm}  ${String(e.length).padStart(4)} edges   lost ${pct(l, e.length).padStart(6)}   bleed ${pct(b, e.length).padStart(6)}   defects ${pct(l + b, e.length).padStart(6)}`);
}
console.log("Sentence picks only (where B, which cuts by sentence, can be compared)");
for (const arm of arms) {
  const e = Object.entries(graded).filter(([k]) => k.startsWith(`${arm}-`) && !k.endsWith("-2")).flatMap(([, v]) => v).filter((x): x is NonNullable<Edge> => !!x);
  const [l, b] = [e.filter((x) => x.lost).length, e.filter((x) => x.bleed).length];
  console.log(`  ${arm}  ${String(e.length).padStart(4)} edges   lost ${pct(l, e.length).padStart(6)}   bleed ${pct(b, e.length).padStart(6)}   defects ${pct(l + b, e.length).padStart(6)}`);
}

/** exact two-sided sign test */
function sign(x: number, y: number) {
  const n = x + y;
  let p = 0;
  let c = 1;
  for (let i = 0; i <= n; i++) {
    if (i <= Math.min(x, y)) p += c;
    c = (c * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * p) / 2 ** n);
}
console.log("\nPaired against A (same spans; edges where exactly one of the two has the defect)");
for (const arm of arms.filter((a) => a !== "A" && a !== "B")) {
  const row: string[] = [];
  for (const f of ["lost", "bleed"] as const) {
    let [onlyA, onlyX] = [0, 0];
    for (const [k, va] of Object.entries(graded)) {
      if (!k.startsWith("A-")) continue;
      const vx = graded[arm + k.slice(1)];
      va.forEach((a, i) => {
        const x = vx?.[i];
        if (!a || !x) return;
        if (a[f] && !x[f]) onlyA++;
        if (!a[f] && x[f]) onlyX++;
      });
    }
    row.push(`${f}: A only ${onlyA}, ${arm} only ${onlyX} (p=${sign(onlyA, onlyX).toFixed(3)})`);
  }
  console.log(`  ${arm}  ${row.join("   ")}`);
}

console.log("\nDo flags find A's defects?");
const ea = Object.entries(graded).filter(([k]) => k.startsWith("A-")).flatMap(([, v]) => v).filter((x): x is NonNullable<Edge> => !!x);
const defects = ea.filter((e) => e.lost || e.bleed).length;
const flag = (name: string, f: (e: NonNullable<Edge>) => boolean) => {
  const fl = ea.filter(f);
  const hit = fl.filter((e) => e.lost || e.bleed).length;
  const rest = ea.length - fl.length;
  console.log(`  ${name.padEnd(30)} flags ${pct(fl.length, ea.length).padStart(6)} of edges, finds ${pct(hit, defects).padStart(6)} of defects; defects ${pct(hit, fl.length)} flagged vs ${pct(defects - hit, rest)} not`);
};
flag("no pause beside it (joins.ts)", (e) => e.quiet === false);
for (const g of [0.05, 0.1]) flag(`transcript gap under ${g} s`, (e) => (e.gap ?? 9) < g);
