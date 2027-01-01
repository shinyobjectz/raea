import assert from "node:assert/strict";
import { test } from "node:test";
import { foley } from "../../sdk/foley.ts";
import { fitTexture } from "../../sdk/texture.ts";
import { fitMaterial } from "../../sdk/edit/material.ts";
import { fitFragments } from "../../sdk/edit/fragments.ts";
import { mixer, mix, playingAfter, RATE, ready } from "../../sdk/sound.ts";
import { soundName } from "../../sdk/pieces.ts";
import { listen, world } from "../../sdk/scene.ts";

const fps = 30,
  block = RATE / fps;
const performanceOf = (src, controls, props = {}) => ({
  props: { src, ...props },
  controls,
  kind: "sound",
  from: 0,
  volume: controls.map(() => 1),
});
const track = (src, fn, n = fps, props) =>
  performanceOf(
    src,
    Array.from({ length: n }, (_, i) => fn(i)),
    props,
  );
const run = (h) => mix([h], fps, h.volume.length);
const rms = (x, a, b) => {
  let s = 0;
  for (const v of x.slice(block * a, block * b)) s += v * v;
  return Math.sqrt(s / ((b - a) * block));
};
test("a motion track is captured by value and changes the cache key", () => {
  const space = { pan: -1 },
    drive = { motion: 0.4 },
    h = performanceOf(foley("cloth"), [], { drive, space });
  world.sounds.add(h);
  try {
    listen();
    const first = soundName({ frames: 1 }, [h]);
    space.pan = 1;
    drive.motion = 0.8;
    assert.equal(soundName({ frames: 1 }, [h]), first);
    listen();
    assert.deepEqual(h.controls[0], { drive: { motion: 0.4 }, space: { pan: -1 } });
    assert.equal(h.controls[1].space.pan, 1);
    const b = structuredClone(h),
      key = soundName({ frames: 2 }, [b]);
    b.controls[0].drive.motion = 0.5;
    assert.notEqual(soundName({ frames: 2 }, [b]), key);
    b.controls = h.controls;
    b.props.src = foley("cloth", { seed: 9 });
    assert.notEqual(soundName({ frames: 2 }, [b]), key);
  } finally {
    world.sounds.delete(h);
  }
});
test("a tear halts, retains its extent during backtracking, then resumes", async () => {
  const h = track(foley("tear"), (f) => ({
    drive: { progress: f < 8 ? f / 16 : f < 19 ? 0.21 : (f - 12) / 16 },
  }));
  const [l] = await run(h);
  assert(rms(l, 1, 7) > 0.005);
  assert(rms(l, 13, 19) < 0.00001);
  assert(rms(l, 21, 28) > 0.005);
  assert.deepEqual((await run(h))[0], l);
});
test("a material is per mount and deterministic in live blocks, including silence", async () => {
  const src = foley("roll", { seed: 33 });
  const h = track(src, (i) => ({
    drive: { motion: i < 8 ? 0 : 1 },
    space: { pan: i / 15 - 1, room: 0.2 },
  }));
  const [l, r] = await run(h);
  assert(rms(l, 0, 8) === 0);
  assert(rms(r, 26, 29) > rms(l, 26, 29));
  const live = performanceOf(src, []),
    frame = mixer(fps);
  await ready(live);
  for (let i = 0; i < fps - 1; i++) {
    live.volume.push(1);
    live.controls.push(h.controls[i]);
    const [a, b] = frame(i, [live]);
    assert.deepEqual(a, l.slice(i * block, (i + 1) * block));
    assert.deepEqual(b, r.slice(i * block, (i + 1) * block));
  }
  const doubled = await mix([h, structuredClone(h)], fps, fps);
  for (let i = 0; i < l.length; i++) assert(Math.abs(doubled[0][i] - 2 * l[i]) < 1e-6);
});
test("contact events can be placed on an exact sample", async () => {
  const h = track(foley("impact"), () => ({}), 12, { align: { at: 7107 } });
  const [x] = await run(h);
  assert.equal(
    x.findIndex((v) => v !== 0),
    7107,
  );
  assert(rms(x, 5, 6) > rms(x, 10, 11) * 5);
});
test("a live source can forget its controls without restarting its sound", () => {
  const n = 672,
    fps = 59.94,
    src = foley("tear"),
    live = performanceOf(src, []),
    full = track(src, (i) => ({ drive: { progress: i / n }, space: { room: 0.4, pan: i / n } }), n),
    streamed = mixer(fps),
    rendered = mixer(fps);
  full.ended = true;
  for (let i = 0; i < n; i++) {
    live.controls.push(full.controls[i]);
    live.volume.push(1);
    live.ended = i === n - 1;
    assert.deepEqual(streamed(i, [live]), rendered(i, [full]));
    assert.equal(playingAfter([live], i).length, i === n - 1 ? 0 : 1);
    assert(live.controls.length < 256 && live.volume.length < 256);
  }
});
test("an effect under a silent dialogue track does not duck the music", () => {
  const silent = {
    ...track("voice.wav", () => ({})),
    kind: "voice",
    sound: new Float32Array(2 * RATE),
  };
  const music = {
    ...track("music.wav", () => ({})),
    kind: "music",
    sound: new Float32Array(2 * RATE).fill(0.05),
  };
  const roll = track(foley("roll"), () => ({}));
  const withVoice = mixer(fps),
    without = mixer(fps),
    solo = mixer(fps);
  for (let i = 0; i < fps; i++) {
    const a = withVoice(i, [silent, music, roll]);
    assert.deepEqual(a, without(i, [music, roll]));
    const [b] = solo(i, [roll]);
    if (i > 0) assert(Math.abs(a[0][99] - b[99] - 0.05) < 1e-6);
  }
});
test("a file can move behind a barrier and even its last sample can travel", async () => {
  const file = (fn) => ({
    ...track("dry.wav", fn, 15, { align: { at: 0 } }),
    sound: new Float32Array(2 * block * 5),
  });
  const dry = file(() => ({})),
    wet = file(() => ({ space: { occlusion: 1 } }));
  for (let i = 0; i < dry.sound.length; i++) dry.sound[i] = wet.sound[i] = i % 4 < 2 ? 0.1 : -0.1;
  const [x] = await run(dry),
    [y] = await run(wet);
  assert(rms(y, 1, 3) < rms(x, 1, 3) * 0.1);
  const delayed = file(() => ({ space: { distance: 34.3, travel: true } }));
  delayed.sound[8000] = 0.5;
  assert.equal(
    (await run(delayed))[0].findIndex((v) => v > 0.00001),
    4000 + 4800,
  );
});
test("approach raises pitch and recession lowers it without changing the source", async () => {
  const h = track(foley({ tone: 0.25, hz: 600 }), (i) => ({
    space: { distance: 2 + Math.abs(i - 15), travel: true },
  }));
  const [x] = await run(h);
  function cycles(a, b) {
    let n = 0;
    for (let i = a * block; i < b * block; i++) if (x[i] < 0 && x[i + 1] >= 0) n++;
    return n;
  }
  assert(cycles(6, 13) > cycles(18, 25) * 1.1);
});
test("texture fitting is compact, repeatable and independent of the original PCM", async () => {
  const x = Float32Array.from(
    { length: RATE * 2 },
    (_, i) => Math.sin((2 * Math.PI * (i < 48000 ? 170 : 2200) * Math.floor(i / 2)) / RATE) * 0.2,
  );
  const texture = fitTexture(x);
  assert.equal(fitTexture(new Float32Array(600)), undefined);
  assert.deepEqual(texture, fitTexture(x));
  assert(JSON.stringify(texture).length < 1400);
  assert(texture.bands.length > 1);
  const render = async (seed) => (await run(track(foley({ texture, seed }), () => ({}))))[0];
  const a = await render(1);
  x.fill(0);
  assert(rms(a, 2, 22) > 0.002);
  assert.deepEqual(a, await render(1));
  assert.notDeepEqual(a, await render(2));
});

test("brief folds can be driven independently from a continuous material", async () => {
  const pcm = new Float32Array(RATE * 2);
  for (let i = 0; i < RATE; i++) {
    const grain = i % 4800 < 240 ? 0.12 * Math.sin((2 * Math.PI * i) / 8) : 0;
    pcm[i * 2] = 0.01 * Math.sin((2 * Math.PI * i) / 96) + grain;
  }
  const material = fitMaterial(pcm);
  assert.deepEqual(material, fitMaterial(pcm));
  assert(material.grainTexture && material.density > 0 && material.decay > 0);
  assert.notDeepEqual(material.grainTexture, material.texture);
  const perform = (edits, drive) => run(track(foley(material, edits), () => ({ drive })));
  const [dry] = await perform({}, { flex: 0 }),
    [plain] = await perform({ grain: 0 }, {});
  assert.deepEqual(dry, plain);
  assert(rms(dry, 1, 27) > 0.001);
  const [folds] = await perform({ noise: 0 }, { flex: 2 });
  assert(rms(folds, 1, 27) > 0.001);
  assert((await perform({}, { motion: 0 }))[0].every((v) => v === 0));
  pcm.fill(0.01);
  assert.equal(fitMaterial(pcm).grainTexture, undefined);
  pcm.fill(0);
  assert.equal(fitMaterial(pcm), undefined);
});

test("a portable fragment performance follows motion, keeps its own history and can fade to synthesis", async () => {
  const x = new Float32Array(4 * RATE);
  for (let i = 0; i < 2 * RATE; i++) {
    const pulse = 0.3 + 0.25 * Math.cos(i / 3550);
    x[2 * i] = pulse * Math.sin(0.07 * i + 0.000003 * i * i);
    x[2 * i + 1] = -x[2 * i];
  }
  const fragments = fitFragments(x);
  assert.equal(fragments.pieces.length, 12);
  assert(fragments.next.flat().reduce((s, n) => s + n, 0) > 50);
  assert(JSON.stringify(fragments).length < 50000);
  const loaded = JSON.parse(JSON.stringify(fragments));
  assert.deepEqual(fitFragments(x), loaded);
  const render = (edits = {}, detail = 1) =>
    run(
      track(foley({ fragments: loaded, noise: 0.02, seed: 12, ...edits }), (i) => ({
        drive: { motion: i >= 8 && i < 17 ? 0 : 0.7, detail },
      })),
    );
  const [a] = await render();
  assert(a.every(Number.isFinite));
  assert(rms(a, 2, 8) > 0.001 && rms(a, 12, 17) < 1e-8 && rms(a, 18, 25) > 0.001);
  assert.deepEqual(a, (await render())[0]);
  assert.notDeepEqual(a, (await render({ seed: 5 }))[0]);
  const fallback = await render({ fragments: undefined });
  assert.deepEqual(await render({}, 0), fallback);
  assert.deepEqual(await render({ fragments: { pieces: [] } }), fallback);
  assert.deepEqual(await render({ fragments: { pieces: [{ pcm: "!" }] } }), fallback);
  assert.deepEqual(loaded, fragments);
  assert.equal(fitFragments(x.subarray(0, 1000)), undefined);
  assert.equal(fitFragments(x.fill(0)), undefined);
});

test("contact variations start at the requested sample and never retrigger during movement", async () => {
  const x = new Float32Array(2 * RATE);
  for (const [k, start] of [3000, 24000].entries())
    for (let i = 0; i < 8000; i++)
      x[2 * (start + i) + 1] = Math.cos((0.1 + 0.35 * k) * i) * Math.exp(-i / 1200);
  const fragments = fitFragments(x, true);
  assert.equal(fragments.pieces.length, 2);
  const at = 7291;
  const render = async (seed) =>
    (
      await run(
        track(
          foley({ seed, fragments, detail: 1 }),
          (i) => ({ drive: { motion: i > 12 ? 2 : 1 } }),
          fps,
          { align: { at } },
        ),
      )
    )[0];
  const a = await render(1);
  assert.equal(
    a.findIndex((v) => Math.abs(v) > 1e-6),
    at,
  );
  assert(a.slice(at + 14000).every((v) => v === 0));
  assert.deepEqual(a, await render(1));
  assert.notDeepEqual(a, await render(2));
  assert.equal(fitFragments(x.fill(0), true), undefined);
});

test("a measured response interpolates gain in dB and clamps only the correction", async () => {
  const response = {
    motion: [0.2, 0.8],
    pressure: [0.5, 1],
    db: [
      [0, 2],
      [4, 6],
    ],
  };
  for (const [motion, pressure, db] of [
    [0.2, 0.5, 0],
    [0.8, 1, 6],
    [0.5, 0.75, 3],
    [1, 0.75, 4],
    [0.2, 0.25, 0],
  ]) {
    const bake = async (changes) =>
      (
        await run(
          track(foley({ noise: 0.01, ...changes }), () => ({ drive: { motion, pressure } })),
        )
      )[0];
    const ratio = rms(await bake({ response }), 1, 28) / rms(await bake({}), 1, 28);
    assert(Math.abs(20 * Math.log10(ratio) - db) < 1e-5);
  }
});
