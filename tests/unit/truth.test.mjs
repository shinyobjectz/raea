// Cuts footage whose every picture carries its own number and whose sound never repeats, then reads the finished video
// back: each frame and each sample has to be the one the edits say. SEED=n for other cuts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { onFrames, RATE, sourceAt } from "../../sdk/edit/cut.ts";
import { open } from "../../sdk/edit/project.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";
import { clear, folder, forget } from "./clear.mjs";

const run = promisify(execFile),
  { root, put } = folder("truth"),
  cli = resolve(import.meta.dirname, "../../sdk/cli.mjs");
process.env.RAEA_HOME = root; // its own turns, whatever else this computer is doing
after(() => clear(root));
/** A film of the cut and nothing else, rendered in its project's folder. */
const rendered = async (name, is) => {
    const scene = put(
        `${name}/s.tsx`,
        `import { Cut, film } from "raea"; export default film({ ${is}, view: () => <Cut /> });`,
      ),
      out = join(root, name, "o.mp4");
    await run(process.execPath, [cli, "render", scene, out]);
    return out;
  },
  /** What a file sounds like, as whole samples; the first of them is at 0 where `how` says so. */
  sound = async (file, how = []) => {
    const as = ["-ac", "1", "-ar", `${RATE}`, "-f", "s16le", "-"];
    return new Int16Array((await ffmpeg(["-i", file, ...how, ...as])).buffer.slice(0));
  },
  W = 320,
  H = 64,
  BITS = 10,
  SECONDS = 12;
const bars = `geq=lum='if(lt(floor(X/32),${BITS}),16+219*mod(floor(N/pow(2,floor(X/32))),2),128)':cb=128:cr=128`;
// rate, dropped frames, how late the picture starts
const FILES = {
  film: ["24000/1001"],
  pal: ["25"],
  ntsc: ["30000/1001"],
  thirty: ["30"],
  fifty: ["50"],
  sixty: ["60"],
  phone: ["30", 7],
  late: ["30", 0, 0.2],
  lag: ["30", 0, 0, 0.15],
};
const p = open(join(root, "raea.db")),
  shown = new Map(),
  noise = new Map();
before(async () => {
  await Promise.all(
    Object.entries(FILES).map(async ([name, [rate, drop, late, lag]], k) => {
      const file = join(root, `${name}.mp4`),
        made = "-f lavfi -i".split(" ");
      await ffmpeg([
        ...(late ? ["-itsoffset", `${late}`] : []),
        ...made,
        `color=gray:s=${W}x${H}:r=${rate}:d=${SECONDS},format=yuv420p,${bars}${drop ? `,select='not(eq(mod(n,${drop}),3))+0'` : ""}`,
        ...(lag ? ["-itsoffset", `${lag}`] : []),
        ...made,
        `anoisesrc=d=${SECONDS}:c=pink:r=${RATE}:a=0.3:seed=${k + 1}`,
        ..."-fps_mode vfr -c:v libx264 -g 48 -crf 12 -preset veryfast -c:a aac -b:a 256k".split(
          " ",
        ),
        file,
      ]);
      put(`${name}.words.json`, "[]"); // nobody speaks in it, and to listen for it takes longer than all the rest
      noise.set(name, await sound(file, ["-af", "aresample=async=1:first_pts=0"]));
      const [a, b = 1] = rate.split("/").map(Number);
      shown.set(name, (t) => {
        let n = Math.floor(((t - (late ?? 0)) * a) / b + 1e-6);
        if (drop && n % drop === 3) n--;
        return Math.max(n, 0);
      });
    }),
  );
  for (const name of Object.keys(FILES)) await p.add(join(root, `${name}.mp4`), { shots: false });
});
const dice = (n) => () => (n = (n * 48271) % 2147483647) / 2147483647;

for (const [i, fps] of [30, 24, 60].entries())
  test(`every frame and every sample is the right one at ${fps} a second`, async () => {
    const seed = +(process.env.SEED ?? 1) * 100 + i,
      r = dice(seed),
      names = p.rows(),
      dir = join(root, `f${fps}`),
      _ = copyFileSync(join(root, "raea.db"), join(root, `f${fps}.db`)),
      q = open(join(root, `f${fps}.db`));
    const keeps = Array.from({ length: 28 }, () => {
      const s = names[Math.floor(r() * names.length)],
        edge = r(),
        from = Math.floor((edge < 0.15 ? r() * 0.1 : r() * 10) * RATE),
        to = from + Math.floor((0.15 + r() * 1.2) * RATE);
      return {
        op: "keep",
        source: s.id,
        from: edge > 0.9 ? s.length - to + from : from,
        to: edge > 0.9 ? s.length : to,
      };
    });
    await q.edit({ by: "person", who: "p" }, () => keeps);
    await q.edit({ by: "agent", who: "a" }, () =>
      keeps
        .filter((_, k) => k % 3 === 0)
        .map((k) => ({ op: "remove", source: k.source, from: k.from + 7001, to: k.from + 9011 })),
    );
    const cut = onFrames(q.cut(), fps);
    q.close();
    mkdirSync(dir);
    forget();
    renameSync(join(root, `f${fps}.db`), join(dir, "raea.db"));
    // its files are named from where the project was
    const db = new DatabaseSync(join(dir, "raea.db"));
    db.exec("UPDATE source SET path = '../' || path");
    db.close();
    const film = await rendered(`f${fps}`, `width: ${W}, height: ${H}, fps: ${fps}`),
      y = await ffmpeg(["-i", film, ..."-pix_fmt gray -f rawvideo -".split(" ")]),
      frames = y.length / (W * H),
      said = new Map(names.map((s) => [s.id, s.name]));
    assert.equal(
      frames,
      Math.round((cut.length * fps) / RATE),
      "as many frames as the cut is long",
    );
    const wrong = [];
    for (let f = 0; f < frames; f++) {
      let n = 0;
      for (let b = 0; b < BITS; b++) if (y[f * W * H + 32 * W + b * 32 + 16] > 128) n += 2 ** b;
      const at = Math.ceil((f * RATE) / fps - 1e-6),
        here = sourceAt(cut, Math.min(at, cut.length - 1)),
        is = shown.get(said.get(here.part.source)),
        want = is(here.at / RATE);
      if (n !== want && n !== is(here.at / RATE + 0.002))
        wrong.push(
          `${f}: ${said.get(here.part.source)} ${n}, not ${want}, at ${(here.at / RATE).toFixed(4)} s${at - here.part.start < RATE / fps ? " (first of its part)" : ""}`,
        );
    }
    const out = await sound(film),
      off = [];
    for (const part of cut.parts) {
      const src = noise.get(said.get(part.source)),
        long = part.to - part.from,
        n = Math.min(3000, long - 800);
      if (n < 1200) continue;
      for (const inside of [400, long - 400 - n]) {
        const from = part.from + inside;
        if (from + n > 11.98 * RATE || (said.get(part.source) === "lag" && from < 0.16 * RATE))
          continue;
        let quiet = 0;
        for (let k = 0; k < n; k++)
          quiet = Math.max(quiet, Math.abs(src[part.from + inside + k] ?? 0));
        if (quiet < 40) continue;
        let best = -2,
          lag = 0;
        for (let d = -60; d <= 60; d++) {
          let ab = 0,
            aa = 0,
            bb = 0;
          for (let k = 0; k < n; k += 1) {
            const a = out[part.start + inside + k + d] ?? 0,
              b = src[part.from + inside + k] ?? 0;
            ab += a * b;
            aa += a * a;
            bb += b * b;
          }
          const c = ab / Math.sqrt(aa * bb + 1);
          if (c > best) {
            best = c;
            lag = d;
          }
        }
        if (lag || best < 0.97)
          off.push(
            `${said.get(part.source)} ${((part.from + inside) / RATE).toFixed(3)} (${inside} into ${long}): ${lag} samples, ${best.toFixed(3)} alike`,
          );
      }
    }
    assert.deepEqual(
      [wrong.length, wrong.slice(0, 12), off.length, off.slice(0, 8)],
      [0, [], 0, []],
      `SEED=${seed}`,
    );
  });

test("only what a change shows in is drawn again, and the rest is as it was", async () => {
  const dir = join(root, "kept");
  mkdirSync(dir);
  open(join(dir, "raea.db"), dir).close();
  /** Renders it with such an end, which is there from the start and not seen: how many frames were drawn, and what's in the middle of each half. */
  const made = async (end) => {
    put(
      "kept/s.tsx",
      `import { film, useFrame } from "raea"; const all = { position: "absolute", left: 0, top: 0, width: 64, height: 64 } as const; export default film({ width: 64, height: 64, fps: 30, frames: 120, view: () => { const f = useFrame(); return <><div style={{ ...all, background: "#ff0000" }} /><div style={{ ...all, background: "${end}", opacity: f() < 60 ? 0 : 1 }} /></>; } });`,
    );
    const { stdout } = await run(process.execPath, [cli, "render", "s.tsx", "o.mp4"], { cwd: dir }),
      rgb = await ffmpeg([
        ..."-i o.mp4 -vf".split(" ").map((x) => (x === "o.mp4" ? join(dir, x) : x)),
        "select=eq(n\\,30)+eq(n\\,90),scale=1:1",
        ..."-fps_mode passthrough -pix_fmt rgb24 -f rawvideo -".split(" "),
      ]);
    return [
      +stdout.match(/\((\d+) drawn/)[1],
      ...[0, 3].map((at) => [0, 1, 2].map((c) => rgb[at + c] > 127)),
    ];
  };
  const red = [true, false, false];
  assert.deepEqual(await made("#00ff00"), [120, red, [false, true, false]]);
  assert.deepEqual(await made("#00ff00"), [0, red, [false, true, false]]);
  assert.deepEqual(await made("#0000ff"), [60, red, [false, false, true]]);
});
test("a clip held upright is upright, and its sound stays with it", async () => {
  // stored on its side with a note to turn it, as a phone does: red along what is the top when it's shown
  const flat = join(root, "flat.mp4"),
    up = join(root, "up.mp4");
  await ffmpeg([
    ..."-f lavfi -i".split(" "),
    "color=blue:s=320x180:r=30:d=2,drawbox=x=0:y=0:w=60:h=180:c=red:t=fill",
    ..."-f lavfi -i sine=d=2 -c:v libx264 -pix_fmt yuv420p".split(" "),
    flat,
  ]);
  await ffmpeg([..."-display_rotation -90 -i".split(" "), flat, "-c", "copy", up]);
  mkdirSync(join(root, "upright"));
  const u = open(join(root, "upright/raea.db"));
  await u.add(up);
  const [{ width, height }] = u.rows();
  assert.deepEqual([width, height], [180, 320]);
  await u.edit({ by: "person", who: "p" }, () => [{ op: "keep", source: 1, from: 0, to: RATE }]);
  u.close();
  const film = await rendered("upright", "width: 180, height: 320"),
    px = await ffmpeg(["-i", film, ..."-frames:v 1 -pix_fmt rgb24 -f rawvideo -".split(" ")]),
    at = (x, y) => [...px.subarray((y * 180 + x) * 3, (y * 180 + x) * 3 + 3)];
  const top = at(90, 20),
    low = at(90, 300);
  assert.ok(
    top[0] > 200 && top[2] < 60 && low[2] > 200 && low[0] < 60,
    `top ${top}, bottom ${low}`,
  );
});
