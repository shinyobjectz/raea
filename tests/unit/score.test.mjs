import { test } from "node:test";
import assert from "node:assert/strict";
import { partLevel, performPart } from "../../sdk/score.ts";
import { scoreMidi } from "../../sdk/midi.ts";

const keys = {
  id: "Keys",
  program: 4,
  phrases: [
    {
      at: 0,
      transpose: 12,
      repeat: 2,
      every: 2,
      notes: [{ at: 0, key: 48, length: 3, velocity: 0.8 }],
    },
  ],
};
const cue = {
  id: "Slide",
  clock: "seconds",
  phrases: [{ at: 0.08, notes: [{ at: 0.02, attack: 0.2, length: 0.6 }] }],
};
const score = { bpm: 120, seconds: 2, parts: [keys, cue], markers: [{ at: 1, name: "Lift" }] };

test("musical phrases and picture-time events share a performance without rewriting the score", () => {
  const original = structuredClone(score);
  const take = ({ repeat }) => ({ shift: repeat * 0.016, gate: 0.5, strength: 0.75, color: 0.3 });
  const played = performPart(score, keys, take);
  assert.deepEqual(
    played.map((n) => [n.key, n.beat, n.grid, n.hit, n.length]),
    [
      [60, 0, 0, 0, 0.75],
      [60, 2, 1, 1.016, 0.75],
    ],
  );
  assert(Math.abs(played[1].velocity - 0.6) < 1e-12);
  assert.equal(played[0].color, 0.3);
  const [early] = performPart(score, cue);
  assert.equal(early.start, 0);
  assert(Math.abs(early.skip - 0.1) < 1e-12);
  assert.equal(early.hit, performPart({ ...score, bpm: 95 }, cue)[0].hit);
  assert.deepEqual(original, score);
});

test("solo and mute affect playback and export while a stem is still editable", () => {
  const solo = { ...cue, solo: true };
  const s = { ...score, parts: [keys, solo] };
  assert.equal(partLevel(s, keys), 0);
  assert.equal(partLevel(s, solo), 1);
  assert.equal(partLevel(s, { ...solo, mute: true }), 0);
  assert.equal(performPart(s, keys).length, 2);
  assert.equal(Buffer.from(scoreMidi(s)).readUInt16BE(10), 1);
});

test("MIDI keeps the conductor, performed note timing, re-attacks and percussion channel", () => {
  const kit = {
    id: "Kit",
    drums: true,
    phrases: [{ at: 0, notes: [{ at: 0, key: 36, length: 0.2 }] }],
  };
  const bytes = Buffer.from(scoreMidi({ ...score, parts: [...score.parts, kit] }));
  assert.equal(bytes.subarray(0, 4).toString(), "MThd");
  assert.deepEqual(
    [bytes.readUInt16BE(8), bytes.readUInt16BE(10), bytes.readUInt16BE(12)],
    [1, 3, 960],
  );
  assert(bytes.includes(Buffer.from([0xff, 6, 4, ...Buffer.from("Lift")])));
  assert(bytes.includes(Buffer.from([0xc0, 4])));
  assert(bytes.includes(Buffer.from([0x99, 36, 127])));
  assert(bytes.includes(Buffer.from([0x8f, 0, 0x80, 60, 0, 0, 0x90, 60, 102])));
  assert(bytes.includes(Buffer.from([0x8f, 0, 0x80, 60, 0, 0, 0xff, 47, 0])));
  assert(!bytes.includes("Slide"));
  const shifted = Buffer.from(scoreMidi(score, () => ({ shift: 0.125 })));
  assert(shifted.includes(Buffer.from([0x81, 0x70, 0x90, 60, 102])));
});

test("MIDI and an instrument swap reuse the chosen take, even for a stateful interpreter", async () => {
  const { scoreMusic } = await import("../../sdk/score.ts");
  let calls = 0;
  const track = scoreMusic(score, undefined, () => ({ shift: ++calls * 0.01 }));
  const used = calls;
  const changed = track.withSamples({ Keys: { src: new Float32Array(480) } });
  assert.deepEqual(scoreMidi(track), scoreMidi(changed));
  assert.notDeepEqual(scoreMidi(score), scoreMidi(track));
  assert.equal(calls, used);
});
