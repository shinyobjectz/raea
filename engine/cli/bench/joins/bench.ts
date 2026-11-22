// The joins bench: the same picks from real talking takes cut five ways, each clip written out to be heard again.
//   bun bench.ts DATA OUT TAKE...      (run.sh runs it; DATA holds TAKE.wav, 16 kHz mono, and TAKE.words.json)
//
// Picks: every other sentence (twice, odd and even), and every other clause (cut at , ; : too: the hard case, edges
// inside connected speech). Arms, each on the same spans except B:
//   A  raea cut today (edgesOf, src/joins.ts)
//   B  the feed host today (apps/app/host/take.ts cut: 0.06 s pads, pauses over 0.4 s cut out); sentences only
//   D  A mended without measuring: a lead-in and tail of 0.06 s at least where words abut, the grid outward
//   M  measured placement: from where the sound starts and stops, on quiet, frame grid included
//   H  M where the take has quiet beside the edge, A where it hasn't
// Writes OUT/<arm>-<take>-<pick>.wav (the clips with 0.8 s of silence between) and OUT/clips.json for judge.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { edgesOf, joinsOf, levelsOfWav, type Levels, type Word } from "../../src/joins.ts";
import { cut as feedCut, type Sentence } from "../../../../apps/app/host/take.ts";

const [data, out, ...takes] = process.argv.slice(2);
if (!data || !out || !takes.length) throw new Error("bench.ts DATA OUT TAKE...");
mkdirSync(out, { recursive: true });
const FPS = 30;
const RATE = 16000;

// ---- arm D: A's shares with a floor, rounded away from the words -----------------------------------------------
function mended(ws: Word[], spans: [number, number][], least = 0.06): [number, number][] {
  const sf = 1 / FPS;
  const mid = (w: Word) => (w.from + w.to) / 2;
  return spans.map(([i, j], k): [number, number] => {
    const before = i > 0 ? ws[i].from - ws[i - 1].to : 0.4;
    const after = j + 1 < ws.length ? ws[j + 1].from - ws[j].to : 0.6;
    const lo = i > 0 ? mid(ws[i - 1]) : 0;
    const hi = j + 1 < ws.length ? mid(ws[j + 1]) : Infinity;
    let a = Math.max(lo, ws[i].from - Math.max(least, Math.min(before * 0.6, 0.12)));
    let b = Math.min(hi, ws[j].to + Math.max(least, Math.min(after * 0.7, k + 1 === spans.length ? 0.35 : 0.22)));
    const af = Math.floor(a / sf + 1e-6) * sf;
    const bc = Math.ceil(b / sf - 1e-6) * sf;
    a = af >= lo ? af : Math.ceil(a / sf - 1e-6) * sf;
    b = bc <= hi ? bc : Math.floor(b / sf + 1e-6) * sf;
    return [Math.max(0, a), Math.max(a + sf, b)];
  });
}

// ---- arms M and H: placed on the take's sound ------------------------------------------------------------------
const quietAt = (lv: Levels, k: number) => k < 0 || k >= lv.db.length || lv.db[k] < lv.quiet;
/** the end of the last quiet run (4 hops) going back from hi to lo, and where that run began */
function onset(lv: Levels, lo: number, hi: number) {
  let run = 0;
  for (let k = Math.floor(hi / 0.01); k >= Math.floor(lo / 0.01); k--) {
    if (!quietAt(lv, k)) { run = 0; continue; }
    if (++run < 4) continue;
    let start = k;
    while (start - 1 >= Math.floor(lo / 0.01) && quietAt(lv, start - 1)) start--;
    return { at: (k + run) * 0.01, quietFrom: start * 0.01 };
  }
}
/** the start of the first quiet run going on from lo to hi, and where it ends */
function release(lv: Levels, lo: number, hi: number) {
  let run = 0;
  for (let k = Math.floor(lo / 0.01); k <= Math.floor(hi / 0.01); k++) {
    if (!quietAt(lv, k)) { run = 0; continue; }
    if (++run < 4) continue;
    let end = k;
    while (end + 1 <= Math.floor(hi / 0.01) && quietAt(lv, end + 1)) end++;
    return { at: (k - run + 1) * 0.01, quietTo: (end + 1) * 0.01 };
  }
}
function quietest(lv: Levels, a: number, b: number) {
  let best = Math.floor(a / 0.01);
  for (let k = best; k <= Math.floor(b / 0.01); k++) if (k >= 0 && k < lv.db.length && lv.db[k] < lv.db[best]) best = k;
  return best * 0.01 + 0.005;
}
/** M (fallback "quietest") or H (fallback A's edge) */
function measured(ws: Word[], spans: [number, number][], lv: Levels, fallback: "quietest" | "A"): { edges: [number, number][]; quiet: [boolean, boolean][] } {
  const sf = 1 / FPS;
  const mid = (w: Word) => (w.from + w.to) / 2;
  const padded = edgesOf(ws, spans, FPS);
  const end = lv.db.length * 0.01;
  const quiet: [boolean, boolean][] = [];
  const edges = spans.map(([i, j], s): [number, number] => {
    const [first, last] = [ws[i], ws[j]];
    const loA = i > 0 ? Math.max(mid(ws[i - 1]), first.from - 0.8) : Math.max(0, first.from - 0.8);
    const hiB = j + 1 < ws.length ? Math.min(mid(ws[j + 1]), last.to + 1.2) : Math.min(end, last.to + 1.2);
    let a: number;
    const on = onset(lv, loA, first.from);
    if (on) {
      a = on.at - Math.min(0.12, (on.at - on.quietFrom) * 0.6);
      const [lo, up] = [Math.floor(a / sf + 1e-6) * sf, Math.ceil(a / sf - 1e-6) * sf];
      a = lo >= on.quietFrom ? lo : up < on.at ? up : lo;
    } else a = fallback === "A" ? padded[s][0] : Math.floor(quietest(lv, loA, first.from) / sf + 1e-6) * sf;
    let b: number;
    const off = release(lv, last.to, hiB);
    if (off) {
      b = off.at + Math.min(s + 1 === spans.length ? 0.35 : 0.22, (off.quietTo - off.at) * 0.7);
      const [lo, up] = [Math.floor(b / sf + 1e-6) * sf, Math.ceil(b / sf - 1e-6) * sf];
      b = up <= off.quietTo ? up : lo > off.at ? lo : up;
    } else b = fallback === "A" ? padded[s][1] : Math.ceil(quietest(lv, last.to, hiB) / sf - 1e-6) * sf;
    quiet.push([!!on, !!off]);
    return [Math.max(0, a), Math.max(a + sf, b)];
  });
  return { edges, quiet };
}

// ---- WAV in and out --------------------------------------------------------------------------------------------
function pcmOf(bytes: Uint8Array): Int16Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = 12; p + 8 <= v.byteLength; ) {
    const size = v.getUint32(p + 4, true);
    if (String.fromCharCode(...bytes.subarray(p, p + 4)) === "data") return new Int16Array(bytes.slice(p + 8, p + 8 + size).buffer);
    p += 8 + size + (size & 1);
  }
  throw new Error("no data chunk");
}
function wavOf(pcm: Int16Array): Uint8Array {
  const b = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(b.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(b.buffer, 44).set(pcm);
  return b;
}

// ---- the picks, cut and written --------------------------------------------------------------------------------
type Clip = { take: string; a: number; b: number; at: number; len: number; want?: [number, number]; q?: [boolean, boolean] };
const clips: Record<string, Clip[]> = {};
const words: Record<string, Word[]> = {};
const runs = (ws: Word[], ends: RegExp) => {
  const out: [number, number][] = [];
  let s = 0;
  ws.forEach((w, i) => { if (ends.test(w.text) || i === ws.length - 1) { out.push([s, i]); s = i + 1; } });
  return out;
};
for (const take of takes) {
  const bytes = new Uint8Array(readFileSync(`${data}/${take}.wav`));
  const pcm = pcmOf(bytes);
  const lv = levelsOfWav(bytes);
  const raw = JSON.parse(readFileSync(`${data}/${take}.words.json`, "utf8")) as { text: string; start_ms: number; end_ms: number }[];
  const ws: Word[] = raw.filter((w) => w.text.trim()).map((w) => ({ text: w.text.trim(), from: w.start_ms / 1000, to: w.end_ms / 1000 }));
  words[take] = ws;
  const sents = runs(ws, /[.?!]$/);
  const clauses = runs(ws, /[.?!,;:]$/);
  const sentences: Sentence[] = sents.map(([a, b], i) => ({ i, start: ws[a].from, end: ws[b].to, text: "", words: ws.slice(a, b + 1).map((w) => ({ text: w.text, start: w.from, end: w.to })) }));
  for (const pick of [0, 1, 2]) {
    const picked = sents.map((_, i) => i).filter((i) => i % 2 === pick);
    const spans = pick < 2 ? picked.map((i) => sents[i]) : clauses.filter((_, i) => i % 2 === 1);
    const h = measured(ws, spans, lv, "A");
    // the flag raea cut prints, on the edges it places
    const flags = joinsOf(ws, spans, lv, edgesOf(ws, spans, FPS)).quiet;
    const arms: Record<string, [number, number][]> = {
      A: edgesOf(ws, spans, FPS),
      ...(pick < 2 ? { B: feedCut(sentences, picked, FPS).segments } : {}),
      D: mended(ws, spans),
      M: measured(ws, spans, lv, "quietest").edges,
      H: h.edges,
    };
    for (const [arm, segs] of Object.entries(arms)) {
      const key = `${arm}-${take}-${pick}`;
      const gap = new Int16Array(Math.round(0.8 * RATE));
      const parts: Int16Array[] = [];
      let at = 0;
      clips[key] = segs.map(([a, b], n) => {
        const seg = pcm.subarray(Math.round(a * RATE), Math.round(b * RATE));
        const c: Clip = { take, a, b, at: at / RATE, len: seg.length / RATE, ...(arm === "B" ? {} : { want: spans[n], q: flags[n] }) };
        parts.push(seg, gap);
        at += seg.length + gap.length;
        return c;
      });
      const all = new Int16Array(at);
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      writeFileSync(`${out}/${key}.wav`, wavOf(all));
    }
  }
}
writeFileSync(`${out}/clips.json`, JSON.stringify(clips));
writeFileSync(`${out}/words.json`, JSON.stringify(words));
console.log(`${Object.keys(clips).length} clip files, ${Object.values(clips).reduce((n, c) => n + c.length, 0)} clips`);
