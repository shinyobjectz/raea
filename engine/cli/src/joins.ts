// Whether a cut around a run of words has quiet to sit in, read from the recording (`raea cut`, native.ts).
//
// A transcript's gaps say nothing about pauses: parakeet's tokens abut, so 90% of the edges `raea cut` placed on five
// talking takes had a transcript gap under 0.05 s, pause or not. The take's level does say: an edge with no quiet
// stretch between it and the word beside it had a defect (its own word clipped, or the neighbour's heard) on 34% of
// 142 edges, against 8% of 210 with quiet; it held three quarters of all defects (bench: engine/cli/bench/joins).
//
// So this measures and reports; it moves nothing. Moving an edge where the speaker runs straight on only traded a
// clipped word for the next one's sound in the same bench, and measured edges where there was quiet changed nothing
// either. What helps such a join is a different line boundary, which is the agent's call (Scarlet's rule: the tool
// measures, the model decides, code overrides only for safety).

/** A word in the take's seconds */
export type Word = { text: string; from: number; to: number };

/** The take's level in dB every HOP seconds, and the line under which it counts as quiet */
export type Levels = { db: Float32Array; floor: number; quiet: number };

export const HOP = 0.01;
const WIN = 0.02;
/** quiet this long counts as a pause */
const MIN_RUN = 4;

/** Levels of 16-bit mono PCM at `rate` Hz: RMS over 20 ms every 10 ms; quiet is under the floor (10th percentile)
 *  plus a share of the room up to speech (90th percentile), 6 to 15 dB. */
export function levelsOf(pcm: Int16Array, rate: number): Levels {
  const hop = Math.round(rate * HOP);
  const half = Math.round((rate * WIN) / 2);
  const n = Math.max(1, Math.ceil(pcm.length / hop));
  const db = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const c = k * hop + (hop >> 1);
    const [a, b] = [Math.max(0, c - half), Math.min(pcm.length, c + half)];
    let s = 0;
    for (let i = a; i < b; i++) s += (pcm[i] / 32768) ** 2;
    db[k] = 10 * Math.log10(s / Math.max(1, b - a) + 1e-12);
  }
  const sorted = Float32Array.from(db).sort();
  const floor = sorted[Math.floor(n * 0.1)];
  const loud = sorted[Math.floor(n * 0.9)];
  return { db, floor, quiet: floor + Math.min(15, Math.max(6, (loud - floor) * 0.3)) };
}

/** A WAV file's levels (16-bit PCM; the first channel when there are more) */
export function levelsOfWav(bytes: Uint8Array): Levels {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12;
  let rate = 16000;
  let channels = 1;
  while (p + 8 <= v.byteLength) {
    const id = String.fromCharCode(...bytes.subarray(p, p + 4));
    const size = v.getUint32(p + 4, true);
    if (id === "fmt ") {
      if (v.getUint16(p + 8, true) !== 1 || v.getUint16(p + 22, true) !== 16) throw new Error("levelsOfWav reads 16-bit PCM WAV only");
      channels = v.getUint16(p + 10, true);
      rate = v.getUint32(p + 12, true);
    } else if (id === "data") {
      const frames = Math.floor(Math.min(size, v.byteLength - p - 8) / (2 * channels));
      const pcm = new Int16Array(frames);
      for (let i = 0; i < frames; i++) pcm[i] = v.getInt16(p + 8 + i * 2 * channels, true);
      return levelsOf(pcm, rate);
    }
    p += 8 + size + (size & 1);
  }
  throw new Error("levelsOfWav: no data chunk");
}

/** Whether every hop from `a` to `b` seconds is quiet (the take's own start and end count as quiet) */
function quietThrough(lv: Levels, a: number, b: number): boolean {
  for (let k = Math.floor(a / HOP); k <= Math.floor(b / HOP); k++) if (k >= 0 && k < lv.db.length && lv.db[k] >= lv.quiet) return false;
  return true;
}

/** Whether there's a pause (MIN_RUN quiet hops in a row) anywhere from `a` to `b` seconds */
function pauseIn(lv: Levels, a: number, b: number): boolean {
  let run = 0;
  for (let k = Math.floor(a / HOP); k <= Math.floor(b / HOP); k++) {
    const quiet = k < 0 || k >= lv.db.length || lv.db[k] < lv.quiet;
    run = quiet ? run + 1 : 0;
    if (run >= MIN_RUN) return true;
  }
  return false;
}

/** For each span of words [i, j] (indices into `ws`), whether its start and its end have a pause beside them: back from
 *  the first word's start to the middle of the word before, and on from the last word's end to the middle of the word
 *  after (0.8 s and 1.2 s at most, and the take's own start and end count as quiet). A note for each that doesn't,
 *  saying what the join may play and what to do. With `edges` (where each span's cut was placed, in seconds), an edge
 *  that sits in quiet itself (10 ms either side) is fine whatever the words do: the transcript can start a word before
 *  its sound, and the pause is then inside it. */
export function joinsOf(ws: Word[], spans: [number, number][], lv: Levels, edges?: [number, number][]): { quiet: [boolean, boolean][]; notes: string[] } {
  const mid = (w: Word) => (w.from + w.to) / 2;
  const said = (k: number) => `"${ws[k].text}"`;
  const notes: string[] = [];
  const sits = (t: number | undefined) => t !== undefined && quietThrough(lv, t - 0.01, t + 0.01);
  const quiet = spans.map(([i, j], s): [boolean, boolean] => {
    const first = ws[i];
    const last = ws[j];
    const before = i === 0 || sits(edges?.[s][0]) || pauseIn(lv, Math.max(mid(ws[i - 1]), first.from - 0.8), first.from);
    const after = j + 1 === ws.length || sits(edges?.[s][1]) || pauseIn(lv, last.to, Math.min(mid(ws[j + 1]), last.to + 1.2));
    if (!before)
      notes.push(`${said(i)} at ${first.from.toFixed(2)} s follows ${said(i - 1)} with no pause in the take: the cut may clip ${said(i)} or keep the end of ${said(i - 1)}; start the line where the take pauses, or keep it with the words before`);
    if (!after)
      notes.push(`${said(j)} at ${last.to.toFixed(2)} s runs on into ${said(j + 1)} with no pause in the take: the cut may clip ${said(j)} or keep the start of ${said(j + 1)}; end the line where the take pauses, or keep it with the words after`);
    return [before, after];
  });
  return { quiet, notes };
}

/** Where `raea cut` puts each span's cut, from the word times: a share of the gap to the word either side (transcript
 *  word ends run early, so a generous tail, more on the last span, and a short lead-in), off the take's own jump cuts
 *  (`cuts`, in seconds), on the take's frame grid, a frame long at least. Measured placement was tried against this and
 *  changed nothing a listener hears (bench 11-22), so the sound decides what's reported (joinsOf), not where cuts go. */
export function edgesOf(ws: Word[], spans: [number, number][], fps: number, cuts: number[] = []): [number, number][] {
  const sf = 1 / fps;
  return spans.map(([i, j], k): [number, number] => {
    const before = i > 0 ? ws[i].from - ws[i - 1].to : 0.4;
    const after = j + 1 < ws.length ? ws[j + 1].from - ws[j].to : 0.6;
    let a = ws[i].from - Math.min(before * 0.6, 0.12);
    let b = ws[j].to + Math.min(after * 0.7, k + 1 === spans.length ? 0.35 : 0.22);
    // a jump cut in the take near a join: start one take frame after it (or end one before), never on it, or the
    // other shot's last frame can show
    const ca = cuts.find((c) => Math.abs(c - a) <= 0.25 && c <= ws[i].from + 0.05);
    if (ca !== undefined) a = Math.max(a, ca + sf);
    const cb = cuts.find((c) => Math.abs(c - b) <= 0.25 && c >= ws[j].to - 0.05);
    if (cb !== undefined) b = Math.min(b, cb - sf);
    // a word the transcript gives no length ("Um.") rounded inward ended before it started (bench 11-22): a frame at least
    const from = Math.ceil(Math.max(a, 0) * fps) / fps;
    return [from, Math.max(from + sf, Math.floor(b * fps) / fps)];
  });
}
