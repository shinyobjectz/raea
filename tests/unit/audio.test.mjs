import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { bundle } from "../../sdk/player/build.ts";
import { clear, folder } from "./clear.mjs";

const { root, put } = folder("audio");
const cli = fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url));
const print = async (...args) => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [cli, "audio", ...args, "--json"],
    { cwd: root },
  );
  return JSON.parse(stdout);
};
const read = (result, name) => readFileSync(join(result.folder, name));
after(() => clear(root));

test("a JSON score prints the synths, stems, performed notes and MIDI outside a checkout", async () => {
  put(
    "grid.json",
    JSON.stringify({
      bpm: 100,
      seconds: 1.5,
      parts: [
        {
          id: "bass",
          phrases: [
            {
              at: 0,
              notes: [
                { at: 0, key: 38 },
                { at: 1, key: 45 },
              ],
            },
          ],
        },
        {
          id: "kit",
          drums: true,
          phrases: [
            {
              at: 0,
              notes: [
                { at: 0, key: 36 },
                { at: 0.5, key: 42 },
                { at: 1, key: 38 },
              ],
            },
          ],
        },
        { id: "mute", mute: true, phrases: [] },
      ],
    }),
  );
  const mix = await print("grid.json", "--out", "session", "--stems", "--lufs=-17");
  assert.equal(mix.rate, 48000);
  assert.equal(mix.seconds, 1.5);
  assert.ok(Math.abs(mix.lufs + 17) < 0.4, mix.lufs);
  assert.equal(mix.parts.length, 2);
  assert.deepEqual(
    mix.parts[1].hits.map((n) => n.at),
    [0, 0.3, 0.6],
  );
  assert.equal(read(mix, "score.mid").readUInt16BE(10), 3);
  assert.equal(read(mix, "mix.wav").readUInt16LE(20), 1);
  for (const p of mix.parts) {
    const data = read(mix, p.stem);
    assert.equal(data.readUInt16LE(20), 3);
    assert.equal(data.length, 44 + 48000 * 1.5 * 8);
    assert.ok(data.subarray(44).some(Boolean));
  }
  const again = await print("grid.json", "--out", "session", "--lufs=-17");
  assert.notEqual(again.folder, mix.folder);
  assert.deepEqual(read(again, "mix.wav"), read(mix, "mix.wav"));
});

test("custom PCM, a file with an arbitrary extension and early pitched attacks share the same clock", async () => {
  const impulse = new Float32Array(12000);
  impulse[2400] = 0.75;
  put("pulse.custom", Buffer.from(impulse.buffer));
  const scene = put(
    "custom.tsx",
    `
    import {film} from "raea";
    import {scoreMusic, sampleBytes, sampleBank} from "raea/audio";
    import path from "./pulse.custom?audio";
    const src=async()=>new Float32Array((await sampleBytes(path)).buffer);
    const bank=sampleBank({
      metal:{src,root:60,region:{from:0,to:12000,accent:2400}},
      wood:{src:()=>({channels:[new Float32Array([.5,0,0,0])],sampleRate:24000})}
    });
    let count=0;
    export const track=scoreMusic({seconds:1,bpm:120,parts:[{
      id:"metal",phrases:[{at:0,notes:[
        {at:0,key:72},{at:.5,key:60},{at:1,voice:"wood"}
      ]}]
    }]},bank,()=>({shift:.01*count++}));
    export default film({width:180,height:180,frames:30,view:()=><music src={track}/>});
  `,
  );
  const mix = await print("custom.tsx", "--stems");
  assert.deepEqual(
    mix.parts[0].hits.map((n) => n.at),
    [0, 0.26, 0.52],
  );
  const stem = read(mix, mix.parts[0].stem);
  for (const at of [0, 12480, 24960])
    assert.ok(stem.readFloatLE(44 + 8 * at) > 0.2, "attack at " + at);
  const page = await bundle(scene);
  assert.equal(page.files.size, 1);
  assert.ok(!page.bundle.code.includes(root));
});

test("sample banks select root, velocity and alternating takes, and use a custom fallback", async () => {
  put(
    "zone.ts",
    `
    import {sampleBank,scoreMusic} from "raea/audio";
    const cut=(value,root=60,velocity=.6)=>({
      src:Float32Array.from({length:1000},()=>value),root,velocity,
    });
    const bank=sampleBank({mark:[cut(.12),cut(.3),cut(.4,60,1),cut(.65,72)]},(T,out,notes)=>{
      if (notes.length!==1 || notes[0].voice!=="lead") throw Error("unexpected fallback");
      new T.Synth().connect(out).triggerAttackRelease("C4",.1,notes[0].hit,.5);
    });
    export default scoreMusic({seconds:1.25,bpm:120,parts:[{
      id:"mark",phrases:[{at:0,notes:[
        {at:0,key:60,velocity:.6},{at:.5,key:60,velocity:.6},{at:1,key:61},
        {at:1.5,key:72,velocity:.6},{at:2,voice:"lead"},
      ]}]
    }]},bank);
  `,
  );
  const mix = await print("zone.ts", "--stems");
  const stem = read(mix, mix.parts[0].stem);
  for (const [index, expected] of [0.072, 0.18, 0.4, 0.39].entries()) {
    // Equal-power pan sends the centered mono signal to both channels.
    const level = stem.readFloatLE(44 + 8 * (12000 * index + 100)) * Math.SQRT2;
    assert.ok(Math.abs(level - expected) < 0.01, "got " + level + " for " + expected);
  }
  assert.ok(stem.subarray(44 + 48000 * 8).some(Boolean));
});

test("the recorded kit is opt-in and the supplied score is usable as both a page and a track", async () => {
  const basic = put(
    "sine.tsx",
    `
    import {film} from "raea";
    import {music} from "raea/audio";
    export const track=music(.5,T=>new T.Synth().toDestination().triggerAttackRelease(220,.25,0));
    export default film({width:360,height:180,frames:15,view:()=><music src={track}/>});
  `,
  );
  assert.equal((await bundle(basic)).files.size, 0);
  const plain = await print("sine.tsx");
  assert.ok(plain.peakDbfs < 0 && plain.peakDbfs > -40);
  assert.equal(plain.midi, undefined);
  const copy = put("study.tsx", readFileSync(new URL("../../sdk/help/score.tsx", import.meta.url)));
  const { files, bundle: scene } = await bundle(copy);
  assert.deepEqual(scene.sounds, [], "the game player leaves banks to the sampler");
  assert.equal(files.size, 3);
  const report = await print("study.tsx");
  assert.equal(report.parts.length, 5);
  assert.equal(report.seconds, 16);
  assert.ok(report.lufs !== null && report.lufs > -35 && report.lufs < 0);
  assert.ok(report.automation.some((l) => l.target === "master"));
});

test("one portable recording library works for both MIDI parts and Foley, retaining credits", async () => {
  const wave = new Float32Array(4800);
  wave[480] = 0.55;
  const { wav } = await import("../../sdk/sound.ts");
  put("studio/latch.wav", wav([wave]));
  put(
    "studio/library.json",
    JSON.stringify({
      Latch: { files: ["latch.wav"], attack: 0.01, root: 60, credit: "Studio one" },
    }),
  );
  put(
    "chart.json",
    JSON.stringify({
      bpm: 120,
      seconds: 0.5,
      parts: [{ id: "Latch", phrases: [{ at: 0.5, notes: [{ at: 0, key: 72 }] }] }],
    }),
  );
  const data = await print("chart.json", "--library", "studio", "--out", "session", "--stems");
  const part = read(data, data.parts[0].stem);
  assert.ok(part.readFloatLE(44 + 12000 * 8) > 0.25);
  assert.ok(!part.subarray(44, 44 + 11998 * 8).some(Boolean));
  assert.match(read(data, "CREDITS.txt").toString(), /Studio one/);
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [cli, "foley", "--library", "studio", "--set", "sound=Latch", "--out", "effect", "--json"],
    { cwd: root },
  );
  const result = JSON.parse(stdout);
  assert.equal(result.takes[0].plan.name, "Latch");
  assert.match(read(result, "CREDITS.txt").toString(), /Studio one/);
});
