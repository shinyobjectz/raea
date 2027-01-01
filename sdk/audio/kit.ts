// This module is bundled with the scene that asks for the recordings. The
// player and its decoder stay shared with the rest of the engine.
import { sampleBank, type SampleZone } from "raea/audio";
import piano from "./kit/notes.ogg?audio";
import notes from "./kit/notes.json";
import orchestra from "./kit/strings.ogg?audio";
import strings from "./kit/strings.json";
import percussion from "./kit/drums.ogg?audio";
import hits from "./kit/drums.json";

const voices: Record<string, SampleZone[]> = {};
function add(name: string, zone: SampleZone) {
  (voices[name] ??= []).push(zone);
}
function region(from: number, length: number, pre = 0) {
  return { from, to: from + length, accent: from + pre };
}
for (const n of notes) {
  add(n.part, {
    src: piano,
    root: n.key,
    velocity: n.level ? 0.9 : 0.4,
    level: 0.48,
    region: region(n.offset, n.length),
    release: 0.17,
  });
}
for (const n of strings) {
  add(n.part === "pluck" ? "pizzicato" : n.part, {
    src: orchestra,
    root: n.key,
    tune: -n.tune,
    level: 0.37,
    region: region(n.offset, n.length),
    release: 0.23,
  });
}
for (const [name, cuts] of Object.entries(hits))
  for (const cut of cuts)
    add(name, {
      src: percussion,
      region: region(cut.start, cut.count, cut.pre),
      level: name === "kick" ? 0.86 : name === "closed" || name === "open" ? 0.38 : 0.58,
    });
voices.snare = voices.body;
voices.hat = voices.closed;

/** Named zones are also available for remapping, retuning or layering. */
export const recordings = voices;
export const kit = sampleBank(recordings);
