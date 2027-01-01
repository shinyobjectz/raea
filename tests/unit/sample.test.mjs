import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { sampleOf } from "../../sdk/edit/sample.ts";
import { RATE } from "../../sdk/edit/cut.ts";
import { fft } from "../../sdk/edit/fft.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";
import { cleanVoice, matchSamples, sampleSlice, suggestRegion } from "../../sdk/sampler.ts";
import { clear, folder } from "./clear.mjs";

const { root } = folder("sample");
const cli = fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url));
after(() => clear(root));
const rms = (x) => Math.sqrt(x.reduce((p, y) => p + y * y, 0) / x.length);
const tone = (hz, t) => Math.sin((2 * Math.PI * hz * t) / RATE);
const voice = (i) => (i >= 12000 && i < 35000 ? 0.19 * tone(277, i) + 0.12 * tone(840, i) : 0);
const noisy = (i) => 0.031 * tone(45, i) + voice(i) + 0.0037 * tone(5201, i);
const x = Float32Array.from({ length: RATE }, (_, i) => noisy(i));
test("the complex FFT round trip preserves phase at a noncentral impulse", () => {
  const re = new Float64Array(1024),
    im = new Float64Array(1024);
  re[253] = 1;
  fft(re, im);
  for (let i = 0; i < im.length; i++) im[i] *= -1;
  fft(re, im);
  for (let i = 0; i < im.length; i++) {
    assert(Math.abs(re[i] / 1024 - Number(i === 253)) < 1e-10);
    assert(Math.abs(im[i] / 1024) < 1e-10);
  }
});
test("light cleanup keeps the time base and matching leaves the source alone", () => {
  const clean = cleanVoice(x);
  assert.equal(clean.length, x.length);
  const [[a], [b]] = matchSamples([x], [clean]);
  assert(Math.abs(rms(a) - rms(b)) < 1e-6);
  assert(rms(b.subarray(2000, 9000)) < rms(a.subarray(2000, 9000)) * 0.37);
  assert(rms(b.subarray(13000, 32000)) > rms(a.subarray(13000, 32000)) * 0.97);
  assert.equal(x[7601], Math.fround(noisy(7601)));
  assert(Math.abs(suggestRegion(b).accent - 12000) < 20);
  const quiet = new Float32Array(5000);
  assert.deepEqual(cleanVoice(quiet), quiet);
  assert.deepEqual(suggestRegion(quiet), { from: 0, to: quiet.length, accent: 0 });
  assert.deepEqual(matchSamples([quiet], [quiet]), [[quiet], [quiet]]);
  assert.deepEqual(suggestRegion(new Float32Array()), { from: 0, to: 0, accent: 0 });
});

test("an accent survives trimming and transposition, including one on the first sample", () => {
  const impulse = new Float32Array(8192);
  impulse[2400] = 1;
  assert.equal(suggestRegion(impulse).accent, 2400);
  for (const shift of [-12, 0, 12]) {
    const { pcm, accent } = sampleSlice(impulse, { from: 1200, accent: 2400, to: 6000 }, shift);
    const speed = 2 ** (shift / 12);
    assert.equal(pcm.length, 4800 / speed);
    assert.equal(accent, 1200 / speed);
    assert.equal(pcm.indexOf(Math.max(...pcm)), accent);
    assert.equal(48000 - accent + pcm.indexOf(Math.max(...pcm)), 48000);
  }
  const hit = sampleSlice(impulse, { from: 2400, to: 3000, accent: 2400 });
  assert.equal(hit.pcm[0], 1);
  assert.equal(hit.accent, 0);
});

const movie = ["-f", "lavfi", "-i", "color=s=96x64:r=10:d=2"];
test("the CLI extracts the requested interval from video, preserving stereo even in opposite phase", async () => {
  const file = join(root, "sample.mov");
  const wave = Float32Array.from(
    { length: 4 * RATE },
    (_, i) => (i & 1 ? -1 : 1) * noisy((i >> 1) - 24000),
  );
  await ffmpeg(
    [
      ...movie,
      "-f",
      "f32le",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-i",
      "-",
      "-c:a",
      "pcm_f32le",
      "-c:v",
      "libx264",
      file,
    ],
    Buffer.from(wave.buffer),
  );
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [cli, "sample", file, "--at", "0:00.5", "--seconds", "1", "--out", "sample-out", "--json"],
    { cwd: root },
  );
  const report = JSON.parse(stdout);
  const { folder: dir, from, to, region, sourceAccent } = report;
  assert.equal(from, 24000);
  assert.equal(to, 72000);
  assert(Math.abs(sourceAccent - 36000) < 20);
  assert.equal(sourceAccent, from + region.accent);
  assert.equal(realpathSync(dir), realpathSync(join(root, "sample-out")));
  const read = (name) => readFileSync(join(dir, name));
  assert.deepEqual(JSON.parse(read("sample.json")), report);
  assert.doesNotMatch(read("listen.html").toString(), /script src|https?:\/\//);
  const raw = read(report.raw),
    clean = read(report.voice);
  assert.equal(raw.length, 44 + RATE * 4);
  assert.equal(clean.length, raw.length);
  for (let n = 0; n < RATE; n += 37) {
    const l = 44 + n * 4;
    assert(Math.abs(raw.readInt16LE(l) / 32767 - x[n]) < 1 / 32767);
    assert.equal(raw.readInt16LE(l) + raw.readInt16LE(l + 2), 0);
    assert(Math.abs(clean.readInt16LE(l) + clean.readInt16LE(l + 2)) <= 1);
  }
  const later = await sampleOf(file, 72000, 48000, dir);
  assert.notEqual(later.folder, dir);
  assert.equal(later.to, 96000);
  assert.deepEqual(read(report.raw), raw);
});
test("missing audio and empty ranges are reported before any output is written", async () => {
  const file = join(root, "silent.mp4"),
    out = join(root, "no-files");
  await ffmpeg([...movie, "-an", "-c:v", "libx264", file]);
  await assert.rejects(sampleOf(file, 0, 24000, out), /No audio/);
  await assert.rejects(sampleOf(file, 0, 0, out), /duration/);
  assert.equal(existsSync(out), false);
});

test("a late seek in a 44.1 kHz movie keeps the two stereo hits on the picture clock", async () => {
  const file = join(root, "long.mp4");
  const rate = 44100;
  const track = new Float32Array(14 * rate * 2);
  const first = 13.12,
    second = 13.36;
  for (const [ch, at] of [
    [0, first],
    [1, second],
  ]) {
    const start = Math.round(at * rate);
    for (let j = 0; j < 160; j++)
      track[(start + j) * 2 + ch] = 0.83 * Math.exp(-j / 24) * Math.cos((2 * Math.PI * j) / 16);
  }
  await ffmpeg(
    [
      "-f",
      "lavfi",
      "-i",
      "color=s=96x64:r=25:d=14",
      "-f",
      "f32le",
      "-ar",
      String(rate),
      "-ac",
      "2",
      "-i",
      "-",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-c:v",
      "libx264",
      "-g",
      "75",
      file,
    ],
    Buffer.from(track.buffer),
  );
  const at = 12.93;
  const result = await sampleOf(file, Math.round(at * RATE), RATE * 0.6, join(root, "later"));
  const pcm = readFileSync(join(result.folder, result.raw));
  assert.equal(pcm.length, 44 + 4 * RATE * 0.6);
  for (const [channel, hit] of [
    [0, first],
    [1, second],
  ]) {
    let peak = 0,
      index = -1;
    for (let j = 0; j < RATE * 0.6; j++) {
      const y = Math.abs(pcm.readInt16LE(44 + 4 * j + channel * 2));
      if (y > peak) {
        peak = y;
        index = j;
      }
    }
    const expected = Math.round((hit - at) * RATE);
    assert(peak > 10000);
    assert(Math.abs(index - expected) < 48, "Peak at " + index + ", expected " + expected);
  }
});
