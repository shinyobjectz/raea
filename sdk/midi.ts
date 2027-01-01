import { partLevel, performPart, type Score, type ScoredMusic, type Take } from "./score";

const ppq = 960;
const word = (n: number) => [(n >> 8) & 255, n & 255];
const byte = (n: number) => Math.min(127, Math.max(0, Math.round(n)));
function variable(v: number) {
  const bytes = [v & 127];
  while ((v >>>= 7) > 0) bytes.unshift(128 | (v & 127));
  return bytes;
}
const label = (type: number, s: string) => {
  const data = new TextEncoder().encode(s);
  return [255, type, ...variable(data.length), ...data];
};
type Event = [tick: number, bytes: number[], priority?: number];

/** Type 1 Standard MIDI File. The tempo map and markers share one conductor
 * track. Each sounding part keeps its own track. Audio and effects stay in the mix. */
export function scoreMidi(source: Score | ScoredMusic, interpret?: Take): Uint8Array {
  const score = "score" in source ? source.score : source;
  const performance =
    "performance" in source && !interpret
      ? source.performance
      : score.parts.map((part) => performPart(score, part, interpret));
  const tempo = Math.max(1, Math.min(0xffffff, Math.round(60000000 / score.bpm)));
  const tick = (seconds: number) => Math.max(0, Math.round((seconds * 1e6 * ppq) / tempo));
  const end = tick(score.seconds);
  const tracks: number[][] = [];
  function track(name: string, events: Event[]) {
    const bytes = [0, ...label(3, name)];
    let last = 0;
    for (const [at, data] of events.sort((a, b) => a[0] - b[0] || (a[2] ?? 0) - (b[2] ?? 0))) {
      if (at > end) break;
      bytes.push(...variable(at - last), ...data);
      last = at;
    }
    bytes.push(...variable(end - last), 255, 47, 0);
    tracks.push([77, 84, 114, 107, ...word(bytes.length >>> 16), ...word(bytes.length), ...bytes]);
  }
  const markers: Event[] = (score.markers ?? []).map((m) => [tick(m.at), label(6, m.name)]);
  track("Conductor", [
    [0, [255, 81, 3, tempo >> 16, ...word(tempo)]],
    [0, [255, 88, 4, Math.max(1, byte(score.bar ?? 4)), 2, 24, 8]],
    ...markers,
  ]);
  let melodic = 0;
  for (const [i, part] of score.parts.entries()) {
    const level = partLevel(score, part);
    if (!level) continue;
    const notes = performance[i].filter((n) => n.key !== undefined && n.hit < score.seconds);
    if (!notes.length) continue;
    const slot = part.drums ? 9 : melodic++ % 15;
    const channel = part.drums ? 9 : slot + Number(slot >= 9);
    const program = part.program ?? 0;
    const data: Event[] = [];
    if (!part.drums) {
      data.push([0, [192 + channel, byte(program)]]);
      data.push([0, [176 + channel, 10, byte(((part.pan ?? 0) + 1) * 63.5)]]);
      data.push([0, [176 + channel, 7, byte(127 * level)]]);
      const seconds = part.clock === "seconds" ? 1 : 60 / score.bpm;
      for (const [at, value] of part.envelope ?? [])
        data.push([tick(at * seconds), [176 + channel, 11, byte(127 * value)]]);
    }
    const ends = new Map<number, Event>();
    for (const n of notes.sort((a, b) => a.hit - b.hit)) {
      const key = byte(n.key!);
      const at = tick(n.hit);
      if (at >= end) continue;
      const prior = ends.get(key);
      // A release and a re-attack on the same tick must occur in that order.
      if (prior && prior[0] > at) prior[0] = at;
      const off: Event = [
        Math.min(end, Math.max(at + 1, tick(n.hit + n.length))),
        [128 + channel, key, 0],
      ];
      ends.set(key, off);
      const v = n.velocity * (part.drums ? level : Math.max(1, level));
      data.push([at, [144 + channel, key, Math.max(1, byte(v * 127))], 1], off);
    }
    track(part.id, data);
  }
  return new Uint8Array([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    1,
    ...word(tracks.length),
    ...word(ppq),
    ...tracks.flat(),
  ]);
}
