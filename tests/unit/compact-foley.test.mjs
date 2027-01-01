// The model and recordings used for the listening study aren't dependencies
// of these tests. Build a tiny bank and picture from scratch in a temp folder.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL, fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { clear, folder, until } from "./clear.mjs";
import { CHROME, chrome } from "./chrome.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";
import { foley } from "../../sdk/edit/foley.ts";
import { rank } from "../../sdk/edit/foley/choice.ts";
import { tracker, motion, shots } from "../../sdk/edit/foley/motion.ts";
import { blank, firstCue, propose } from "../../sdk/edit/foley/plan.ts";
import { composeScene, foreground } from "../../sdk/edit/foley/scene.ts";
import { layerNote } from "../../sdk/edit/foley/draft.ts";
import { referenceTone, cutTone, nearest } from "../../sdk/edit/foley/tone.ts";
import { predict, peaks, pressureCurve, floorContact } from "../../sdk/edit/foley/predict.ts";
import { stagePlan } from "../../sdk/edit/foley/placement.ts";
import { openPalette, perform, renderTrack } from "../../sdk/edit/foley/perform.ts";

const { root, put } = folder("compact-foley");
const path = (name) => join(root, name);
const cli = fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url));
const call = async (...args) => {
  const result = await promisify(execFile)(process.execPath, [cli, "foley", ...args, "--json"], {
    cwd: root,
    env: { ...process.env, RAEA_MODELS: path("empty"), RAEA_SA3: "/no-such-program" },
  });
  return JSON.parse(result.stdout);
};
const weights = Buffer.alloc(41);
weights.writeFloatLE(0.25, 0);
weights.writeInt8(2, 8);
weights.writeFloatLE(1, 10);
weights.writeInt8(1, 18);
weights.writeFloatLE(0.8, 31);
const offset = 12 * 48000 + 123,
  n = 9600,
  attack = 960;
const palette = {
  weights: weights.toString("base64"),
  cuts: [[offset, n, attack, attack, attack, 0.1]],
  materials: [
    { name: "Lamp", action: "hit", words: "light switch / lamp", cuts: [0] },
    { name: "Ball", action: "bounce", words: "ball basketball bounce / court", cuts: [0] },
    { name: "Shoe", action: "series", words: "shoe sneaker squeak / court basketball", cuts: [0] },
    { name: "Rub", action: "rub", words: "rub coat fabric sleeve / move", cuts: [0] },
    {
      name: "Rice",
      action: "scatter",
      words: "rice grain / pour",
      cuts: [0],
      grains: [95, 0.003, 970],
    },
    { name: "Door", action: "settle", words: "door panel / latch", cuts: [0] },
  ],
};
const audio = new Float32Array(offset + n + 4800);
for (let j = 0; j < 2300; j++)
  audio[offset + attack + j] = 0.6 * Math.cos(0.29 * j) * Math.exp(-j / 480);
const file = path("palette.json"),
  source = path("shot.mp4");
const grain = () => ({
  rows: Array.from({ length: 72 }, (_, i) => {
    const x = i < 8 || i >= 54 ? 0 : 1 + Math.sin(0.51 * i) * 0.4;
    return [x, x * 12, x * 0.4, 3 * x, 4 * x, 3 * x, x, 0.1 * x, x];
  }),
  tips: Array(72).fill(1),
  streaks: Array.from({ length: 72 }, () => []),
});
before(async () => {
  put("palette.json", JSON.stringify(palette));
  put("CREDITS.txt", "Test impulses");
  await ffmpeg(
    [
      "-f",
      "f32le",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-i",
      "-",
      "-c:a",
      "libopus",
      "-b:a",
      "24k",
      path("sounds.opus"),
    ],
    new Uint8Array(audio.buffer),
  );
  const input = Buffer.alloc(48 * 128 * 72, 255);
  input.fill(0, 0, 24 * 128 * 72);
  await ffmpeg(
    [
      "-f",
      "rawvideo",
      "-pixel_format",
      "gray",
      "-video_size",
      "128x72",
      "-framerate",
      "24",
      "-i",
      "-",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      source,
    ],
    input,
  );
  await ffmpeg([
    "-i",
    source,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    path("audible.mp4"),
  ]);
});
after(() => clear(root));
test("the camera clock is independent of any soundtrack", async () => {
  const a = await motion(source),
    b = await motion(path("audible.mp4"));
  assert.deepEqual(b, a);
  assert.equal(a.rows.length, 48);
  assert.equal((await motion(source, 0, 0.5)).rows.length, 12);
  const { choices, arrange } = propose(palette, a, { note: "Turn on light switch" });
  assert.equal(choices[0].name, "Lamp");
  assert.equal(arrange(palette.materials[0]).layers[0].at, 48000);
  assert.equal(arrange(palette.materials[0], 0, 7213).layers[0].at, 7213);
});
test("a known edit boundary cannot create a flash or other motion in the neighboring shots", async () => {
  const segments = [];
  for await (const scene of shots(source, [0, 24, 48])) segments.push(scene);
  assert.deepEqual(
    segments.map((s) => s.rows.length),
    [24, 24],
  );
  assert(segments.every((s) => s.rows.every((row) => row.every((v) => v === 0))));
});
test("directions and negative phrases distinguish shoe squeaks and ball hits", () => {
  const pick = (d) => rank(d, palette, 0.25)[0].name;
  assert.equal(pick({ note: "Basketball bouncing on the court, no sneaker squeak" }), "Ball");
  assert.equal(
    pick({
      note: "Basketball court",
      tags: { action: "sneakers squeaking", avoid: "ball bounce" },
    }),
    "Shoe",
  );
  assert.equal(pick({ tags: { sound: "Rub" } }), "Rub");
  const hinge = { ...palette.materials[0], name: "Hinge", words: "swing spring latch" };
  const options = rank(
    { note: "Gate swings, springs and latches" },
    { ...palette, materials: [hinge] },
    0.8,
  );
  assert.equal(options[0].matches.length, 3);
  assert.equal(rank({ note: "anything at all" }, palette, 0.9).length, palette.materials.length);
});
test("still pictures can be silent and explicit cues still play", () => {
  const tracker1 = tracker();
  for (let i = 0; i < 30; i++) tracker1.push(new Uint8Array(128 * 72));
  const still = tracker1.finish();
  const { arrange, cue } = propose(palette, still);
  assert.notEqual(cue, "direction");
  assert.equal(arrange(palette.materials[0]).layers.length, 0);
  const plan = arrange(palette.materials[0], 0, 1249);
  const rendered = perform(plan, { palette, audio });
  assert.equal(
    rendered.findIndex((v) => v !== 0),
    1249,
  );
  assert.deepEqual(peaks([0.5, 1, 0.7, 0.8, 0.2, 0.9], 0.2, 3), [1, 5]);
  assert.throws(() => predict(still, ""), /motion model/);
});
test("arbitrary sample offsets survive speed changes and very short shots", () => {
  for (const rate of [1, 0.5, 2, 0.73, 1.17]) {
    const plan = {
      frames: 3,
      action: "hit",
      name: "short",
      layers: [{ cut: 0, at: 2357, db: 0, rate }],
    };
    const a = perform(plan, { palette, audio });
    assert.equal(a.length, 6000);
    assert(a.every(Number.isFinite));
    assert.equal(
      a.findIndex((v) => v !== 0),
      2357,
    );
    assert(Math.abs(a[2357]) > 0.1);
  }
});
test("one reproducible gesture can drive many irregular grains", () => {
  const input = grain(),
    m = palette.materials[4],
    { arrange } = propose(palette, input, { note: "Pouring rice" }, 77);
  const plan = arrange(m),
    other = arrange(m, 1);
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.activity.length, 72);
  const p = perform(plan, { palette, audio });
  assert(p.some((v) => v !== 0) && p.every(Number.isFinite));
  const signal = (x) => Buffer.from(perform(x, { palette, audio }).buffer);
  assert(signal(JSON.parse(JSON.stringify(plan))).equals(Buffer.from(p.buffer)));
  assert(!signal(other).equals(Buffer.from(p.buffer)));
  const rub = arrange(palette.materials[3]);
  assert(perform(rub, { palette, audio }).every(Number.isFinite));
});
test("a partial Opus decode matches the bank across the seek", async () => {
  const plan = {
    frames: 24,
    name: "test",
    action: "hit",
    layers: [{ cut: 0, at: 10347, rate: 0.92, db: 0 }],
  };
  const full = await openPalette(file),
    one = await openPalette(file, [plan]);
  assert.equal(one.offset, offset);
  assert.equal(one.audio.length, n);
  assert.equal(one.audio.buffer.byteLength, n * 4);
  assert(Buffer.from(perform(plan, full).buffer).equals(Buffer.from(perform(plan, one).buffer)));
});
test("local drafts write stereo previews, keep credits and replay without the picture", async () => {
  const args = [
    "--palette",
    file,
    "--on",
    source,
    "--out",
    "takes",
    "--takes",
    "2",
    "--note",
    "light switch",
  ];
  const data = await call(...args);
  assert.equal(data.takes.length, 2);
  assert.equal(data.events[0].at, 48000);
  assert.equal(data.palette.choices[0].name, "Lamp");
  assert.equal(data.takes[0].plan.layers[0].at, 48000);
  assert(!data.notes.length);
  assert.equal(readFileSync(path("takes/CREDITS.txt"), "utf8"), "Test impulses");
  const original = readFileSync(path("takes/take-1.wav"));
  assert.equal(original.readUInt16LE(22), 2);
  assert.equal(original.length, 44 + 4 * 96000);
  assert(!original.equals(readFileSync(path("takes/take-2.wav"))));
  const again = await call(...args);
  assert.notEqual(again.folder, data.folder);
  assert(original.equals(readFileSync(join(again.folder, "take-1.wav"))));
  const flat = await call(...args, "--set", "perspective=flat");
  assert.equal(readFileSync(join(flat.folder, "take-1.wav")).readUInt16LE(22), 1);
  data.video = "missing.mp4";
  const rep = async (name) => {
    put("takes/plan.json", JSON.stringify(data));
    const out = await call(
      "--palette",
      "palette.json",
      "--replay",
      "takes/plan.json",
      "--out",
      name,
    );
    return readFileSync(join(out.folder, out.takes[0].src));
  };
  assert(original.equals(await rep("reprint")));
  data.takes[0].plan.layers[0].at += 1103;
  assert(!original.equals(await rep("moved")));
});
test("a missing palette leaves other effects available and never falls through to sa3", async () => {
  const report = await call(
    "audible.mp4",
    "--palette",
    "missing.json",
    "--on",
    source,
    "--takes",
    "3",
    "--out",
    "bad",
  );
  assert.equal(report.takes[0].src, "../audible.mp4");
  assert(report.notes.some((s) => s.startsWith("Palette:")));
  assert(!report.notes.some((s) => s.includes("generator") || s.includes("Seed ")));
  assert(!existsSync(path("bad/take-1.wav")));
});
test("the listening page starts an already aligned track at the picture origin", {
  skip: !CHROME,
}, async () => {
  const data = await foley({
    files: [],
    on: source,
    note: "light switch",
    out: path("review"),
    palette: file,
  });
  const tab = await chrome(pathToFileURL(join(data.folder, "listen.html")).href);
  try {
    await until(() =>
      tab.run("video.readyState>0 && !!document.querySelector('article nav button')"),
    );
    await tab.run('document.querySelectorAll("article nav button")[1].click()');
    await until(() => tab.run("!!sound?.buffer"));
    assert.deepEqual(
      await tab.run("[sound.buffer.duration,sound.buffer.numberOfChannels,at()-active.accent]"),
      [2, 2, 0],
    );
    await tab.run('time.value="1.5";update()');
    assert.equal(await tab.run("at()-active.accent"), 0);
    await tab.run(
      'active.card.querySelector("nav input").value=".7";active.card.querySelector("nav input").onchange()',
    );
    assert.equal(await tab.run("at()-active.accent"), 38400);
    await tab.run(
      '[...active.card.querySelectorAll("button")].find(b=>b.textContent==="As timed").click()',
    );
    assert.equal(await tab.run("at()-active.accent"), 0);
    await tab.run(
      'stop();[...active.card.querySelectorAll("button")].find(b=>b.textContent==="Earlier 10 ms").click()',
    );
    assert.equal(await tab.run("alignment(active).at-alignment(active).accent"), -480);
    assert((await tab.run('get("code").textContent')).includes("accent: 72480"));
    await tab.run(
      'const later=[...active.card.querySelectorAll("button")].find(b=>b.textContent==="Later 10 ms");later.click();later.click()',
    );
    assert.equal(await tab.run("alignment(active).at-alignment(active).accent"), 480);
    assert((await tab.run('get("code").textContent')).includes("at: 72480"));
    assert.deepEqual(
      tab.said.filter((s) => s.includes("Error")),
      [],
    );
  } finally {
    await tab.close();
  }
});

const energy = (x) => x.reduce((s, v) => s + v * v, 0);
const single = {
  frames: 24,
  action: "hit",
  name: "strike",
  layers: [{ cut: 0, at: 2357, db: 0, rate: 1 }],
};
test("heft changes the body of a hit independently of position, force and timing", () => {
  const kit = { palette, audio };
  const plan = (weight, distance = "1", pan = "0") =>
    stagePlan(single, grain(), { tags: { weight, force: "0.5", pan, distance, room: "0" } });
  const light = renderTrack(plan("0.1"), kit),
    heavy = renderTrack(plan("0.9"), kit);
  // Compare low band power as a fraction of total energy at the same mic.
  function bass(x) {
    let y = 0,
      sum = 0;
    for (const v of x) {
      y += 0.029 * (v - y);
      sum += y * y;
    }
    return sum / energy(x);
  }
  assert(bass(heavy[0]) > 2 * bass(light[0]));
  for (const track of [light, heavy]) {
    assert.equal(track.length, 2);
    for (const channel of track) {
      assert.equal(
        channel.findIndex((v) => v !== 0),
        2357,
      );
      assert(channel.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.940001));
    }
  }
  const near = renderTrack(plan("0.65", "1", "-0.6"), kit);
  const far = renderTrack(plan("0.65", "7", "-0.6"), kit);
  assert(energy(near[0]) > 3 * energy(near[1]));
  assert(energy(near[0]) > 4 * energy(far[0]));
  assert(!single.placement);
});
test("a moving source tracks the camera and can be placed explicitly", () => {
  const input = grain();
  input.locations = Array.from({ length: 72 }, (_, i) => [i / 36 - 1, 0.01 + i * 0.004, 1]);
  const plan = { ...single, frames: 72, action: "step" };
  const { path } = stagePlan(plan, input).placement;
  assert(path[0].pan < -0.4 && path.at(-1).pan > 0.4);
  assert(path[0].distance > path.at(-1).distance);
  const explicit = stagePlan(plan, input, {
    tags: { distance: "5", pan: "right", weight: "light", occlusion: ".2" },
  });
  assert.deepEqual(explicit.placement.path, [{ frame: 0, pan: 0.55, distance: 5 }]);
  assert.equal(explicit.placement.occlusion, 0.2);
  assert.equal(explicit.placement.weight, 0.16);
  assert.equal(stagePlan(plan, input, { tags: { perspective: "flat" } }), plan);
});
test("nudges move the whole sound by an exact sample count, including sustained gestures", () => {
  const kit = { palette, audio },
    input = grain();
  const { arrange } = propose(palette, input);
  for (const base of [single, arrange(palette.materials[3]), arrange(palette.materials[4])]) {
    const plan = stagePlan(base, input);
    const original = renderTrack(plan, kit);
    for (const offset of [-719, 608]) {
      const d = { tags: { offsetMs: String(offset / 48) } };
      const shifted = stagePlan(base, input, d);
      assert.equal(shifted.offset, offset);
      const result = renderTrack(shifted, kit);
      for (const [i, ch] of result.entries()) {
        const expected = new Float32Array(ch.length);
        expected.set(
          original[i].subarray(Math.max(0, -offset), ch.length - Math.max(0, offset)),
          Math.max(0, offset),
        );
        assert(Buffer.from(expected.buffer).equals(Buffer.from(ch.buffer)));
      }
      assert.equal(stagePlan(base, input, d, true).offset, undefined);
    }
  }
});
test("fractional landings can be revisited and never move a manual cue", () => {
  const x = grain();
  for (let i = 0; i < x.rows.length; i++)
    x.rows[i][0] = i < 10 ? 25 : i === 10 ? 14 : i === 11 ? 8 : 0;
  const base = { ...single, action: "settle", layers: [{ ...single.layers[0], at: 18000 }] };
  const staged = stagePlan(base, x);
  assert(staged.layers[0].at > 18000 && staged.layers[0].at < 24000);
  assert(staged.layers[0].at % 2000);
  assert.equal(staged.layers[0].proposed, 18000);
  assert.equal(stagePlan(base, x, { tags: { timing: "predicted" } }).layers[0].at, 18000);
  assert.equal(stagePlan(base, x, { tags: { offsetMs: "5" } }, true).layers[0].at, 18000);
});

test("one visible burst can include a squeeze, spray and return", () => {
  const picture = grain();
  picture.highlights = picture.rows.map((_, i) => (i >= 20 ? 40 : i === 7 ? 110 : 4));
  const spray = { name: "aerosol", words: "spray", action: "burst", cuts: [0] };
  const { arrange, stage } = propose(palette, picture, { note: "spray" });
  const plan = stage(arrange(spray));
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.layers[0].at, 40000);
  assert.equal(plan.layers[0].anchor, "peak");
  assert.equal(stage(arrange(spray, 0, 12103), true).layers[0].at, 12103);
});
test("changing heft alone does not move the microphone or change the chosen material", () => {
  const x = grain();
  x.locations = x.rows.map(() => [0.45, 0.06, 1]);
  const from = (weight) => stagePlan(single, x, { tags: { weight } });
  assert.deepEqual(from("light").placement.path, from("heavy").placement.path);
  assert.equal(rank({ tags: { weight: "light" } }, palette, 0.25)[0].matches.length, 0);
});
test("the CLI honors an authored sample mark ahead of automatic timing", async () => {
  const opts = [
    "--palette",
    file,
    "--on",
    source,
    "--out",
    "placed",
    "--note",
    "light switch",
    "--set",
    "offsetMs=-15.5",
    "--set",
    "distance=3",
    "--set",
    "pan=-0.4",
  ];
  const auto = await call(...opts);
  assert.equal(auto.events[0].at, 48000 - 744);
  const custom = await call(...opts, "--at", "0:00.125");
  assert.equal(custom.events[0].at, 6000);
  const plan = custom.takes[0].plan;
  assert.equal(plan.layers[0].at, 6000);
  assert(!plan.offset);
  assert.deepEqual(plan.placement.path, [{ frame: 0, pan: -0.4, distance: 3 }]);
});

test("the mono sum before camera placement matches the scene mixer through overlaps and cropped attacks", () => {
  const kit = { palette, audio };
  for (const at of [-233, 0, 1955, 2001, 25904, 47998]) {
    const plan = {
      ...single,
      frames: 24,
      layers: [
        { at, cut: 0, db: 0, rate: 1.1 },
        { at: at + 1393, cut: 0, db: -4, rate: 0.83 },
        { at: at + 1902, cut: 0, db: -1, rate: 1.78, follow: true },
        { at: 23310, cut: 0, db: -3, rate: 1.3 },
      ],
      activity: Array.from({ length: 24 }, (_, i) => Math.cos(i * 0.7) * 0.4 + 0.6),
    };
    const dry = perform(plan, kit);
    const neutral = perform({ ...plan, placement: { weight: 0.5, force: 0 } }, kit);
    assert(Buffer.from(dry.buffer).equals(Buffer.from(neutral.buffer)), "different sum near " + at);
  }
});

test("the action can outweigh an incidental object name when glass is hit or filled", () => {
  const testKit = {
    ...palette,
    materials: [
      { name: "Liquid", action: "flow", words: "pour water fill bottle / glass", cuts: [0] },
      { name: "Ring", action: "hit", words: "glass clink crystal / chime", cuts: [0] },
    ],
  };
  const pick = (note) => rank({ note }, testKit, 0.3)[0];
  assert.equal(pick("A glass bottle hits a hard surface").name, "Ring");
  assert.equal(pick("Water pours into a glass bottle").name, "Liquid");
  assert.equal(pick("A glass bottle, no hits").name, "Liquid");
  assert.equal(pick("A hit").matches.length, 0);
  assert.deepEqual(rank({ tags: { action: "hit", object: "glass" } }, testKit, 0.2)[0].matches, [
    "glass",
    "hit",
  ]);
});

test("a pair needs two distinct clues and a named edit stays available", () => {
  const b = {
    name: "Rolling",
    action: "roll",
    words: "wheel / smooth",
    pair: ["wheel cart", "wheel roll"],
    cuts: [0],
  };
  const a = { name: "Lock", action: "hit", words: "wheel / latch", cuts: [0] };
  const kit = { ...palette, materials: [a, b] };
  assert.equal(rank({ note: "wheel" }, kit, 0.8)[0].name, "Lock");
  assert.equal(rank({ note: "wheel rolling" }, kit, 0.8)[0].name, "Rolling");
  assert.equal(rank({ note: "wheel, no rolling" }, kit, 0.8)[0].name, "Lock");
  assert.equal(
    rank({ note: "wheel rolling smooth cart", tags: { sound: "Lock" } }, kit, 0.2)[0].name,
    "Lock",
  );
  b.pair[1] = "different";
  assert.equal(rank({ note: "wheel rolling" }, kit, 0.5)[0].matches.length, 2);
  assert.equal(
    rank({ note: "tape" }, { ...palette, materials: [{ ...a, words: "tap" }] }, 0.5)[0].matches
      .length,
    0,
  );
});

test("measured low energy and brightness select cuts independently of camera movement", () => {
  const kit = {
    ...palette,
    cuts: [palette.cuts[0], palette.cuts[0]],
    timbres: [
      [220, 30],
      [20, 242],
    ],
  };
  const m = { name: "Test", action: "hit", words: "object", cuts: [0, 1] };
  const make = (weight, force, variant = 0) =>
    propose(kit, grain(), { tags: { weight, force } }).arrange(m, variant, 1000).layers[0];
  assert.equal(make("0.95", "0.5").cut, 0);
  assert.equal(make("0.15", "0.5").cut, 1);
  assert.equal(make("0.5", "0.95").cut, 1);
  assert.equal(make("0.95", "0.5", 1).cut, 1);
  const dry = { ...single, name: "Test", action: "hit" };
  assert.deepEqual(
    stagePlan(dry, grain(), { note: "object, no heavy slam" }).placement,
    stagePlan(dry, grain(), { note: "object" }).placement,
  );
});

test("a learned contact is an alternate estimate that leaves authored cues intact", () => {
  const picture = grain();
  picture.locations = picture.rows.map(() => [0, 0.3, 1]);
  picture.impacts = picture.rows.map((_, i) => [
    i === 37 ? 0.58 : i === 38 ? 0.39 : 0.2,
    ...Array(28).fill(0),
  ]);
  const coefficients = Buffer.alloc(51 * 9);
  coefficients.writeInt8(127, 51 * 4 + 22);
  const kit = { ...palette, contact: coefficients.toString("base64") };
  const m = { name: "Stone", action: "hit", words: "stone", cuts: [0] };
  const estimate = (timing, at, materials = kit) => {
    const e = propose(materials, picture, { note: "stone", tags: { timing } });
    return e.stage(e.arrange(m, 0, at), at !== undefined).layers[0].at;
  };
  assert.equal(estimate(), estimate(undefined, undefined, palette));
  assert.equal(estimate("learned", 19829), 19829);
  assert.equal(estimate("learned", undefined, { ...kit, contact: "" }), estimate());
  assert(Math.abs(estimate("learned") / 2000 - 37) < 0.5);
  assert.notEqual(estimate("learned"), estimate());
  assert.notEqual(estimate("learned") % 2000, 0);
});

test("a sparse decode loads every distant voice and the whole grain list", async () => {
  const other = { ...palette, cuts: [[0, 4800, 2, 5, 12, 0.1], palette.cuts[0]] };
  const plan = {
    frames: 24,
    action: "hit",
    name: "test",
    layers: [
      {
        at: 1000,
        cut: 0,
        rate: 1,
        db: 0,
        grains: { seed: 7, cuts: [1, 0], density: 33, decay: 0.01, vessel: 511 },
      },
      { at: 12345, cut: 1, rate: 0.78, db: 0 },
    ],
  };
  const partial = await openPalette(file, [plan], other);
  assert.equal(partial.audio.length, n + 4800);
  assert.equal(partial.positions.get(1), 4800);
  const all = await openPalette(file, undefined, other);
  assert.deepEqual(perform(plan, partial), perform(plan, all));
  assert.equal((await openPalette(file, [], other)).audio.length, 0);
});

test("a bed moves on silent frames and uses an alternate source after the seam", () => {
  const picture = grain();
  picture.rows = picture.rows.map((r) => r.map(() => 0));
  const m = { name: "Rain", action: "bed", words: "rain", cuts: [0, 1] };
  const kit = {
    ...palette,
    materials: [m],
    cuts: [
      [0, 24000, 0, 0, 0, 0.15],
      [24000, 48000, 0, 0, 0, 0.15],
    ],
  };
  const sound = Float32Array.from(
    { length: 72000 },
    (_, i) => 0.15 * Math.sin(i * (i < 24000 ? 0.21 : 0.068)),
  );
  const bank = { audio: sound, palette: kit };
  const controls = { pan: "-0.7", panEnd: "0.8", distance: "1", distanceEnd: "6", room: "0" };
  const e = propose(kit, picture, { note: "Rain", tags: controls });
  const plan = e.stage(e.arrange(m));
  assert.equal(plan.layers.length, 1);
  assert.deepEqual(plan.layers[0].texture.pool, [0, 1]);
  assert.equal(plan.placement.path[0].pan, -0.7);
  assert.deepEqual(plan.placement.path.at(-1), { frame: 71, pan: 0.8, distance: 6 });
  const a = renderTrack(plan, bank);
  assert(a.every((ch) => ch.every(Number.isFinite) && ch.at(-1000) !== 0));
  assert.deepEqual(renderTrack(JSON.parse(JSON.stringify(plan)), bank), a);
  const base = {
    ...plan,
    placement: { ...plan.placement, path: [{ frame: 0, distance: 1, pan: 0 }] },
  };
  const [l, r] = renderTrack(base, bank);
  const [mono] = renderTrack({ ...base, placement: { ...base.placement, width: 0 } }, bank);
  assert(l.some((v, i) => Math.abs(v - r[i]) > 0.01));
  assert(l.every((v, i) => Math.abs((v + r[i]) / 2 - mono[i]) < 1e-6));
  const one = renderTrack(
    {
      ...base,
      layers: base.layers.map((layer) => ({ ...layer, texture: { ...layer.texture, pool: [0] } })),
    },
    bank,
  )[0];
  // Each mix has a single loudness adjustment computed over the whole shot.
  const gain = l[2000] / one[2000];
  assert(l.slice(0, 4096).every((v, i) => Math.abs(v - gain * one[i]) < 1e-6));
  assert(l.some((v, i) => i > 24000 && Math.abs(v - gain * one[i]) > 0.01));
});

test("rolling, rubbing and motors stay on one playhead through quiet patches", () => {
  for (const action of ["roll", "friction", "motor"]) {
    const m = { name: action, action, words: action, cuts: [0] };
    const e = propose(palette, grain(), { note: action });
    const plan = e.stage(e.arrange(m));
    assert.equal(plan.layers.length, 1);
    assert.equal(plan.layers[0].at, 0);
    assert.equal(plan.layers[0].sustain, plan.frames * 2000);
    assert(plan.activity.some((x) => x > 0.5));
    assert(plan.activity.some((x) => x < 0.25));
    assert(renderTrack(plan, { palette, audio }).every((ch) => ch.every(Number.isFinite)));
  }
});

test("a text-only request can specify a count, stereo travel, and exact first cue", async () => {
  const data = await call(
    "--palette",
    file,
    "--note",
    "Ball",
    "--seconds",
    "1.5",
    "--at",
    "0:00.125",
    "--set",
    "count=3",
    "--set",
    "travel=1",
    "--set",
    "panEnd=0.9",
    "--out",
    "text-only",
  );
  const plan = data.takes[0].plan;
  assert.equal(plan.frames, 36);
  assert.equal(plan.layers.length, 3);
  assert.equal(plan.layers[0].at, 6000);
  assert(plan.layers[1].at > 6000);
  assert.equal(plan.placement.travel, true);
  assert.equal(plan.placement.path.at(-1).pan, 0.9);
  assert.equal(readFileSync(path("text-only/take-1.wav")).length, 44 + 4 * 72000);
});

const format = {
  ...palette,
  cuts: [palette.cuts[0], [offset + n, n, attack, attack, attack, 0.1]],
  scene: {
    first: 1,
    boundary: offset + n,
    details: {
      "Finger slide": [1],
      "Sole brush": [1],
      "Sole load": [1],
      "Wood body": [1],
      Sleeve: [1],
    },
    surfaces: {
      Metal: [249, 637, 1485, 61],
      Wood: [161, 347, 572, 32],
      Floor: [104, 234, 450, 24],
    },
  },
  materials: [
    ...palette.materials,
    {
      name: "Packed snow",
      action: "step",
      words: "steps snow footstep boots / packed",
      pair: ["snow", "steps footstep"],
      cuts: [0],
    },
    {
      name: "Coat rustle",
      action: "friction",
      words: "coat rustle jacket clothing / sleeve",
      pair: ["coat jacket", "rustle"],
      cuts: [0],
    },
    { name: "Caster wheels", action: "roll", words: "caster chair wheel / roll", cuts: [0] },
    { name: "Wind in trees", action: "bed", words: "wind gust", cuts: [0] },
    { name: "Room tone", action: "bed", words: "room floor", cuts: [0] },
    { name: "Rain", action: "bed", words: "rain", cuts: [0] },
    { name: "Ventilation", action: "bed", words: "ventilation fan / running", cuts: [0] },
    {
      name: "Boiling water",
      action: "friction",
      words: "boil kettle steam",
      cuts: [0],
      heat: [83, 147, 2300],
    },
    { name: "Rocker switch", action: "hit", words: "rocker / toggle", cuts: [0] },
    { name: "Air pass", action: "sweep", words: "whoosh", cuts: [0] },
  ],
};
const layeredKit = { palette: format, audio, details: audio.slice(offset, offset + n) };
function arrangeScene(note, tags = {}, layers = [], picture = grain(), at) {
  const d = { note, tags };
  const e = propose(format, picture, foreground(format, d));
  const main = e.stage(e.arrange(format.materials[e.choices[0].index], 0, at), at !== undefined);
  return composeScene(format, picture, d, main, {
    layers,
    at,
    textOnly: !picture.rows.some((r) => r[1]),
  });
}

test("the first action leads, clothing follows continuously and the environment stays independent", () => {
  const text = "Footsteps in snow and a coat rustles";
  const plan = arrangeScene(text, { pan: "-.8", panEnd: ".63", distance: "2.5" });
  assert.equal(plan.name, "Packed snow");
  const cloth = plan.scene.parts.find((p) => p.role === "Clothing").plan;
  assert.equal(cloth.layers.length, 1);
  assert.equal(cloth.layers[0].follow, true);
  assert.equal(cloth.layers[0].sustain, 144000);
  assert.deepEqual(cloth.placement.path, plan.placement.path);
  const bed = plan.scene.parts.find((p) => p.role === "Environment").plan;
  assert.equal(bed.name, "Wind in trees");
  assert.equal(bed.layers[0].follow, false);
  assert.equal(bed.placement.path[0].pan, 0);
  const { scene, ...focus } = plan;
  assert.deepEqual(
    arrangeScene(text, { pan: "-.8", panEnd: ".63", distance: "2.5", scene: "solo" }),
    focus,
  );
  const dry = arrangeScene("Footsteps in snow, no coat or scuff", { bed: "none" });
  assert.equal(dry.scene, undefined);
  const change = arrangeScene("Footsteps in snow", { bed: "Rain", bedDb: "-6", detailsDb: "3" });
  assert(change.scene.parts.some((p) => p.plan.name === "Rain" && p.gainDb === -6));
  assert(change.scene.parts.some((p) => p.role === "Clothing" && p.gainDb === -8));
});

test("manual layers and later actions keep their own clocks even with no image", () => {
  const still = blank(2);
  const layers = [layerNote("0.731s Lamp"), layerNote("1.384s Lamp")];
  const plan = arrangeScene("Ball", { scene: "manual", offsetMs: "-30" }, layers, still, 19987);
  assert.equal(plan.layers[0].at, 19987);
  assert.equal(plan.offset ?? 0, 0);
  assert.deepEqual(
    plan.scene.parts.map(({ plan: p }) => [p.name, p.layers[0].at]),
    [
      ["Lamp", 35088],
      ["Lamp", 66432],
    ],
  );
  const ordered = arrangeScene("Lamp then Lamp", {}, [], still, 8000);
  const second = ordered.scene.parts.find((q) => q.plan.name === "Lamp");
  assert(second.plan.layers[0].at > ordered.layers[0].at);
  assert.equal(arrangeScene("Air pass", {}, [], still, 9600).scene, undefined);
  assert.equal(arrangeScene("Door", { scene: "manual" }, [], still, 9600).scene, undefined);
  assert.equal(arrangeScene("Door", { scene: "solo" }, layers, still, 9600).scene, undefined);
});

test("a continuous wheel sound can have a grip without inventing rhythmic impacts", () => {
  const plan = arrangeScene("A person pushes a chair on caster wheels", { bed: "none" });
  assert.equal(plan.name, "Caster wheels");
  assert.equal(plan.layers.length, 1);
  assert(plan.scene.parts.some((p) => p.role === "Grip"));
  assert(plan.scene.parts.every(({ plan: p }) => p.layers.every((l) => l.follow && l.texture)));
  const first = renderTrack(plan, layeredKit);
  assert.deepEqual(first, renderTrack(JSON.parse(JSON.stringify(plan)), layeredKit));
  assert(first.every((ch) => ch.every(Number.isFinite)));
});

test("the floor becomes audible after lowering a wheeled object, independently of arm motion", () => {
  const picture = grain();
  picture.support = picture.rows.map((_, i) => [
    i === 21 ? 0.82 : Math.min(0.82, 0.52 + 0.03 * Math.max(0, i - 18)),
    i < 6 || i >= 44 ? 0 : i < 28 ? 500 : 220,
  ]);
  assert.equal(floorContact(picture).at, 28);
  const note = "A person lowers a metal chair onto caster wheels";
  const plan = arrangeScene(note, { bed: "none" }, [], picture);
  assert.equal(plan.landing, 56000);
  assert.equal(plan.layers[0].at, plan.landing);
  assert(plan.activity.slice(0, 28).every((x) => !x));
  assert(plan.activity.slice(50).every((x) => !x));
  assert.equal(plan.scene.parts.find((p) => p.role === "Landing").plan.layers[0].at, plan.landing);
  assert.equal(plan.scene.parts.find((p) => p.role === "Frame").plan.name, "Metal resonance");
  const stems = [];
  renderTrack(plan, layeredKit, stems);
  assert(stems[0].channels[0].slice(0, 56000).every((x) => !x));
  assert(
    stems
      .find((s) => s.role === "Grip")
      .channels[0].slice(0, 48000)
      .some((x) => x),
  );
  assert.equal(arrangeScene("Rolling caster wheels", {}, [], picture).landing, undefined);
  assert.equal(
    arrangeScene("Rolling caster wheels", { landing: "auto" }, [], picture).landing,
    56000,
  );
  for (const landing of ["none", "-2", "8", "bad"])
    assert.equal(arrangeScene(note, { landing }, [], picture).landing, undefined);
  const tags = { landing: "1.235" };
  const p = arrangeScene(note, tags, [], blank(2), firstCue(48, "roll", { tags }, "Caster wheels"));
  assert.equal(p.landing, 59280);
  assert.equal(p.layers[0].at, 59280);
  const manual = arrangeScene(note, tags, [], picture, 12345);
  assert.equal(manual.landing, undefined);
  assert.equal(manual.layers[0].at, 12345);
  assert.equal(
    floorContact({ ...picture, support: picture.support.map(() => [0.82, 330]) }),
    undefined,
  );
});

test("the learned pressure estimate shapes handling without retiming a contact", () => {
  const picture = grain();
  const model = Buffer.alloc(72);
  model[30] = 100;
  const encoded = model.toString("base64");
  const pressure = pressureCurve(picture, encoded);
  assert(pressure.some((v) => v > 0.7) && pressure.every((v) => v >= 0 && v <= 1));
  for (const value of ["!", "", Buffer.alloc(72).toString("base64"), "YQ==", undefined])
    assert.equal(pressureCurve(picture, value), undefined);
  const kit = { ...format, pressure: encoded };
  const focus = arrangeScene("Door", { scene: "solo" }, [], picture, 51000);
  const learned = composeScene(kit, picture, { note: "Door" }, focus);
  const simple = composeScene(kit, picture, { note: "Door", tags: { pressure: "motion" } }, focus);
  const hand = (plan) => plan.scene.parts.find((p) => p.role === "Hand movement").plan.activity;
  assert.notDeepEqual(hand(learned), hand(simple));
  assert.deepEqual(learned.layers, simple.layers);
  assert.equal(learned.layers[0].at, 51000);
  assert.deepEqual(
    hand(composeScene({ ...format, pressure: "!" }, picture, { note: "Door" }, focus)),
    hand(simple),
  );
});

test("changing the contacted surface changes the decay without moving the dry hit", () => {
  const make = (surface) =>
    arrangeScene("Ball", { surface, bed: "none", sound: "Ball" }, [], grain(), 18213);
  const metal = make("metal"),
    wood = make("wood");
  assert.deepEqual(metal.layers, wood.layers);
  assert.equal(metal.scene.parts[0].plan.name, "Metal resonance");
  assert.equal(wood.scene.parts[0].plan.name, "Wood resonance");
  assert.equal(metal.scene.parts[0].plan.layers[0].at, 18285);
  const track = renderTrack(metal, layeredKit)[0];
  assert.notDeepEqual(track, renderTrack(wood, layeredKit)[0]);
  assert.deepEqual(track, renderTrack(JSON.parse(JSON.stringify(metal)), layeredKit)[0]);
  assert.equal(make("none").scene, undefined);
});

test("direction can omit surroundings or specify level, region and placement independently", () => {
  const layer = layerNote("1.23s [right] -9dB Lamp");
  assert.deepEqual(layer, { at: 59040, tags: { region: "right" }, gainDb: -9, note: "Lamp" });
  const plan = arrangeScene("Footsteps in snow without wind", { avoid: "coat and scuff" }, [layer]);
  assert.deepEqual(
    plan.scene.parts.map((p) => [p.plan.name, p.plan.layers[0].at, p.gainDb]),
    [["Lamp", 59040, -9]],
  );
});

test("a sustained layer can follow an adjusted action, or occupy just part of a longer shot", () => {
  const plan = arrangeScene("Lamp", { scene: "manual", offsetMs: "-18" }, [
    layerNote("+0.1s -11dB Ventilation"),
    layerNote("0.65..1.8s Rain"),
  ]);
  const [wind, rain] = plan.scene.parts;
  assert.equal(wind.plan.layers[0].at, plan.layers[0].at + plan.offset + 4800);
  assert.equal(wind.gainDb, -11);
  assert.equal(rain.plan.layers[0].at, 31200);
  assert.equal(rain.plan.layers[0].sustain, 55200);
  const ordered = arrangeScene("Lamp then the fan starts running", {}, [], blank(3), 31101);
  const fan = ordered.scene.parts.find((p) => p.plan.name === "Ventilation");
  assert(fan.plan.layers[0].at > 31101 && fan.plan.layers[0].at < 31101 + 4800);
});

test("a local indicator can hold a sustained sound between two transitions and preserve thermal decay", () => {
  const source = tracker(false, [], ["bottom", "top"]);
  for (let i = 0; i < 120; i++) {
    const image = new Uint8Array(128 * 72).fill(42);
    if (i >= 16 && i < 74)
      for (let y = 60; y < 62; y++) image.fill(138, y * 128 + 80, y * 128 + 82);
    if (i === 4) image.fill(245, 0, 128 * 12);
    source.push(image);
  }
  const picture = source.finish();
  assert.deepEqual(picture.indicators.bottom, { start: 16, end: 74, x: 81 / 128, y: 61 / 72 });
  assert.equal(picture.indicators.top, undefined);
  const note = "The kettle switch clicks on and off";
  const tags = { sound: "Boiling water", indicator: "bottom", bed: "none" };
  const hot = arrangeScene(note, tags, [], picture);
  assert.deepEqual(hot.operation, { start: 32000, end: 148000, pan: 0.191 });
  const clicks = hot.scene.parts.find((p) => p.role === "Power");
  assert.deepEqual(
    clicks.plan.layers.map((l) => l.at),
    [32000, 148000],
  );
  assert.equal(hot.scene.parts.filter((p) => p.plan.name === "Rocker switch").length, 1);
  const [body] = renderTrack({ ...hot, scene: undefined }, layeredKit);
  assert(body.slice(0, 32000).every((x) => !x));
  assert(body.slice(60000, 145000).some((x) => x));
  assert(body.slice(154000, 169000).some((x) => x));
  for (const mode of ["water", "steam", "bubbles"])
    assert(
      [hot, ...hot.scene.parts.map((p) => p.plan)].some((p) => p.layers[0].heat?.mode === mode),
    );
  const mix = renderTrack(hot, layeredKit);
  assert(mix.every((ch) => ch.every(Number.isFinite)));
  assert.deepEqual(mix, renderTrack(JSON.parse(JSON.stringify(hot)), layeredKit));
  const timed = arrangeScene(note, { ...tags, until: "1.55" }, [], picture, 24007);
  assert.equal(timed.operation, undefined);
  assert.equal(timed.layers[0].at, 24007);
  assert.equal(timed.layers[0].sustain, 74400 - 24007);
});

test("the same reference can reorder takes but cannot change the chosen action", () => {
  const tone = (hz) =>
    Float32Array.from({ length: 24000 }, (_, i) => 0.34 * Math.sin((2 * Math.PI * hz * i) / 48000));
  const index = { ...format.scene, center: [0, 0, 0, 0, 0, 0, 0, 0] };
  const local = { ...format, scene: index };
  const low = referenceTone(local, tone(120)),
    high = referenceTone(local, tone(6500));
  const packed = Buffer.alloc(6);
  for (const [i, t] of [low, high].entries())
    packed.writeUIntLE(
      t.bands.reduce((w, v, b) => w | ((v / 2 + 4) << (b * 3)), 0),
      i * 3,
      3,
    );
  index.tone = packed.toString("base64");
  local.timbres = [low.attack, high.attack];
  const cast = { name: "Ball", words: "basketball bounce", action: "bounce", cuts: [0, 1] };
  local.materials = [cast, { name: "Shoe", words: "sneaker squeak", action: "hit", cuts: [1] }];
  assert.deepEqual(cutTone(local, 1), high.bands);
  assert.equal(nearest(local, [1, 0], low)[0].cut, 0);
  assert.equal(nearest(local, [0, 1], high)[0].cut, 1);
  assert.equal(referenceTone(local, new Float32Array(4000)), undefined);
  const d = { note: "Basketball bounce, no sneaker squeak" };
  const e = propose(local, blank(2), d, 7, high);
  assert.equal(e.choices[0].name, "Ball");
  assert.equal(e.arrange(cast, 0, 16384).layers[0].cut, 1);
  assert.equal(e.arrange({ ...cast, prefer: { basketball: [0] } }, 0, 16384).layers[0].cut, 0);
  const source = { ...format, scene: { ...format.scene, tone: index.tone } };
  const focus = arrangeScene("Door", { scene: "solo" }, [], grain(), 38000);
  const handling = (tags) =>
    composeScene(source, grain(), { note: "Door", tags }, focus).scene.parts.find(
      (p) => p.role === "Hand movement",
    ).plan;
  const colored = handling({}),
    dry = handling({ handlingTone: "0" });
  assert.deepEqual(dry.layers, colored.layers);
  assert.deepEqual(colored.tone, low.bands);
  assert.equal(dry.tone, undefined);
  assert.notDeepEqual(renderTrack(colored, layeredKit)[0], renderTrack(dry, layeredKit)[0]);
});

test("stems sum to the stereo track through the common peak ceiling and separate mutes", () => {
  const plan = arrangeScene(
    "Door",
    { bed: "Rain" },
    [{ sound: "Lamp", at: 13011, gainDb: 28 }],
    grain(),
    13011,
  );
  const stems = [];
  const mix = renderTrack(plan, layeredKit, stems);
  assert.equal(stems[0].role, "Focus");
  assert.equal(stems.length, 1 + plan.scene.parts.length);
  assert.deepEqual(mix, renderTrack(plan, layeredKit));
  let delta = 0,
    peak = 0;
  for (const [c, ch] of mix.entries())
    for (let i = 0; i < ch.length; i++) {
      const sum = stems.reduce((v, s) => v + s.channels[c][i], 0);
      delta = Math.max(delta, Math.abs(ch[i] - sum));
      peak = Math.max(peak, Math.abs(ch[i]));
    }
  assert(delta < 0.000001 && Math.abs(peak - 0.94) < 0.000001);
  plan.scene.muteFocus = true;
  for (const part of plan.scene.parts) part.mute = true;
  assert(renderTrack(plan, layeredKit).every((ch) => ch.every((x) => x === 0)));
  const layer = plan.scene.parts.find((p) => p.role === "Environment");
  layer.mute = false;
  const solo = [];
  assert(renderTrack(plan, layeredKit, solo).some((ch) => ch.some((x) => x)));
  assert.equal(solo.length, 1);
  assert.equal(solo[0].name, "Rain");
});

test("an unavailable incidental sound leaves the focus and other voices renderable", async () => {
  const plan = arrangeScene("Door", { bed: "Rain" }, [], grain(), 61718);
  const missing = plan.scene.parts.find((q) => q.role === "Hand movement");
  assert(missing);
  const kit = await openPalette(file, [plan], format);
  const notes = [],
    stems = [];
  const mix = renderTrack(plan, kit, stems, notes);
  assert(notes.some((x) => x.includes("Hand movement")));
  assert(stems.some((s) => s.name === "Door") && stems.some((s) => s.name === "Rain"));
  assert(mix.every((ch) => ch.some((x) => x)));
  missing.plan.layers[0].cut = 999;
  const edited = await openPalette(file, [plan], format);
  assert.deepEqual(renderTrack(plan, edited), mix);
});

test("the CLI writes separately timed WAVs and a replayable scene from a legacy palette", async () => {
  const data = await call(
    "--palette",
    file,
    "--seconds",
    "1.2",
    "--note",
    "Ball",
    "--layer",
    "0.24s Lamp",
    "--layer",
    "0.77s Lamp",
    "--stems",
    "--out",
    "stems",
  );
  const t = data.takes[0];
  assert.deepEqual(
    t.stems.map((s) => s.name),
    ["Ball", "Lamp", "Lamp"],
  );
  assert.deepEqual(
    t.plan.scene.parts.map((s) => s.plan.layers[0].at),
    [11520, 36960],
  );
  const original = readFileSync(path("stems/" + t.src));
  const stems = t.stems.map((s) => readFileSync(path("stems/" + s.src)));
  assert(stems.every((x) => x.length === original.length));
  let delta = 0;
  for (let i = 44; i < original.length; i += 2) {
    const v = stems.reduce((a, x) => a + x.readInt16LE(i), 0);
    delta = Math.max(delta, Math.abs(v - original.readInt16LE(i)));
  }
  assert(delta <= 2);
  const out = await call("--palette", file, "--replay", "stems/foley.json", "--out", "replayed");
  assert(original.equals(readFileSync(join(out.folder, out.takes[0].src))));
});

test("the offline layer editor replays a saved solo at the same sample without the picture", {
  skip: !CHROME,
}, async () => {
  const made = await call(
    "--palette",
    file,
    "--on",
    source,
    "--note",
    "Lamp",
    "--layer",
    "0.51s Door",
    "--stems",
    "--out",
    "solo",
  );
  const tab = await chrome(pathToFileURL(join(made.folder, "listen.html")).href);
  let saved;
  try {
    await until(() => tab.run('!!document.querySelector(".layers") && video.readyState>=2'));
    await tab.run(`const details=document.querySelector(".layers");details.open=true;
     const click=text=>[...details.querySelectorAll("button")].find(b=>b.textContent===text).click();
     const files=[...details.querySelectorAll("a")];click("▶ Mix in scene")`);
    await until(() => tab.run("!!sound && synced"));
    assert.equal(await tab.run("files.length"), 2);
    saved = await tab.run(`(async()=>{
     const second=details.querySelectorAll("nav")[1];
     second.querySelectorAll("button")[1].click();
     let data;
     URL.createObjectURL=blob=>{data=blob;return "blob:test"};
     HTMLAnchorElement.prototype.click=()=>{};
     click("Save plan");stop();return await data.text();
   })()`);
    assert.deepEqual(
      tab.said.filter((s) => s.includes("Error")),
      [],
    );
  } finally {
    await tab.close();
  }
  const edit = JSON.parse(saved);
  assert.equal(edit.takes[0].plan.scene.muteFocus, true);
  assert.equal(edit.takes[0].plan.scene.parts[0].mute, false);
  assert(!saved.includes("stemPcm"));
  put("mix.json", saved);
  const replayed = await call("--palette", file, "--replay", "mix.json", "--out", "after");
  assert.equal(replayed.takes[0].src, "edited.wav");
  assert.equal(replayed.takes[0].plan.scene.parts[0].plan.layers[0].at, 24480);
  const part = readFileSync(join(made.folder, made.takes[0].stems[1].src));
  assert(part.equals(readFileSync(path("after/edited.wav"))));
});

test("simultaneous movements can be timed and panned independently from one picture decode", async () => {
  const left = 12,
    right = 34,
    input = Buffer.alloc(48 * 128 * 72, 23);
  for (let i = 0; i < 48; i++)
    for (let y = 0; y < 72; y++) {
      const start = (i * 72 + y) * 128;
      if (i >= left) input.fill(242, start, start + 64);
      if (i >= right) input.fill(242, start + 64, start + 128);
    }
  await ffmpeg(
    [
      "-f",
      "rawvideo",
      "-pixel_format",
      "gray",
      "-video_size",
      "128x72",
      "-framerate",
      "24",
      "-i",
      "-",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      path("pair.mp4"),
    ],
    input,
  );
  const data = await call(
    "--on",
    "pair.mp4",
    "--palette",
    file,
    "--note",
    "light switch",
    "--set",
    "region=left",
    "--layer",
    "[right] Lamp",
    "--out",
    "pair",
  );
  const p = data.takes[0].plan;
  const q = p.scene.parts[0].plan;
  assert.equal(p.layers[0].at, left * 2000);
  assert.equal(q.layers[0].at, right * 2000);
  assert(p.placement.path[0].pan < -0.3 && q.placement.path[0].pan > 0.3);
  const pic = await motion(path("pair.mp4"), 0, undefined, false, ["0,0,.5,1", "right", "unknown"]);
  assert.equal(pic.regions.unknown, undefined);
  assert.deepEqual(pic.rows, (await motion(path("pair.mp4"), 0, undefined, false)).rows);
  const ordered = arrangeScene(
    "light switch",
    { region: "0,0,.5,1", layer1: "[right] Lamp" },
    [],
    pic,
  );
  assert.equal(ordered.layers[0].at, left * 2000);
  assert.equal(ordered.scene.parts[0].plan.layers[0].at, right * 2000);
  const exact = arrangeScene(
    "light switch",
    { region: "0,0,.5,1", layer1: "0.928s [right] Lamp" },
    [],
    pic,
  );
  assert.equal(exact.scene.parts[0].plan.layers[0].at, 44544);
});
