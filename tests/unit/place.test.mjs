// What must stay true: a video whose frames never leave the chip looks as it does the other way, and what several videos show
// is made once.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { open, start } from "../../sdk/edit/project.ts";
import { ffmpegNow } from "../../sdk/ffmpeg.ts";
import { shelf } from "../../sdk/pieces.ts";
import { clear } from "./clear.mjs";

const dir = mkdtempSync(join(tmpdir(), "raea-test-")),
  here = (n) => fileURLToPath(new URL(n, import.meta.url)),
  render = (cwd, args, env) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [here("../../sdk/cli.mjs"), "render", ...args],
      { cwd, env: { ...process.env, ...env }, encoding: "utf8" },
    );
    assert.equal(status, 0, stderr);
    return stdout;
  },
  drawn = (said) => [...said.matchAll(/\((\d+) drawn/g)].map((m) => +m[1]);
after(() => clear(dir));

test("one of several renders makes a piece, unless it has stopped", () => {
  const was = process.env.RAEA_TOGETHER;
  try {
    process.env.RAEA_TOGETHER = "these";
    const [a, b] = [shelf(join(dir, "shelf")), shelf(join(dir, "shelf"))];
    assert.ok(a.mine("x.mp4"));
    assert.ok(!b.mine("x.mp4"), "the other is at it");
    assert.ok(b.mine("y.mp4"));
    a.tidy();
    b.tidy();
    assert.ok(!existsSync(a.at("x.mp4.these")), "nothing is left lying there");
    writeFileSync(a.at("z.mp4.these"), "");
    assert.ok(!a.mine("z.mp4"));
    utimesSync(a.at("z.mp4.these"), new Date(0), new Date(0));
    assert.ok(a.mine("z.mp4"), "it hasn't been heard of for a while");
    // what goes while it's being looked at
    symlinkSync(a.at("gone"), a.at("w.mp4.these"));
    a.tidy();
  } finally {
    if (was === undefined) delete process.env.RAEA_TOGETHER;
    else process.env.RAEA_TOGETHER = was;
  }
});

test("what several videos show is drawn once, though they're made side by side", () => {
  const space = join(dir, "space");
  mkdirSync(join(space, "factors"), { recursive: true });
  writeFileSync(join(space, "factors/offer.csv"), "offer,color\na,#ff0000\nb,#00ff00\nc,#0000ff\n");
  writeFileSync(
    join(space, "s.tsx"),
    `import { film, Part, useFactor } from "raea"; export default film({ width: 64, height: 64, fps: 30, frames: 180, view: () => { const o = useFactor("offer"); return <><Part from={0} frames={120}><div style={{ width: 64, height: 64, background: "#fff" }} /></Part><Part from={120} frames={60}><div style={{ width: 64, height: 64, background: o.color }} /></Part></>; } });`,
  );
  open(start(space), space).close();
  const said = render(space, ["s.tsx", "o.mp4", "--all"]);
  // the first two seconds, which the next two show again, and each one's own end
  assert.equal(
    drawn(said).reduce((a, b) => a + b),
    60 + 3 * 60,
  );
  for (const [name, at] of [
    ["a", 0],
    ["b", 1],
    ["c", 2],
  ]) {
    const [white, own] = [1, 5].map((t) =>
      ffmpegNow([
        ..."-ss".split(" "),
        `${t}`,
        "-i",
        join(space, `o-${name}.mp4`),
        ..."-frames:v 1 -pix_fmt rgb24 -f rawvideo -".split(" "),
      ]),
    );
    assert.ok(Math.min(...white.subarray(0, 3)) > 240);
    assert.ok(own[at] > 200 && own[(at + 1) % 3] < 60, name);
  }
});

test("a shader is told by all that goes into it, and by nothing else", async () => {
  const { told } = await import("../../sdk/told.ts"),
    { grade } = await import("../../sdk/shader.ts"),
    { convertToTexture, frameId, texture3D, time, uniform } = await import("three/tsl"),
    { Data3DTexture } = await import("three/webgpu"),
    of = (shader, values) => ({ props: { shader, values } }),
    is = (s, f = 0) => told(s, f, 30),
    warm = (t) => of((p) => grade(p.rgb, { temperature: t })),
    faded = (k) => of((p, v) => p.rgb.mul(v.k), { k });
  assert.ok(await is(warm(0.1)));
  assert.equal(await is(warm(0.1)), await is(warm(0.1), 50), "it's the same whenever it is");
  assert.notEqual(await is(warm(0.1)), await is(warm(0.2)), "what's written into it");
  assert.equal(await is(faded(0.5)), await is(faded(0.5)));
  const one = faded(0.5),
    was = await is(one);
  one.props.values = { k: 0.6 };
  assert.notEqual(await is(one), was, "its values");
  for (const t of [time, frameId]) {
    const moving = of((p) => p.rgb.mul(t.toFloat().sin()));
    assert.notEqual(await is(moving, 1), await is(moving, 2), "the time");
  }
  const mine = uniform(1),
    held = of((p) => p.rgb.mul(mine));
  const before = await is(held);
  mine.value = 2;
  assert.notEqual(await is(held), before, "a number of the film's own");
  const table = (n) => {
    const t = new Data3DTexture(new Uint8Array(32).fill(n), 2, 2, 2);
    t.needsUpdate = true;
    return of((p) => texture3D(t, p.rgb).rgb);
  };
  assert.equal(await is(table(9)), await is(table(9)));
  assert.notEqual(await is(table(9)), await is(table(10)), "a picture");
  assert.equal(
    await is(of((p) => convertToTexture(p.rgb.mul(2)).rgb)),
    undefined,
    "it can't be told",
  );
});

test("a video's frames drawn on where they lie look as they do the other way", {
  skip:
    !(process.env.PATH ?? "")
      .split(delimiter)
      .some((d) =>
        existsSync(join(d, `frames.${process.platform === "darwin" ? "dylib" : "so"}`)),
      ) && "the library for it isn't here (deploy/engine/frames.sh)",
}, () => {
  copyFileSync(here("films/pages.tsx"), join(dir, "pages.tsx"));
  const filmed = (name, size, codec) =>
    ffmpegNow([
      ...`-f lavfi -i testsrc2=s=${size}:r=30:d=4 -vf format=yuv420p`.split(" "),
      ...`-c:v ${codec}`.split(" "),
      ..."-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv".split(" "),
      join(dir, name),
    ]);
  // with a Mac's own encoders, which is what the FFmpeg raea carries there has
  const [h264, hevc] =
    process.platform === "darwin"
      ? ["h264_videotoolbox -b:v 20M", "hevc_videotoolbox -b:v 10M"]
      : ["libx264 -preset ultrafast -crf 12", "libx265 -preset ultrafast -crf 12"];
  filmed("clip.mp4", "1280x736", h264);
  filmed("other.mp4", "640x368", hevc);
  // the other way is the same FFmpeg, without the library beside it
  const without = join(dir, "bin");
  mkdirSync(without);
  for (const f of ["ffmpeg", "ffprobe"]) symlinkSync(Bun.which(f), join(without, f));
  const quick = render(dir, ["pages.tsx", "quick.mp4"]),
    other = render(dir, ["pages.tsx", "other-way.mp4"], { PATH: without });
  assert.match(quick, /180 drawn in place/);
  assert.doesNotMatch(other, /in place/);
  const [a, b] = ["quick", "other-way"].map((n) =>
      ffmpegNow([
        "-i",
        join(dir, `${n}.mp4`),
        ..."-vf scale=160:92:flags=area -pix_fmt yuv444p -f rawvideo -".split(" "),
      ]),
    ),
    size = 160 * 92 * 3;
  assert.equal(a.length, 180 * size);
  assert.equal(b.length, a.length);
  const far = [];
  for (let f = 0; f < 180; f++) {
    let off = 0;
    for (let i = f * size; i < (f + 1) * size; i++) off += (a[i] - b[i]) ** 2;
    const alike = 10 * Math.log10(65025 / (off / size + 1e-9));
    if (alike < 30) far.push(`${f}: ${alike.toFixed(1)}`);
  }
  assert.deepEqual(far, [], "these frames aren't alike, in dB");
});
