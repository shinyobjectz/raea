// What must stay true: sound lands on its sample and its picture, music dips under a voice, no dead air between lines, and a
// game played live is the video it exports.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { clear } from "./clear.mjs";

const run = promisify(execFile),
  dir = mkdtempSync(join(tmpdir(), "raea-test-")),
  at = (n) => join(dir, n),
  here = (n) => fileURLToPath(new URL(n, import.meta.url)),
  big = { maxBuffer: 1 << 29, encoding: "buffer", timeout: 100e3 };
const ffmpeg = async (...a) =>
  (await run("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a], big)).stdout;
const raea = (args, env) =>
  run(process.execPath, [here("../../sdk/cli.mjs"), ...args], {
    env: { ...process.env, SDL_AUDIODRIVER: "dummy", MEDIA: dir, ...env },
    timeout: 110e3,
  });
const heard = async (f) => {
  const b = await ffmpeg("-i", f, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-");
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const film = async (name) => {
  await raea(["render", here("films/sounds.tsx"), at(`${name}.mp4`)], { CASE: name });
  return at(`${name}.mp4`);
};
/** How loud part of a sound is, or one pitch in it, in dB. */
const level = (s, from, to, hz) => {
  let a = 0,
    b = 0,
    n = 0;
  for (let i = Math.round(from * 48000); i < to * 48000; i++, n++) {
    if (hz) {
      a += s[i] * Math.cos((i * hz * Math.PI) / 24000);
      b += s[i] * Math.sin((i * hz * Math.PI) / 24000);
    } else a += s[i] ** 2;
  }
  return 10 * Math.log10((hz ? (2 * (a * a + b * b)) / n / n : a / n) + 1e-12);
};

before(async () => {
  const tick =
    "aevalsrc='0.7*cos(PI*8000*mod(t\\,0.5))*exp(-mod(t\\,0.5)*8000)*gte(t\\,0.4)':s=48000:d=6";
  await Promise.all([
    ffmpeg("-f", "lavfi", "-i", tick, "-ac", "2", at("tick.wav")),
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "color=black:s=320x320:r=30:d=6,format=yuv420p,geq=lum='if(eq(mod(N,15),0),235,16)':cb=128:cr=128",
      "-f",
      "lavfi",
      "-i",
      tick,
      "-ac",
      "2",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      "-b:a",
      "256k",
      at("tick.mp4"),
    ),
    ffmpeg("-f", "lavfi", "-i", "sine=200:r=48000:d=2", "-ac", "2", at("voice.wav")),
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "sine=200:r=48000:d=1.5",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=r=48000:a=0.002:d=1.5:seed=1",
      "-filter_complex",
      "[0]volume='between(t,0,0.5)+between(t,1,1.5)':eval=frame[a];[a][1]amix=normalize=0",
      "-ac",
      "2",
      at("line.wav"),
    ),
  ]);
});
/** A flat square model wearing a picture. */
function card(png) {
  const shape = Buffer.from(
      new Float32Array([-1, 1, 0, 1, 1, 0, -1, -1, 0, 1, -1, 0, 0, 0, 1, 0, 0, 1, 1, 1]).buffer,
    ),
    order = Buffer.from(new Uint16Array([0, 2, 1, 1, 2, 3]).buffer),
    pad = (b, c = 0) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)]),
    bin = pad(Buffer.concat([shape, order, png]));
  const json = pad(
    Buffer.from(
      JSON.stringify({
        asset: { version: "2.0" },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [
          { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] },
        ],
        materials: [
          {
            extensions: { KHR_materials_unlit: {} },
            pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
          },
        ],
        extensionsUsed: ["KHR_materials_unlit"],
        textures: [{ source: 0, sampler: 0 }],
        samplers: [{ magFilter: 9728, minFilter: 9728 }],
        images: [{ bufferView: 3, mimeType: "image/png" }],
        buffers: [{ byteLength: bin.length }],
        bufferViews: [
          [0, 48],
          [48, 32],
          [80, 12],
          [92, png.length],
        ].map(([byteOffset, byteLength]) => ({ buffer: 0, byteOffset, byteLength })),
        accessors: [
          {
            bufferView: 0,
            componentType: 5126,
            count: 4,
            type: "VEC3",
            min: [-1, -1, 0],
            max: [1, 1, 0],
          },
          { bufferView: 1, componentType: 5126, count: 4, type: "VEC2" },
          { bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" },
        ],
      }),
    ),
    32,
  );
  const u = (...n) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([
    u(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a),
    json,
    u(bin.length, 0x004e4942),
    bin,
  ]);
}
process.env.RAEA_HOME = dir; // its own turns, whatever else this computer is doing
after(() => clear(dir));

test("sound lands on its sample and its picture", async () => {
  const f = await film("timing"),
    s = await heard(f),
    light = await ffmpeg("-i", f, "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"),
    ticks = [];
  for (let i = 0; i < s.length; i++)
    if (Math.abs(s[i]) > 0.3) {
      ticks.push(i);
      i += 2000;
    }
  const want = [10 / 30 + 0.1, 40 / 30 + 1.5 - 43 / 30, 77 / 30 + 0.1].map((t) =>
    Math.round(t * 48000),
  );
  assert.equal(ticks.length, 3, `heard ticks at ${ticks}`);
  ticks.forEach((t, i) =>
    assert.ok(Math.abs(t - want[i]) <= 1, `tick ${i} is ${t - want[i]} samples off`),
  );
  assert.deepEqual(
    [...light].flatMap((l, i) => (l > 128 ? [i] : [])),
    [42, 80],
  );
  // some FFmpegs read the codec's last, silent block too
  assert.ok(s.length >= 192000 && s.length < 193024, `${s.length} samples`);
});
test("place an accent across a trim, after a delay or on the very first sample", async () => {
  const s = await heard(await film("aligned")),
    ticks = [];
  for (let i = 0; i < s.length; i++)
    if (Math.abs(s[i]) > 0.3) {
      ticks.push(i);
      i += 2000;
    }
  const want = [17321, 20 * 1600 + 20391, 45 * 1600 + 2501];
  assert.equal(ticks.length, want.length, `heard ticks at ${ticks}`);
  ticks.forEach((t, i) => assert.ok(Math.abs(t - want[i]) <= 1, `off by ${t - want[i]} samples`));
});
test("music goes 6 dB under a voice and comes back", async () => {
  const s = await heard(await film("dips")),
    [alone, under, back] = [
      [1, 1.9],
      [3, 3.9],
      [5.7, 5.95],
    ].map(([a, b]) => level(s, a, b, 1000));
  assert.ok(Math.abs(under - alone + 6) < 0.3, `${(under - alone).toFixed(2)} dB under the voice`);
  assert.ok(Math.abs(back - alone) < 0.3, `${(back - alone).toFixed(2)} dB after it`);
});
test("a gap between lines keeps the room's sound", async () => {
  const s = await heard(await film("room")),
    room = level(s, 0.6, 0.9),
    gap = level(s, 1.55, 1.95);
  assert.ok(
    Math.abs(gap - room) < 2,
    `the room is at ${room.toFixed(1)} dB, the gap at ${gap.toFixed(1)}`,
  );
});
test("the gap between effects stays silent even with dialogue later", async () => {
  const s = await heard(await film("effects"));
  assert.ok(level(s, 0.6, 0.9) > -80, "the effect has a quiet tail");
  assert.ok(level(s, 1.55, 1.95) < -90, "the tail must not repeat as room tone");
  assert.ok(level(s, 3.65, 3.9) > -45, "the voice is audible");
});
test("a model wears its picture, the right way up and in its own colours", async () => {
  const colours = [
      [200, 40, 40],
      [40, 160, 60],
      [40, 80, 200],
      [230, 200, 60],
    ],
    png = spawnSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        "2x2",
        "-i",
        "-",
        "-c:v",
        "png",
        "-f",
        "image2pipe",
        "-",
      ],
      { input: Buffer.from(colours.flat()) },
    ).stdout;
  writeFileSync(at("card.glb"), card(png));
  writeFileSync(
    at("model.tsx"),
    `import { film } from "raea"; import card from "./card.glb";
export default film({ width: 320, height: 320, frames: 1, view: () => (<><perspectiveCamera position={[0, 0, 2]} args={[45]} /><model src={card} /></>) });`,
  );
  await raea(["render", at("model.tsx"), at("model.png")]);
  const seen = await ffmpeg("-i", at("model.png"), "-f", "rawvideo", "-pix_fmt", "rgb24", "-");
  [
    [80, 80],
    [240, 80],
    [80, 240],
    [240, 240],
  ].forEach(([x, y], i) => {
    const o = (y * 320 + x) * 3,
      got = [...seen.subarray(o, o + 3)];
    assert.ok(
      got.every((v, k) => Math.abs(v - colours[i][k]) <= 2),
      `corner ${i} is ${got}, not ${colours[i]}`,
    );
  });
});
let made;
/** Two seconds of moving colours, bars.mp4. */
const bars = () =>
  (made ??= ffmpeg(
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=320x320:r=30:d=2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-colorspace",
    "bt709",
    "-color_range",
    "tv",
    at("bars.mp4"),
  ));
test("a shader works on the footage alone, on a model's skin or on everything, and grading by nothing changes nothing", async () => {
  await bars();
  writeFileSync(
    at("not.cube"),
    `LUT_3D_SIZE 2\n${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `${1 - (i & 1)} ${1 - ((i >> 1) & 1)} ${1 - (i >> 2)}`).join("\n")}\n`,
  );
  const video = (more = "") =>
      `<video src={bars} style={{ position: "absolute", width: 320, height: 320 }} ${more} />`,
    scenes = {
      plain: video(),
      same: video(
        "shader={(f, v) => grade(f.rgb, v)} values={{ exposure: 0, temperature: 0, contrast: 0, saturation: 0, lift: 0, gamma: [1, 1, 1], gain: 1 }}",
      ),
      not: video("shader={(f) => not(f.rgb)}"),
      half: video("shader={(f, { k }) => f.rgb.mul(k)} values={{ k: useFrame()() / 20 }}"),
      turned: video("shader={(f) => f.sample(f.uv.oneMinus())}"),
      all: `${video()}<effect shader={(p) => not(p.rgb)} />`,
      twice: `${video()}<effect shader={(p) => not(p.rgb)} /><effect shader={(p) => p.sample(p.uv.oneMinus())} />`,
      skin: `<perspectiveCamera position={[0, 0, 1]} fov={(2 * Math.atan(0.5) * 180) / Math.PI} /><mesh><planeGeometry /><meshBasicMaterial><video src={bars} size={[320, 320]} shader={(f) => not(f.rgb)} /></meshBasicMaterial></mesh>`,
    };
  const seen = Object.fromEntries(
    await Promise.all(
      Object.entries(scenes).map(async ([name, view]) => {
        writeFileSync(
          at(`${name}.tsx`),
          `import { film, grade, lut, useFrame } from "raea"; import bars from "./bars.mp4"; import cube from "./not.cube"; const not = lut(cube);
export default film({ width: 320, height: 320, frames: 20, view: () => (<>${view}<div style={{ position: "absolute", left: 100, top: 100, width: 40, height: 40, background: "#c83264" }} /></>) });`,
        );
        await raea(["render", at(`${name}.tsx`), at(`${name}.png`), "--at", "f10"]);
        return [
          name,
          await ffmpeg("-i", at(`${name}.png`), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"),
        ];
      }),
    ),
  );
  const card = (x, y) => x > 98 && x < 142 && y > 98 && y < 142,
    is = (name, want, skip = card, near = 2) => {
      let worst = 0,
        where;
      for (let y = 0; y < 320; y++)
        for (let x = 0; x < 320; x++)
          if (!skip(x, y))
            for (let c = 0; c < 3; c++) {
              const d = Math.abs(seen[name][(y * 320 + x) * 3 + c] - want(x, y, c));
              if (d > worst) {
                worst = d;
                where = [x, y];
              }
            }
      assert.ok(worst <= near, `${name} is ${worst} out at ${where}`);
    };
  const plain = (x, y, c) => seen.plain[(y * 320 + x) * 3 + c],
    turn = (x, y, c) => plain(319 - x, 319 - y, c),
    square = (x, y) => !(x > 101 && x < 138 && y > 101 && y < 138),
    none = () => false;
  is("same", plain);
  is("not", (x, y, c) => 255 - plain(x, y, c));
  is("half", (x, y, c) => plain(x, y, c) / 2);
  is("turned", turn, (x, y) => card(x, y) || card(319 - x, 319 - y));
  is("all", (x, y, c) => 255 - plain(x, y, c), none);
  is("twice", (x, y, c) => 255 - turn(x, y, c), none);
  is(
    "skin",
    (x, y, c) => 255 - plain(x, y, c),
    (x, y) => card(x, y) || x < 2 || y < 2 || x > 317 || y > 317,
    6,
  );
  for (const name of ["same", "not", "half", "turned"])
    is(name, (x, y, c) => [0xc8, 0x32, 0x64][c], square, 1);
});
test("a film can be drawn from any frame of it, the ones before only run", async () => {
  await bars();
  const { stdout } = await raea(["render", here("films/parts.tsx"), at("parts.mp4")]),
    { whole, parts } = JSON.parse(stdout);
  assert.ok(new Set(whole).size > 95, `only ${new Set(whole).size} frames differ`);
  assert.equal(parts.length, 4);
  for (const { from, seen } of parts)
    assert.deepEqual(seen, whole.slice(from, from + 9), `from frame ${from}`);
});
test("water comes out the same from any frame, and things float in it as deep as they weigh", async () => {
  const { stdout } = await raea(["render", here("films/water.tsx"), at("water.mp4")]),
    { whole, part, loose, sea } = JSON.parse(stdout);
  assert.equal(new Set(Object.values(whole)).size, 6);
  for (const [f, seen] of Object.entries(part)) assert.equal(seen, whole[f], `frame ${f}`);
  for (const [by, off] of [
    [loose, 0.12],
    [sea, 0.05],
  ]) {
    [0.2, 0.5, 0.8].forEach((want, i) =>
      assert.ok(Math.abs(by[i] - want) < off, `${want} of it is under, not ${by[i]}`),
    );
    assert.ok(by[3] > 1, "what's heavier sinks");
  }
});
test("the sound example tears paper live and replays the same sound after releasing and resetting", async () => {
  const game = at("paper.tsx"),
    movie = at("paper.mp4"),
    input = ["--in", "play=paper", "--input", at("paper.json")];
  writeFileSync(game, (await raea(["help", "sound"])).stdout);
  writeFileSync(
    at("paper.json"),
    JSON.stringify({
      frames: 315,
      events: [
        [12, "down", "space"],
        [52, "up", "space"],
        [97, "press", 300, 22],
        [135, "move", 1190, 21],
        [180, "release", 1190, 22],
        [205, "down", "r"],
        [210, "up", "r"],
        [237, "down", "space"],
        [291, "up", "space"],
      ],
    }),
  );
  await Promise.all([
    raea(["render", game, movie, ...input, "--prints", at("paper-film.json")]),
    raea(["play", game, ...input, "--prints", at("paper-live.json")]),
  ]);
  const print = (name) => JSON.parse(readFileSync(at(name), "utf8"));
  assert.deepEqual(print("paper-live.json"), print("paper-film.json"));
  const samples = await heard(movie);
  for (const t of [0.38, 1.93, 2.5, 4.2]) assert(level(samples, t, t + 0.2) > -50);
  for (const t of [1.12, 3.4]) assert(level(samples, t, t + 0.2) < -70);
});
test("a game played live is the video it exports", async () => {
  const game = here("films/crates.tsx"),
    input = ["--input", here("films/crates.played.json")];
  await Promise.all([
    raea(["render", game, at("game.mp4"), ...input, "--prints", at("a.json")]),
    raea(["play", game, ...input, "--prints", at("b.json")]),
  ]);
  const [a, b] = ["a.json", "b.json"].map((n) => JSON.parse(readFileSync(at(n), "utf8")));
  assert.equal(new Set(a.frames).size, 420);
  assert.deepEqual(b.sound, a.sound);
  assert.deepEqual(
    a.frames.flatMap((h, f) =>
      h === b.frames[f] ? [] : [`frame ${f}: ${h} exported, ${b.frames[f]} played`],
    ),
    [],
  );
});
