// Pieces of a video become one only where they were written alike: it says once how all of it is read.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { APPLE, encoder, ffmpeg } from "../../sdk/ffmpeg.ts";
import { joined } from "../../sdk/pieces.ts";
import { clear } from "./clear.mjs";

const dir = mkdtempSync(join(tmpdir(), "raea-test-"));
after(() => clear(dir));
const piece = async (name, how) => {
  const to = join(dir, name);
  await ffmpeg(
    `-f lavfi -i testsrc2=s=320x64:r=30:d=0.5 -pix_fmt yuv420p ${how} -bf 0 -movflags +empty_moov+default_base_moof+frag_keyframe`
      .split(" ")
      .concat(to),
  );
  return to;
};

test("pieces that were written differently are never one video", async () => {
  const [a, b, odd] = await Promise.all([
    piece("a.mp4", "-c:v libx264"),
    piece("b.mp4", "-c:v libx264"),
    piece("odd.mp4", "-c:v libx264 -profile:v baseline"),
  ]);
  const whole = Buffer.concat([...joined([a, b], 30)]);
  assert.equal(
    (await ffmpeg(["-i", "-", ..."-f rawvideo -pix_fmt gray -".split(" ")], whole)).length,
    320 * 64 * 30,
  );
  assert.throws(() => [...joined([a, b, odd], 30)], /render it again/);
  assert.ok(!existsSync(odd) && existsSync(a), "the odd one is made again");
});

test("a Mac with too many videos on the go still writes each so it can be read", {
  skip: !APPLE,
}, async () => {
  const all = await Promise.all(
    Array.from({ length: 24 }, (_, i) => piece(`${i}.mp4`, encoder().join(" "))),
  );
  assert.equal(Buffer.concat([...joined(all, 30)]).length > 0, true);
  for (const f of all)
    assert.equal((await ffmpeg(["-i", f, "-xerror", ..."-f null -".split(" ")])).length, 0);
});
