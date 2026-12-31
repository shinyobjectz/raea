// What must stay true: raea knows what every kind of file it takes is: how long, how large as it's seen, how fast, in what
// colours, and whether there's sound in it.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { ffmpeg, probe, samples } from "../../sdk/ffmpeg.ts";
import { clear } from "./clear.mjs";

const dir = mkdtempSync(join(tmpdir(), "raea-test-")),
  at = (n) => join(dir, n),
  picture = "-f lavfi -i testsrc2=s=320x180:r=30:d=2",
  sound = "-f lavfi -i sine=440:r=48000:d=2",
  h264 = "-c:v libx264 -preset ultrafast -pix_fmt yuv420p",
  hlg = "color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc:range=tv",
  make = (how, name) => ffmpeg([...how.split(" "), at(name)]);
/** What's the same of every picture here, unless it says otherwise. */
const wide = { width: 320, height: 180, turned: false, fps: 30, format: "yuv420p" },
  phone = { ...wide, width: 180, height: 320, turned: true, codec: "h264" };

before(() => make(`${picture} ${sound} ${h264} -c:a aac`, "plain.mp4"));
after(() => clear(dir));

for (const [name, how, seconds, hears, video] of [
  ["plain.mp4", undefined, 2, true, { ...wide, codec: "h264" }],
  [
    "pieces.mp4",
    "-i plain.mp4 -c copy -movflags frag_keyframe+empty_moov",
    2,
    true,
    { width: 320, height: 180, codec: "h264" },
  ],
  ["phone.mov", "-display_rotation -90 -i plain.mp4 -c copy", 2, true, phone],
  ["ntsc.mp4", `${picture} -r 30000/1001 ${h264}`, 2.002, false, { ...wide, fps: 30000 / 1001 }],
  [
    "hdr.mov",
    `${picture} -vf format=yuv420p10le,setparams=${hlg} -c:v libx265 -x265-params log-level=0`,
    2,
    false,
    { codec: "hevc", format: "yuv420p10le", range: "tv", space: "bt2020nc" },
  ],
  [
    "prores.mov",
    `${picture} ${sound} -c:v prores_ks -profile:v 3 -c:a pcm_s16le`,
    2,
    true,
    { ...wide, codec: "prores", format: "yuv422p10le" },
  ],
  [
    "vp9.webm",
    `${picture} ${sound} -c:v libvpx-vp9 -deadline realtime -c:a libopus`,
    2,
    true,
    { ...wide, codec: "vp9" },
  ],
  ["old.avi", `${picture} ${sound} -c:v mpeg4 -c:a mp2`, 2, true, { ...wide, codec: "mpeg4" }],
  ["song.mp3", `${sound} -c:a libmp3lame`, 2, true],
  ["song.wav", sound, 2, true],
  ["song.m4a", `${sound} -c:a aac`, 2, true],
  [
    "moving.gif",
    `${picture} -r 10`,
    2.2,
    false,
    { width: 320, height: 180, fps: 10, codec: "gif" },
  ],
  ["still.png", `${picture} -frames:v 1`, 0, false, { width: 320, height: 180, codec: "png" }],
  ["still.jpg", `${picture} -frames:v 1`, 0, false, { width: 320, height: 180, codec: "mjpeg" }],
  ["still.webp", undefined, 0, false, { width: 2000, height: 1194, codec: "webp" }],
])
  test(`knows what ${name} is`, async () => {
    if (how) await make(how.replace("plain.mp4", at("plain.mp4")), name);
    const is = await probe(
      name === "still.webp"
        ? fileURLToPath(new URL("../../.github/readme/app.webp", import.meta.url))
        : at(name),
    );
    // some FFmpegs give a picture no length, and others a frame's
    assert.ok(Math.abs((is.seconds || 0) - seconds) < 0.05, `${is.seconds} s`);
    assert.equal(is.hears, hears);
    if (!video) assert.equal(is.video, undefined);
    for (const [k, v] of Object.entries(video ?? {})) assert.equal(is.video[k], v, k);
  });

test("says what it can't read", () => assert.rejects(probe(fileURLToPath(import.meta.url))));

test("a video with no sound in it has none to give, and what isn't there is still said", async () => {
  await make(`${picture} ${h264}`, "silent.mp4");
  assert.equal((await samples(at("silent.mp4"), { channels: 2, seconds: 1 })).length, 0);
  assert.ok((await samples(at("plain.mp4"), { seconds: 1 })).some((x) => Math.abs(x) > 0.05));
  await assert.rejects(samples(at("nowhere.mp4")));
});
