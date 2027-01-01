// The pictures know where the floor is. Sound identity is up to the author.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { cuesOf } from "../../sdk/edit/cues.ts";
import { RATE } from "../../sdk/edit/cut.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";
import { clear, folder } from "./clear.mjs";

const { root } = folder("cues"),
  cli = fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url)),
  run = (...args) => promisify(execFile)(process.execPath, [cli, "cues", ...args], { cwd: root }),
  W = 384,
  H = 216;
after(() => clear(root));

async function movie(name, fps, paint, extra = []) {
  const file = join(root, name + ".mp4"),
    pixels = Buffer.alloc(W * H * fps);
  for (let n = 0; n < fps; n++) paint(pixels.subarray(n * W * H, (n + 1) * W * H), n);
  await ffmpeg(
    [
      "-f",
      "rawvideo",
      "-s",
      W + "x" + H,
      "-pix_fmt",
      "gray",
      "-framerate",
      String(fps),
      "-i",
      "-",
      ...extra,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      file,
    ],
    pixels,
  );
  return file;
}
function ball(p, x, y) {
  for (let j = Math.ceil(y - 16); j < y + 16; j++)
    for (let i = Math.ceil(x - 16); i < x + 16; i++)
      if ((x - i) ** 2 + (y - j) ** 2 < 256) p[j * W + i] = 205;
}
const bounce =
  (fps, shift = 0) =>
  (p, n) => {
    const t = (n - shift) / fps,
      u = Math.abs(t - 0.5);
    p.fill(33);
    p.fill(87, 189 * W);
    ball(p, 95 + 50 * t, 172 - 504 * u * (1 - u));
  };

for (const fps of [24, 30, 60])
  test(`a silent bounce at ${fps} fps lands once, at the floor`, async () => {
    const cues = await cuesOf(await movie("bounce" + fps, fps, bounce(fps)));
    assert.equal(cues.length, 1);
    const [hit] = cues;
    assert.equal(hit.frame, fps / 2);
    assert.equal(hit.at, RATE / 2);
    assert.equal(hit.kind, "turn");
    assert.ok(Math.abs(hit.x - 120 / W) < 0.06 && Math.abs(hit.y - 172 / H) < 0.06);
    assert.ok(hit.before[1] > 1 && hit.after[1] < -1);
  });

test("a contact between exposures counts once", async () => {
  const cues = await cuesOf(await movie("between", 30, bounce(30, 0.5)));
  assert.equal(cues.length, 1);
  assert.equal(cues[0].kind, "turn");
  assert.ok(Math.abs(cues[0].frame - 15.5) <= 0.5);
});

test("two objects can turn at the same time", async () => {
  const cues = await cuesOf(
    await movie("two", 30, (p, n) => {
      const t = Math.abs(n / 30 - 0.5),
        y = 172 - 504 * t * (1 - t);
      p.fill(32);
      ball(p, 100, y);
      ball(p, 294, y);
    }),
  );
  assert.deepEqual(
    cues.map((c) => c.at),
    [RATE / 2, RATE / 2],
  );
  assert.ok(Math.abs(cues[0].x - cues[1].x) > 0.4);
});

test("CLI follows presentation times across a gap and leaves the folder alone", async () => {
  const file = await movie("skips", 30, bounce(30), [
    "-vf",
    "setpts='if(lt(N,6),N,N+6)'",
    "-fps_mode",
    "vfr",
  ]);
  const { stdout } = await run(file, "--json");
  assert.deepEqual(
    JSON.parse(stdout).map((c) => [c.frame, c.at]),
    [[15, 33600]],
  );
  assert.ok(!readdirSync(root).includes("raea.db"));
});

test("a clear start and stop, with nothing during steady travel", async () => {
  const file = await movie("stop", 30, (p, n) => {
    p.fill(32);
    ball(p, 60 + 8 * Math.min(18, Math.max(0, n - 6)), 100);
  });
  assert.deepEqual(
    (await cuesOf(file)).map((c) => [c.kind, c.frame]),
    [
      ["start", 6],
      ["stop", 24],
    ],
  );
});

test("a cut stays separate from local motion, regardless of the soundtrack", async () => {
  const file = await movie("cut", 30, (p, n) => p.fill(n < 15 ? 30 : 215), [
    "-f",
    "lavfi",
    "-i",
    "sine=440:r=48000:d=1",
  ]);
  assert.deepEqual(await cuesOf(file), [{ kind: "cut", frame: 15, at: RATE / 2 }]);
});

test("a pan coming to rest and a smooth change of direction make no hits", async () => {
  const pan = await movie("pan", 30, (p, n) => {
    for (let i = 0; i < p.length; i++) {
      const x = (i % W) + 4 * Math.min(n, 16),
        y = Math.floor(i / W);
      p[i] = Math.imul(x * 1031 + y, 0x751e365d) >>> 24;
    }
  });
  const smooth = await movie("smooth", 30, (p, n) => {
    p.fill(32);
    ball(p, 180, 110 - 70 * Math.cos((n * Math.PI) / 15));
  });
  assert.deepEqual(await cuesOf(pan), []);
  assert.deepEqual(await cuesOf(smooth), []);
});

test("mark the attacks inside an effect, including silence before them", async () => {
  const file = join(root, "two.wav"),
    x = new Float32Array(RATE);
  const save = () =>
    ffmpeg(
      ["-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "-", file],
      new Uint8Array(x.buffer),
    );
  await save();
  assert.deepEqual(await cuesOf(file), []);
  const hits = [27518, 39013];
  for (const at of hits)
    for (let i = 0; i < 4800; i++) x[at + i] = Math.cos(i * 0.15) * Math.exp(-i / 1200);
  await save();
  assert.deepEqual(
    await cuesOf(file),
    hits.map((at) => ({ kind: "attack", at })),
  );
});

test("a stop partway through a frame lands on the first stationary picture", async () => {
  const file = await movie("partial", 30, (p, n) => {
    p.fill(32);
    ball(p, 60 + 220 * Math.min(0.55, n / 30), 100);
  });
  assert.deepEqual(
    (await cuesOf(file)).map((c) => [c.kind, c.frame]),
    [["stop", 17]],
  );
});

test("an attack survives stereo channels with opposite polarity", async () => {
  const file = join(root, "stereo.wav"),
    x = new Float32Array(RATE);
  for (let i = 4800; i < 5300; i++) {
    x[2 * i] = Math.cos(i * 0.15);
    x[2 * i + 1] = -x[2 * i];
  }
  await ffmpeg(
    ["-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", "-", file],
    new Uint8Array(x.buffer),
  );
  assert.deepEqual(await cuesOf(file), [{ kind: "attack", at: 4800 }]);
});
