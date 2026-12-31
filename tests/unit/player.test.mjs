// What must stay true of raea in a browser: it draws what a render draws, keeps to its clock, takes a changed film where the
// last one was, and gives a film's code nothing but the files it was bundled with.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bundle } from "../../sdk/player/build.ts";
import { CHROME, chrome } from "./chrome.ts";
import { serve } from "../../sdk/player/page.ts";
import { serve as app } from "../../sdk/serve.ts";
import { clear, folder } from "./clear.mjs";

const here = (n) => fileURLToPath(new URL(n, import.meta.url)),
  dir = realpathSync(mkdtempSync(join(tmpdir(), "raea-player-test-"))),
  at = (n) => join(dir, n),
  // in the test's own folder: a film can only be rendered to where it is
  shapes = at("shapes.tsx"),
  ffmpeg = (...a) =>
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a], { maxBuffer: 1 << 28 });
/** Every pixel of a film's frame, as a render has it. */
const rendered = (film, frame, png) => {
  execFileSync(process.execPath, [
    here("../../sdk/cli.mjs"),
    "render",
    film,
    png,
    "--at",
    `f${frame}`,
  ]);
  return ffmpeg("-i", png, "-f", "rawvideo", "-pix_fmt", "rgba", "-");
};
/** How far two pictures are apart: the mean of every colour's difference, and the share of them that differ by much. */
const apart = (a, b) => {
  let sum = 0,
    much = 0;
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    much += d > 12;
  }
  return { mean: sum / a.length, much: much / a.length };
};
const footage = at("footage.tsx"),
  /** Chrome has it only where the graphics chip does, which no computer of GitHub's has */
  HEVC = !process.env.CI;

before(() => {
  copyFileSync(here("films/shapes.tsx"), shapes);
  const from = ["-f", "lavfi", "-i"],
    colours = ["-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_trc", "bt709"];
  ffmpeg(
    ...[...from, "gradients=s=1280x720:r=30:d=4:speed=0.05:seed=4", ...from, "sine=300:d=4"],
    ...["-c:v", "libx264", ...colours, "-color_primaries", "bt709", "-c:a", "aac", at("clip.mp4")],
  );
  // small and saying nothing of its colours, lying on its side as a phone has it, and with 10 bits to a colour
  const kinds = {
    small: ["scale=640:360", ["-pix_fmt", "yuv420p"], []],
    turned: [
      "scale=1280:720",
      ["-pix_fmt", "yuv420p", ...colours.slice(2)],
      ["-display_rotation", "90"],
    ],
    deep: ["scale=1280:720", ["-pix_fmt", "yuv420p10le", ...colours.slice(2)], []],
  };
  for (const [name, [vf, how, lies]] of Object.entries(kinds)) {
    const hevc = name === "deep";
    ffmpeg(
      "-i",
      at("clip.mp4"),
      "-t",
      "1",
      "-vf",
      vf,
      "-an",
      "-c:v",
      hevc ? "libx265" : "libx264",
      ...(hevc ? ["-tag:v", "hvc1", "-x265-params", "log-level=error"] : []),
      ...how,
      at(`${name}-.mp4`),
    );
    ffmpeg(...lies, "-i", at(`${name}-.mp4`), "-c", "copy", at(`${name}.mp4`));
  }
  writeFileSync(
    at("kinds.tsx"),
    `import { film, Part } from "raea";
import small from "./small.mp4"; import turned from "./turned.mp4"; ${HEVC ? 'import deep from "./deep.mp4";' : ""}
export default film({ width: 360, height: 640, frames: ${HEVC ? 30 : 20}, view: () => [small, turned${HEVC ? ", deep" : ""}].map((src, i) =>
  <Part from={i * 10} frames={10}><video src={src} style={{ width: 360, height: 640 }} /></Part>) });`,
  );
  writeFileSync(
    footage,
    `import { film, Part, useFrame } from "raea";
import clip from "./clip.mp4";
export default film({ width: 360, height: 640, frames: 90, view: () => {
  const frame = useFrame();
  return <>
    <Part from={0} frames={40}><video src={clip} start={0.5} zoom={1 + frame() / 200} style={{ width: 360, height: 640 }} /></Part>
    <Part from={40} frames={50}><video src={clip} start={2} style={{ width: 360, height: 640 }} /></Part>
    <div style={{ position: "absolute", top: 60, width: 360, textAlign: "center", fontSize: 40, color: "#fff" }}>Fresh</div>
  </>;
} });`,
  );
});
after(() => clear(dir));

test("a bundle is a film's own code, and says nothing of this computer", async () => {
  const flat = await bundle(footage),
    whole = await bundle(shapes),
    game = await bundle(here("films/crates.tsx"));
  assert.ok(flat.bundle.code.length < 5000, "the engine isn't in it");
  assert.deepEqual(
    [flat, whole, game].map((b) => [b.bundle.flat, b.bundle.keeps]),
    [
      [true, false],
      [false, false],
      [false, true],
    ],
  );
  assert.ok(!JSON.stringify(flat.bundle).includes(dir));
  assert.deepEqual(
    [...flat.files.values()].map((f) => basename(f)),
    ["clip.mp4"],
  );
});

test("the engine is the same wherever raea was started", () => {
  const from = (cwd) =>
    `${execFileSync(process.execPath, ["-e", `const { engineFor } = await import(${JSON.stringify(here("../../sdk/player/build.ts"))}); console.log((await engineFor(true)).at, (await engineFor(false)).at)`], { cwd })}`;
  assert.equal(from(dir), from(here("..")));
});

describe("in Chrome", { skip: !CHROME && "there's no Chrome" }, () => {
  /** A film in the player, and what can be asked of it. */
  const playing = async (film, options, use) => {
    const s = await serve(film, { strange: true, ...options }),
      c = await chrome(s.url);
    const picture = async () =>
      Buffer.from(
        await c.run(`(async () => {
          const { data } = await player.ask("picture"); let s = "";
          for (let i = 0; i < data.length; i += 32768) s += String.fromCharCode(...data.subarray(i, i + 32768));
          return btoa(s);
        })()`),
        "base64",
      );
    try {
      await c.run(
        `(async () => { while (!window.raea) await new Promise((go) => setTimeout(go, 20)); Object.assign(window, raea, { made: await raea.site() }); })()`,
      );
      await use(c, picture);
    } finally {
      await c.close();
      s.stop();
    }
  };

  test("3D, a shader and words are a render's, to the pixel", () =>
    playing(shapes, {}, async (c, picture) => {
      for (const frame of [84, 30]) {
        await c.run(`player.seek(${frame})`);
        const { mean, much } = apart(await picture(), rendered(shapes, frame, at(`s${frame}.png`)));
        assert.ok(mean < 0.1 && much < 0.001, `frame ${frame}: ${mean} apart, ${much} by much`);
      }
    }));

  for (const flat of [false, true])
    test(`footage is on its frame, ${flat ? "flat" : "whole"}, and keeps to the sound`, () =>
      playing(footage, { flat }, async (c, picture) => {
        for (const frame of [70, 12]) {
          await c.run(`player.seek(${frame})`);
          const { mean, much } = apart(
            await picture(),
            rendered(footage, frame, at(`f${frame}.png`)),
          );
          if (process.env.SAY) console.log("ad", flat, frame, mean.toFixed(2), much.toFixed(4));
          assert.ok(mean < 1.5 && much < 0.01, `frame ${frame}: ${mean} apart, ${much} by much`);
        }
        const s = await c.run(`(async () => {
          await player.seek(0); await player.play();
          while (!heard.some((h) => h.what === "ended")) await new Promise((go) => setTimeout(go, 50));
          return player.state();
        })()`);
        assert.equal(s.frame, 89);
        // GitHub's computers have no graphics chip, so there's no telling from them how fast it is
        if (process.env.CI) return;
        assert.ok(s.shown > s.due * 0.9, `${s.shown} of ${s.due} shown`);
        assert.ok(s.apart < 60, `${s.apart} ms from the sound`);
      }));

  for (const flat of [false, true])
    test(`footage of every kind has a render's colours, ${flat ? "flat" : "whole"}`, () =>
      playing(at("kinds.tsx"), { flat }, async (c, picture) => {
        for (const frame of HEVC ? [5, 15, 25] : [5, 15]) {
          await c.run(`player.seek(${frame})`);
          const { mean, much } = apart(
            await picture(),
            rendered(at("kinds.tsx"), frame, at(`k${frame}.png`)),
          );
          if (process.env.SAY) console.log(flat, frame, mean.toFixed(2), much.toFixed(4));
          assert.ok(mean < 2 && much < 0.01, `frame ${frame}: ${mean} apart, ${much} by much`);
        }
      }));

  test("a changed film goes on where the last one was, and a wrong one leaves it there", () =>
    playing(shapes, {}, async (c) => {
      const [kept, refused, still] = await c.run(`(async () => {
        await player.seek(45);
        const other = await player.load({ ...made, film: { ...made.film, code: made.film.code.replace("NEW SHAPES", "OLD SHAPES") } }),
          wrong = await player.load({ ...made, film: { ...made.film, code: "throw new Error('a mistake')" } }).catch((e) => e.message);
        return [other.frame, wrong, (await player.state()).frame];
      })()`);
      assert.deepEqual([kept, still], [45, 45]);
      assert.match(refused, /a mistake/);
    }));

  test("raea serve's page draws a project as it is now, and has it made elsewhere where it can't", async () => {
    const { root, put } = folder("drawn"),
      says = (what, first = "") =>
        put(
          "oak/ad/video.tsx",
          `import { film } from "raea"; ${first}
export default film({ width: 96, height: 160, frames: 300, view: () => <div style={{ width: 96, height: 160, background: "${what}" }} /> });`,
        );
    put("oak/space.md", "---\n---\n");
    put("oak/ad/brief.md", "---\n---\nOne to watch.");
    says("red");
    const s = app(root, { port: 0, person: "sam" }),
      c = await chrome("about:blank");
    /** Waits for something of the page to be so. */
    const until = async (what, is) => {
      for (let i = 0; !(await c.run(is).catch(() => false)); i++) {
        if (i > 600) {
          const { jobs } = await (await fetch(`${s.url}api`)).json();
          assert.fail(
            `${what}: ${await c.run("document.body.innerText")} ${c.said} ${JSON.stringify(jobs)}`,
          );
        }
        await new Promise((go) => setTimeout(go, 50));
      }
    };
    const drawn = `!document.querySelector(".drawn").hidden`,
      time = `document.querySelector(".controls time").textContent`;
    try {
      // one that's been made is there to be watched as it is now instead, though nobody had opened the space
      await fetch(`${s.url}api/oak/render`, {
        method: "POST",
        body: JSON.stringify({ project: "ad", args: ["video.tsx", "a.mp4"] }),
      });
      const now = async () => {
        await until("there's a version", `!!document.querySelector(".versions")`);
        await c.run(`document.querySelector(".versions").click()`);
        const own = `[...document.querySelectorAll("button, [role=menuitem]")].find((b) => b.textContent.trim() === "As it is now")`;
        await until("it can be picked", `!!${own}`);
        await c.run(`${own}.click()`);
      };
      await c.send("Page.navigate", { url: `${s.url}#/oak/ad` });
      await now();
      await until("it's drawn here", drawn);
      await c.run(`document.querySelector(".play").click()`);
      await until("it plays", `${time} >= "0:01"`);
      // another film in its place, in the same frame, and it plays on
      await c.run(`window.was = document.querySelector(".drawn iframe")`);
      says("blue");
      await until("it plays on", `${time} >= "0:03" && ${drawn}`);
      assert.ok(await c.run(`was === document.querySelector(".drawn iframe")`));
      // one that only a computer can make takes its place all the same
      says("green", `import { cpus } from "node:os"; if (!cpus().length) throw new Error();`);
      await until(
        "it's a video",
        `!(${drawn}) && document.querySelector(".picture video").readyState > 1`,
      );
      says("red");
      await until("it's drawn again", drawn);
      await c.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "delete globalThis.VideoDecoder",
      });
      await c.send("Page.reload");
      await now();
      await until(
        "it's a video",
        `!!document.querySelector(".now") && document.querySelector(".picture video").readyState > 1`,
      );
      assert.equal(await c.run(drawn), false);
    } finally {
      await c.close();
      s.stop();
      clear(root);
    }
  });

  test("a film's code reaches nothing but its files", () =>
    playing(shapes, {}, async (c) => {
      const tried = await c.run(`(async () => {
        const code = \`const out = {}, go = async (k, f) => { try { out[k] = "reached " + await f(); } catch (e) { out[k] = "refused"; } };
          await go("network", () => fetch("\${location.origin}/film.json"));
          await go("page", () => parent.document.title);
          await go("cookies", () => document.cookie);
          await go("calls", () => new RTCPeerConnection());
          throw new Error(JSON.stringify(out));\`;
        return player.load({ ...made, film: { ...made.film, code } }).catch((e) => e.message);
      })()`);
      assert.equal(tried.match(/refused/g)?.length, 4, tried);
      const file = await c.run(`fetch("/files" + ${JSON.stringify(shapes)}).then((r) => r.status)`);
      assert.equal(file, 404);
    }));
});
