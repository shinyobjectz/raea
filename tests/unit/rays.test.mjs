// What must stay true: light goes where it would, a chip's own ray tracing and WebGPU's give the same picture, and what can't
// be followed is said.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { suffix } from "bun:ffi";
import { fileURLToPath } from "node:url";
import { ffmpegNow } from "../../sdk/ffmpeg.ts";
import { tree } from "../../sdk/rays/pack.ts";
import { clear } from "./clear.mjs";

const dir = mkdtempSync(join(tmpdir(), "raea-test-")),
  here = (n) => fileURLToPath(new URL(n, import.meta.url)),
  W = 320;
copyFileSync(here("films/light.tsx"), join(dir, "light.tsx"));
after(() => clear(dir));
copyFileSync(here("films/blur.tsx"), join(dir, "blur.tsx"));
const draw = (name, env, film = "light", at = "0:00", across = W) => {
  const out = join(dir, `${name}.png`),
    r = spawnSync(
      process.execPath,
      [here("../../sdk/cli.mjs"), "render", `${film}.tsx`, `${name}.png`, "--at", at],
      { cwd: dir, env: { ...process.env, ...env }, encoding: "utf8" },
    );
  if (r.status) return { said: r.stderr };
  const dots = ffmpegNow(["-i", out, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], undefined, {
    maxBuffer: 1 << 28,
  });
  return {
    said: r.stdout + r.stderr,
    dots,
    at: (x, y) => [...dots.subarray((y * across + x) * 3, (y * across + x) * 3 + 3)],
  };
};
const apart = (a, b) =>
  Math.sqrt(a.dots.reduce((t, x, i) => t + (x - b.dots[i]) ** 2, 0) / a.dots.length);

test("light goes where it would, among the film's own pages", () => {
  const plain = draw("plain"),
    any = draw("any", { RAYS: "24", RAEA_RAYS: "any" });
  assert.match(any.said, /followed by WebGPU/);
  assert.doesNotMatch(any.said, /rror/);
  const again = draw("again", { RAYS: "24", RAEA_RAYS: "any" });
  assert.equal(apart(any, again), 0, "and the same each time it's made");
  assert.deepEqual(any.at(20, 10), [0, 255, 0], "a page over it");
  assert.deepEqual(any.at(160, 20), [0, 0, 255], "and one behind it");
  const [open, was] = [any.at(200, 165), plain.at(200, 165)];
  for (const i of [0, 1, 2])
    assert.ok(
      Math.abs(open[i] - was[i]) < 14,
      `a floor in the open is as bright as ever: ${open}, ${was}`,
    );
  const by = any.at(75, 130);
  assert.ok(by[0] > by[1] + 12, `the wall's red is on the floor beside it: ${by}`);
  const ball = any.at(160, 105);
  assert.ok(Math.min(...ball) > 60, `the mirror has the floor in it: ${ball}`);
  const sky = plain.at(160, 105);
  assert.ok(Math.min(...sky) > 60, `otherwise it has the sky, and isn't black: ${sky}`);
  // a picture's corners, the right way up
  assert.deepEqual(
    [any.at(250, 74), any.at(268, 74), any.at(250, 56), any.at(268, 56)].map((c) =>
      c.map((x) => (x > 128 ? 1 : 0)).join(""),
    ),
    [plain.at(250, 74), plain.at(268, 74), plain.at(250, 56), plain.at(268, 56)].map((c) =>
      c.map((x) => (x > 128 ? 1 : 0)).join(""),
    ),
  );
  const chip = process.env.PATH.split(delimiter).some((d) => existsSync(join(d, `rays.${suffix}`)));
  if (!chip) return;
  const own = draw("own", { RAYS: "24" });
  // plenty of chips have none to ask, and then that's what's said
  if (/no ray tracing of its own|no graphics chip answers/.test(own.said)) return;
  assert.match(own.said, /'s own ray tracing/);
  assert.ok(apart(own, any) < 2, `the same picture both ways: ${apart(own, any)}`);
});
test("a film's light is clean, though few ways are tried", () => {
  const few = draw("few", { RAYS: "4", RAEA_RAYS: "any" }),
    lamp = [163, 164, 165, 166, 167].flatMap((x) => [77, 78, 79, 80].map((y) => few.at(x, y)));
  assert.ok(
    lamp.some((c) => Math.min(...c) > 200),
    `the lamp in the mirror is still there: ${lamp.join(" ")}`,
  );
  const floor = [];
  for (let x = 190; x < 290; x++) for (let y = 125; y < 145; y++) floor.push(few.at(x, y)[1]);
  const middle = floor.reduce((a, b) => a + b) / floor.length,
    uneven = Math.sqrt(floor.reduce((t, v) => t + (v - middle) ** 2, 0) / floor.length);
  assert.ok(uneven < 3, `an even floor is even: ${uneven}`);
});
test("what light can't be followed in is said", () => {
  assert.match(draw("odd", { RAYS: "4", ODD: "1" }).said, /rays can't draw/);
});
test("boxes in boxes have everything once, and are no deeper than a ray can remember", () => {
  const many = 5000,
    // each twice as far off as the last, then all in one place: what's hardest to cut
    of = Float32Array.from(
      { length: many * 6 },
      (_, i) => 2 ** (Math.floor(i / 6) % 60) + (i % 6 > 2),
    ),
    { boxes, order } = tree(of, 3),
    whole = new Uint32Array(boxes.buffer),
    deep = (k) =>
      whole[k * 8 + 7] ? 1 : 1 + Math.max(deep(whole[k * 8 + 3]), deep(whole[k * 8 + 3] + 1));
  assert.equal(new Set(order).size, many);
  assert.ok(deep(0) < 24, `${deep(0)} deep`);
});
test("what moves is blurred the same wherever a film's begun, and a line is a hair", () => {
  const still = draw("still", { RAEA_RAYS: "any" }, "blur", "0:00.1667"),
    any = draw("blurred", { BLUR: "1", RAEA_RAYS: "any" }, "blur", "0:00.1667"),
    // where it was, where it is, and between: it goes 0.4 in a frame, which is 20 dots
    row = (p, from = 0) => [130, 140, 150, 160, 170].map((x) => p.at(from + x, 50)[0]);
  assert.doesNotMatch(any.said, /rror/);
  const [sharp, soft] = [row(still), row(any)];
  assert.ok(sharp[0] < 9 && sharp[2] > 200 && sharp[4] > 200, `${sharp}`);
  assert.ok(soft[0] > 20 && soft[0] < 200, `it's still a little where it was: ${soft}`);
  assert.ok(soft[2] > 250 && soft[4] < 200, `and not yet all where it is: ${soft}`);
  const two = draw(
    "two",
    { BLUR: "1", RAEA_RAYS: "any" },
    "blur",
    "0:00.1333,0:00.1667",
    2 * W + 8,
  );
  row(two, W + 8).forEach((x, i) =>
    assert.ok(Math.abs(x - soft[i]) < 3, `${row(two, W + 8)}, ${soft}`),
  );
  const hair = any.at(160, 134);
  assert.ok(hair[1] > 120 && hair[0] < 60, `a hair: ${hair}`);
  assert.ok(any.at(180, 134)[1] < 9, "and nothing beside it");
  const own = draw("own-blur", { BLUR: "1" }, "blur", "0:00.1667");
  if (/own ray tracing/.test(own.said) && !/no ray tracing of its own/.test(own.said))
    assert.ok(apart(own, any) < 2, `the same picture both ways: ${apart(own, any)}`);
});
