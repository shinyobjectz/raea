// What's drawn with no footage: shapes, a camera that keeps looking, several moments beside each other, and a check that holds
// a film to what the brief says has to be so.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { length, moved, outside } from "../../sdk/draw.ts";
import { hasToBe, unlike } from "../../sdk/edit/so.ts";
import { ffmpegNow } from "../../sdk/ffmpeg.ts";
import { guess, late, slow, took } from "../../sdk/slow.ts";

const sdk = fileURLToPath(new URL("../../sdk/", import.meta.url)),
  dir = mkdtempSync(join(tmpdir(), "raea-draw-")),
  raea = (...args) => {
    const p = spawnSync(process.execPath, [join(sdk, "cli.mjs"), ...args], {
      cwd: dir,
      encoding: "utf8",
    });
    return { code: p.status, said: p.stdout + p.stderr };
  },
  ok = (...args) => {
    const { code, said } = raea(...args);
    assert.equal(code, 0, said);
    return said;
  },
  scene = (name, view, more = "", first = "") =>
    writeFileSync(
      join(dir, name),
      `import { film, useFrame } from "raea"; import { For } from "solid-js"; ${first}
      function View() { const f = useFrame(); return <>${view}</>; }
      export default film({ width: 80, height: 60, fps: 10, frames: 20, ${more} view: View });`,
    ),
  /** The colour at a place in a picture. */
  dot = (file, x, y) => [
    ...execFileSync(
      "ffmpeg",
      `-v error -i ${file} -vf crop=1:1:${x}:${y} -f rawvideo -pix_fmt rgb24 -`.split(" "),
      { cwd: dir },
    ),
  ],
  like = (a, b) =>
    assert(
      a.every((v, i) => Math.abs(v - b[i]) < 12),
      `${a} is like ${b}`,
    );
const near = (a, b) => assert(Math.abs(a - b) < b * 0.005 + 1e-6, `${a} is about ${b}`);

test("how long a drawn line is, whichever way it's written", () => {
  near(length("path", { d: "M0 0L30 40" }), 50);
  near(length("path", { d: "m10,10 30 0 0 40h-30z" }), 140);
  near(length("path", { d: "M0 0H10V10" }), 20);
  near(length("path", { d: "M0,0a5 5 0 0110 0" }), Math.PI * 5);
  near(length("path", { d: "M10 0A10 10 0 1 1 0 -10" }), Math.PI * 15);
  near(length("path", { d: "M0 0C0 10 0 20 0 30S0 50 0 60" }), 60);
  near(length("path", { d: "M0 0Q5 0 10 0T20 0" }), 20);
  near(length("circle", { r: 10 }), 20 * Math.PI);
  near(length("ellipse", { rx: 10, ry: 10 }), 20 * Math.PI);
  near(length("polygon", { points: "0,0 3,0 3,4" }), 12);
  near(length("polyline", { points: "0,0 3,0 3,4" }), 7);
});

test("shapes are drawn by SVG's own names, a line draws itself, and moments go side by side", () => {
  scene(
    "shapes.tsx",
    `<svg viewBox="0 0 80 60" style={{ position: "absolute", inset: 0 }}>
      <rect width={80} height={60} fill="#fff" />
      <path d="M0 10H80" stroke="#f00" stroke-width={10} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - f() / 10} />
      <line x1={0} y1={30} x2={80} y2={30} stroke="#00f" strokeWidth={8} />
      <For each={[10, 60]}>{(x) => <circle cx={x} cy={50} r={6} fill="#0a0" />}</For>
    </svg>`,
  );
  ok("render", "shapes.tsx", "five.png", "--at", "f5");
  like(dot("five.png", 20, 10), [255, 0, 0]);
  like(dot("five.png", 60, 10), [255, 255, 255]);
  like(dot("five.png", 40, 30), [0, 0, 255]);
  like(dot("five.png", 60, 50), [0, 170, 0]);
  assert.match(
    ok("render", "shapes.tsx", "both.png", "--at", "f0,f10"),
    /2 moments, row by row: 0.00 s, 1.00 s/,
  );
  like(dot("both.png", 60, 10), [255, 255, 255]);
  like(dot("both.png", 88 + 60, 10), [255, 0, 0]);
});

test("a camera goes on looking at its place as it moves", () => {
  scene(
    "look.tsx",
    `<perspectiveCamera position={[f(), 0, 5]} lookAt={[0, 0, 0]} />
     <mesh><sphereGeometry args={[1]} /><meshBasicMaterial color="#f00" /></mesh>`,
  );
  ok("render", "look.tsx", "look.png", "--at", "f12");
  like(dot("look.png", 40, 30), [255, 0, 0]);
});

test("a check says in a line what stopped a scene, and whose file it's in", () => {
  scene("page.tsx", "<div>{document.title}</div>");
  const { code, said } = raea("check", "page.tsx");
  assert.equal(code, 1);
  assert.match(said, /broken .*page\.tsx.*document is not defined/);
  assert.doesNotMatch(said, /film\.mjs/);
  // footage in an element was left out, and nothing said so
  scene("inside.tsx", `<div><video src="a.mp4" /></div>`);
  assert.match(
    raea("check", "inside.tsx").said,
    /broken .*inside\.tsx.*footage is in a <div>.*<><Cut \/><div>/,
  );
});

test("words are looked at all through a film, and not only as it comes on", () => {
  const words = (name, inside) => {
    writeFileSync(
      join(dir, name),
      `import { film, useFrame } from "raea";
const at = (left, top, size = 60) => ({ position: "absolute", left, top, "font-size": size + "px" });
const View = () => { const f = useFrame(); return <div style={{ position: "absolute", inset: 0 }}>${inside}</div>; };
export default film({ width: 1080, height: 1080, fps: 30, frames: 150, view: View });`,
    );
    return raea("check", name).said;
  };
  // each comes on two seconds in, in a page that's there from the start
  const late = (style, text) =>
      `<div style={{ ...${style}, opacity: f() > 60 ? 1 : 0 }}>${text}</div>`,
    title = `<div style={at(100, 100)}>Open today</div>`;
  assert.match(
    words("a.tsx", title + late("at(110, 110)", "Closed now")),
    /"Open today" and "Closed now"/,
  );
  assert.match(
    words("b.tsx", late("at(900, 500)", "Doors&nbsp;open")),
    /"Doors.open" runs off the picture/,
  );
  assert.match(
    words("c.tsx", late("at(100, 500, 14)", "Terms apply")),
    /too small .*"Terms apply" \(\d+ px\)/,
  );
  const blink = `<div style={{ ...at(100, 100), opacity: f() > 60 && f() < 80 ? 1 : 0 }}>Bring your own cup on Friday</div>`;
  assert.match(words("d.tsx", blink), /gone before .*"Bring your own cup on Friday"/);
  // what grows as it comes is as large as it gets
  const grows = `<div style={{ ...at(100, 300), "font-size": Math.min(60, 4 + f()) + "px" }}>Growing</div>`;
  assert.match(words("g.tsx", grows), /0 broken, 0 to look at/);
  // coming in from the side, a line close under another, and one in another's place are as they should be
  const fine = `<div style={{ ...at(0, 100), translate: Math.min(0, f() * 40 - 900) + "px 0px" }}>Slides in</div>
    <div style={{ ...at(100, 300), "line-height": 0.9 }}>One line<br />over another</div>${late("at(100, 600)", "Second")}
    <div style={{ ...at(100, 600), opacity: f() > 60 ? 0 : 1 }}>First</div>`;
  assert.match(words("e.tsx", fine), /0 broken, 0 to look at/);
});

test("several shapes that change size as they go are drawn at each size", () => {
  writeFileSync(
    join(dir, "grow.tsx"),
    `import { film, useFrame, For } from "raea";
import * as THREE from "three/webgpu";
const one = new THREE.MeshBasicMaterial({ color: "white" });
const Bar = (p) => { const f = useFrame(); return <mesh material={one} position={[p.i * 2 - 2, 0, 0]}><boxGeometry args={[1, 1 + f() * p.i, 1]} /></mesh>; };
export default film({ width: 320, height: 180, fps: 30, frames: 5, view: () => <><perspectiveCamera args={[40]} position={[0, 0, 12]} /><For each={[0, 1, 2]}>{(i) => <Bar i={i} />}</For></> });`,
  );
  // how much is white in a film's own frame, drawn after those before it, and in one drawn by itself
  const white = (file, ...how) =>
    ffmpegNow([
      "-i",
      join(dir, file),
      ...how,
      ..."-frames:v 1 -pix_fmt gray -f rawvideo -".split(" "),
    ]).filter((v) => v > 128).length;
  assert.equal(raea("render", "grow.tsx", "grow.mp4").code, 0);
  for (const f of [0, 1, 2, 4]) {
    raea("render", "grow.tsx", "one.png", "--at", `f${f}`);
    const [a, b] = [white("grow.mp4", "-vf", `select=eq(n\\,${f})`), white("one.png")];
    assert.ok(b > 100 && Math.abs(a - b) < b * 0.04, `frame ${f}: ${a} beside ${b}`);
  }
});

test("words in a drawing are where it has them, over what's before them and under what's after", () => {
  const svg = (inner) =>
    scene(
      "label.tsx",
      `<svg viewBox="0 0 40 30" width="80" height="60" style={{ position: "absolute", left: 0, top: 0 }}><rect width="40" height="30" fill="#fff" />${inner}</svg>`,
    );
  // a solid letter, its foot on a line at 20 of 30, its middle at 20 of 40, and a green bar drawn after it
  svg(
    `<g transform="translate(20 20)"><text text-anchor="middle" font-size="20" font-weight="700" fill="#f00">I</text></g><rect y="15" width="40" height="2" fill="#0f0" />`,
  );
  ok("render", "label.tsx", "label.png", "--at", "f0");
  like(dot("label.png", 40, 26), [255, 0, 0]);
  like(dot("label.png", 40, 32), [0, 255, 0]);
  like(dot("label.png", 40, 38), [255, 0, 0]);
  like(dot("label.png", 40, 43), [255, 255, 255]);
  svg(
    `<defs><mask id="m"><text>I</text></mask></defs><rect width="9" height="9" mask="url(#m)" />`,
  );
  assert.match(raea("check", "label.tsx").said, /words can't be in a drawing's <mask>/);
});

test("a place is three numbers or Three.js's own, even one that's used again for every frame", () => {
  scene(
    "vector.tsx",
    `<perspectiveCamera args={[40]} position={new Vector3(0, 0, 5)} /><mesh position={at.set(f() * 0.1 - 1, 0, 0)}><boxGeometry args={[1, 9, 1]} /><meshBasicMaterial color="red" /></mesh>`,
  );
  const file = join(dir, "vector.tsx");
  writeFileSync(
    file,
    `import { Vector3 } from "three/webgpu"; const at = new Vector3();\n${readFileSync(file, "utf8")}`,
  );
  ok("render", "vector.tsx", "first.png", "--at", "f0");
  ok("render", "vector.tsx", "last.png", "--at", "f19");
  like(dot("first.png", 24, 30), [255, 0, 0]);
  like(dot("last.png", 24, 30), [0, 0, 0]);
  like(dot("last.png", 55, 30), [255, 0, 0]);
});

test("a slow film says what all of it will take, once it's worth knowing", () => {
  const film = { width: 64, height: 64, frames: 360 };
  assert.equal(slow(100, film, 360), "");
  assert.equal(slow(200, film, 3600), "");
  assert.equal(
    slow(40, film, 3600, true),
    "a frame takes 0.04 s, so all 3600 take about 2 minutes",
  );
  assert.equal(slow(1000, film, 360), "a frame takes 1.0 s, so all 360 take about 6 minutes");
  assert.match(
    slow(8000, { ...film, rays: 64 }, 360),
    /48 minutes: with rays: 8 it's about 6 minutes$/,
  );
  assert.doesNotMatch(slow(8000, { ...film, rays: 8 }, 360), /with rays/);
});

test("what films took on this computer puts the next guess right", () => {
  const was = process.env.RAEA_HOME,
    a = { film: "/a.tsx", chip: "M5" },
    b = { film: "/b.tsx", chip: "M5" };
  process.env.RAEA_HOME = join(dir, "home");
  try {
    assert.equal(guess(a, 200), undefined);
    took(a, { alone: 200 });
    took(a, { each: 50 });
    assert.equal(guess(a, 400), 100);
    assert.equal(guess(b, 400), 100, "another film goes by those like it");
    took(b, { alone: 100 });
    took(b, { each: 100 });
    assert.equal(guess(b, 400), 400, "and by itself, once it's been made");
    assert.equal(guess({ ...a, rays: true }, 400), undefined, "followed light is another matter");
    assert.equal(guess({ ...a, chip: "UHD" }, 400), undefined);
  } finally {
    if (was === undefined) delete process.env.RAEA_HOME;
    else process.env.RAEA_HOME = was;
  }
  const more = late(100);
  assert.equal(more(120, 6000), "");
  assert.equal(more(200, 6000), "it's slower than it began: about 20 minutes left");
  assert.equal(more(300, 6000), "", "said once");
});

test("music's notes can be written in any order", () => {
  const tune = (name, notes, kind = "new T.Synth()") =>
    writeFileSync(
      join(dir, name),
      `import { film, For, music } from "raea";
const tune = music(1, (T) => { const s = ${kind}.toDestination(); ${notes} });
export default film({ width: 64, height: 64, fps: 30, frames: 30, view: () => <For each={[1]}>{() => <music src={tune} />}</For> });`,
    );
  const a = `s.triggerAttackRelease("C4", 0.2, 0);`,
    b = `s.triggerAttackRelease("E4", 0.2, 0.5);`;
  tune("written.tsx", a + b), tune("back.tsx", b + a), tune("both.tsx", a + a);
  const sound = (name) => {
    ok("render", `${name}.tsx`, `${name}.mp4`);
    return execFileSync("ffmpeg", `-v error -i ${name}.mp4 -f md5 -map 0:a -`.split(" "), {
      cwd: dir,
      encoding: "utf8",
    });
  };
  assert.equal(sound("back"), sound("written"));
  assert.match(raea("render", "both.tsx", "both.mp4").said, /one voice: new T\.PolySynth/);
});

test("a film is held to what the brief says has to be so", () => {
  const brief = `For the spring.\n\n## Has to be so\n- 1080x1920, 30 fps\n- 12 seconds\n- "Doors open at 7"\n- the lamp is off until she touches it\n\n## Moments\n- 0-3 s a room\n`,
    lines = hasToBe(brief),
    film = { width: 1080, height: 1920, fps: 30, frames: 360 };
  assert.equal(lines.length, 4);
  assert.deepEqual(
    unlike(lines, film, ["Doors  open\nat 7"]).map((f) => f.what),
    ["see for yourself: the lamp is off until she touches it"],
  );
  // near enough, and as people write it
  const near = (line, frames) => unlike([line], { ...film, frames }, ["b"]).map((f) => f.level);
  assert.deepEqual(near("12 seconds", 358), []);
  assert.deepEqual(near("12 seconds", 340), ["broken"]);
  assert.deepEqual(near("about 12 seconds, 30 fps", 340), []);
  assert.deepEqual(near("12 seconds at 30 fps", 360), []);
  // a range, a most, and a rate in words
  for (const line of [
    "10 to 14 seconds",
    "10-14 s",
    "between 10 and 14 seconds long",
    "under 15 seconds",
  ]) {
    assert.deepEqual(near(line, 360), [], line);
    assert.deepEqual(near(line, 480), ["broken"], line);
  }
  assert.deepEqual(near("10 to 14 seconds", 240), ["broken"]);
  assert.deepEqual(near("up to 14 seconds", 240), []);
  assert.deepEqual(near("10 to 14 seconds, 30 frames a second", 360), []);
  assert.deepEqual(near("24 frames per second", 360), ["broken"]);
  assert.deepEqual(near("the lamp goes on 10 to 14 seconds in", 360), ["look"]);
  assert.match(unlike([`at the end: "a" and "b"`], film, ["b"])[0].what, /the brief has "a"/);
  const wrong = unlike(lines, { ...film, width: 1920, height: 1080, frames: 300 }, ["Doors"]);
  assert.deepEqual(
    wrong.map((f) => f.level),
    ["broken", "broken", "look", "look"],
  );
  writeFileSync(join(dir, "brief.md"), "## Has to be so\n- 3 seconds\n");
  assert.match(raea("check", "shapes.tsx").said, /broken .*3 seconds.*it's 2 seconds/);
});

test("every page of help is a scene that works", () => {
  assert.match(ok("--version"), /^\d+\.\d+\.\d+\n$/);
  for (const f of readdirSync(join(sdk, "help"))) {
    assert.equal(
      ok("help", f.replace(".tsx", "")).trim(),
      readFileSync(join(sdk, "help", f), "utf8").trim(),
    );
    if (f === "cut.tsx") continue; // it's about footage there isn't
    writeFileSync(join(dir, f), readFileSync(join(sdk, "help", f)));
    ok(
      "render",
      f,
      "help.png",
      "--at",
      "0:01,0:03",
      ...(f === "game.tsx" ? ["--in", "film=yes"] : []),
    );
  }
});

test("what's see-through looks the same whether its colour or a sheet has it", () => {
  const both = (opacity) =>
    `<svg viewBox="0 0 80 60" style={{ position: "absolute", inset: 0 }}><rect width={80} height={60} fill="#fff" />
     <rect x={5} y={5} width={20} height={20} fill="#f00" ${opacity} />
     <path d="M30 15H55" fill="none" stroke="#00f" stroke-width={14} ${opacity} />
     <g stroke="#000" stroke-width={6}><circle cx={68} cy={16} r={8} fill="#0f0" ${opacity} /></g>
     <circle cx={15} cy={45} r={9} fill="#000" fill-opacity={0.5} ${opacity} /></svg>`;
  scene("own.tsx", both("opacity={0.5}"));
  scene(
    "sheet.tsx",
    both("").replaceAll(/<(rect x|path|circle)[^>]*\/>/g, "<g opacity={0.5}>$&</g>"),
  );
  // a stroke with nothing said of its fill, and a corner, which has an inside
  scene(
    "strokes.tsx",
    `<svg viewBox="0 0 80 60" style={{ position: "absolute", inset: 0 }}><rect width={80} height={60} fill="#fff" />
     <path d="M5 10h30m10 0h30" stroke="#f00" stroke-width={10} opacity={0.5} /><path d="M5 20h30v30" stroke="#00f" stroke-width={2} opacity={0.5} /></svg>`,
  );
  ok("render", "strokes.tsx", "strokes.png", "--at", "f0");
  like(dot("strokes.png", 60, 10), [255, 128, 128]);
  like(dot("strokes.png", 40, 10), [255, 255, 255]);
  like(dot("strokes.png", 28, 26), [128, 128, 128]);
  for (const n of ["own", "sheet"]) ok("render", `${n}.tsx`, `${n}.png`, "--at", "f0");
  for (const at of [
    [15, 15],
    [40, 15],
    [68, 16],
    [68, 8],
    [15, 45],
  ])
    like(dot("own.png", ...at), dot("sheet.png", ...at));
  like(dot("own.png", 15, 15), [255, 128, 128]);
});

test("a drawing with no size is as large as a browser has it", () => {
  // the film is 80 by 60. What a browser says of each is beside it
  const sizes = [
    ["style={{ position: 'absolute', inset: 0 }}", 80, 60],
    ["", 80, 60],
    ["width='50%'", 40, 30],
    ["height='30'", 40, 30],
    ["style={{ position: 'absolute', left: 20, top: 0 }}", 80, 45],
    ["width='24' height='18'", 24, 18],
  ];
  for (const [how, right, down] of sizes) {
    scene(
      "size.tsx",
      `<div style={{ position: "absolute", inset: 0, background: "#fff" }}><svg viewBox="0 0 16 12" ${how}><rect width="16" height="12" fill="#f00" /><text x="2" y="10" font-size="10" font-weight="900" fill="#00f">M</text></svg></div>`,
    );
    ok("render", "size.tsx", "size.png", "--at", "f0");
    like(dot("size.png", right - 2, down - 2), [255, 0, 0], how);
    // its letter has grown with it: it's in the left of the drawing, from 2 to about 11 of its 16, and stands on 10 of its 12
    const k = Math.min(right - (how.includes("left") ? 20 : 0), 80) / 16,
      from = how.includes("left") ? 20 : 0,
      all = execFileSync("ffmpeg", "-v error -i size.png -f rawvideo -pix_fmt rgb24 -".split(" "), {
        cwd: dir,
      }),
      blue = Array.from({ length: 80 * 60 }, (_, i) => [i % 80, Math.floor(i / 80)]).filter(
        ([x, y]) => all[(y * 80 + x) * 3 + 2] > 200 && all[(y * 80 + x) * 3] < 90,
      );
    const low = Math.max(...blue.map(([, y]) => y)) + 1,
      first = Math.min(...blue.map(([x]) => x));
    assert(
      Math.abs(low - 10 * k) <= 1.5 && first >= from + 2 * k - 1 && first <= from + 4 * k,
      `${how}: from ${first}, down to ${low}`,
    );
    if (right < 80) like(dot("size.png", right + 2, down - 2), [255, 255, 255], how);
    if (down < 60) like(dot("size.png", right - 2, down + 2), [255, 255, 255], how);
  }
  // in a box of its own, and in a row, where how much room there is isn't known before it's laid out
  scene(
    "boxed.tsx",
    `<div style={{ position: "absolute", left: 10, top: 10, width: 40, height: 40, background: "#fff" }}><svg viewBox="0 0 8 8" style={{ position: "absolute", inset: 0 }}><rect width="8" height="8" fill="#f00" /></svg></div>
     <div style={{ position: "absolute", left: 60, top: 10, display: "flex" }}><svg viewBox="0 0 8 8"><rect width="8" height="8" fill="#0f0" /></svg></div>`,
  );
  ok("render", "boxed.tsx", "boxed.png", "--at", "f0");
  like(dot("boxed.png", 47, 47), [255, 0, 0]);
  like(dot("boxed.png", 65, 15), [0, 255, 0]);
  like(dot("boxed.png", 71, 21), [0, 0, 0]);
});

test("a still is the video's own frame, whatever the film's code keeps, and with footage that comes later", () => {
  // each time it's begun, its square is one further along: what goes through it first mustn't move what's drawn
  writeFileSync(
    join(dir, "keeps.tsx"),
    `import { film } from "raea"; import { next } from "./list";
     export default film({ width: 80, height: 60, fps: 30, frames: 4, view: () => { const n = next(); return <>
       <perspectiveCamera position={[0, 0, 5]} /><mesh position={[-99, 0, 0]}><boxGeometry /></mesh>
       <div style={{ position: "absolute", inset: 0, background: "#fff" }}><div style={{ position: "absolute", left: n * 20, top: 0, width: 20, height: 20, background: "#f00" }} /></div></>; } });`,
  );
  writeFileSync(join(dir, "list.ts"), "let n = 0;\nexport const next = () => n++;\n");
  ok("render", "keeps.tsx", "keeps.png", "--at", "f2");
  ok("render", "keeps.tsx", "keeps.mp4");
  const ffmpeg = (line) => execFileSync("ffmpeg", `-v error -y ${line}`.split(" "), { cwd: dir });
  ffmpeg("-i keeps.mp4 -frames:v 1 video.png");
  for (const file of ["keeps.png", "video.png"]) {
    like(dot(file, 10, 10), [255, 0, 0], file);
    like(dot(file, 30, 10), [255, 255, 255], file);
  }
  ffmpeg("-f lavfi -i color=0x00ff00:s=80x60:r=30:d=1 -pix_fmt yuv420p green.mp4");
  writeFileSync(
    join(dir, "later.tsx"),
    `import { film, useFrame } from "raea"; import { Show } from "solid-js"; import green from "./green.mp4";
     export default film({ width: 80, height: 60, fps: 30, frames: 9, view: () => { const f = useFrame(); return <>
       <perspectiveCamera position={[0, 0, 5]} /><mesh position={[-99, 0, 0]}><boxGeometry /></mesh><Show when={f() > 1}><video src={green} /></Show></>; } });`,
  );
  ok("render", "later.tsx", "later.png", "--at", "f1,f3");
  like(dot("later.png", 40, 30), [0, 0, 0]);
  like(dot("later.png", 128, 30), [0, 255, 0]);
});

test("words are solid things in a scene, in any size and weight, and say something else when they're told to", () => {
  const words = (is) =>
    `<perspectiveCamera args={[45]} position={[0, 0, 5]} /><ambientLight intensity={3} />
     <mesh><textGeometry args={[f() < 5 ? "I" : "I I", ${is}]} /><meshBasicMaterial color="#ff0000" /></mesh>`;
  for (const [name, more] of [
    ["solid", ""],
    ["solidrays", "rays: true,"],
  ]) {
    scene(`${name}.tsx`, words("{ size: 3, weight: 800 }"), more);
    ok("render", `${name}.tsx`, `${name}.png`, "--at", "f1,f6");
    // the letter stands on the middle of the picture; then there are two, and nothing between them
    const red = (x, y) => {
      const [r, g] = dot(`${name}.png`, x, y);
      return r > 90 && g < 60;
    };
    const seen = [
      [40, 20],
      [40, 45],
      [128, 20],
    ].map((at) => red(...at));
    assert.deepEqual(seen, [true, false, false], name);
    assert.ok(
      [...Array(20)].some((_, i) => red(129 + i, 20)),
      name,
    );
  }
  writeFileSync(
    join(dir, "typeface.tsx"),
    `import { film } from "raea"; import f from "three/examples/fonts/helvetiker_bold.typeface.json";
     export default film({ width: 80, height: 60, frames: 1, view: () => f });`,
  );
  assert.equal(raea("check", "typeface.tsx").said.match(/<textGeometry/g)?.length, 1);
  // Three.js's own, with no font, is a plain block
  scene(
    "block.tsx",
    `<mesh geometry={new TextGeometry("I", { size: 3 })} />`,
    "",
    'import { TextGeometry } from "three/addons/geometries/TextGeometry.js";',
  );
  assert.match(raea("render", "block.tsx", "block.png", "--at", "f0").said, /<textGeometry/);
  // a font is its file, too, as the film has it
  const face = JSON.stringify(join(sdk, "../ui/geist.woff2"));
  scene(
    "byfile.tsx",
    `<perspectiveCamera args={[45]} position={[0, 0, 5]} /><mesh><textGeometry args={["I", { size: 3, weight: 800, font: face }]} /><meshBasicMaterial color="#ff0000" /></mesh>`,
    "fonts: [face],",
    `import face from ${face};`,
  );
  ok("render", "byfile.tsx", "byfile.png", "--at", "f0");
  like(dot("byfile.png", 40, 20), [255, 0, 0]);
});

test("a material made in code is the colour one written as a tag is, and a mesh takes what's worked out for its args", () => {
  writeFileSync(
    join(dir, "made.tsx"),
    `import { film, useFrame } from "raea"; import * as THREE from "three/webgpu"; import { color } from "three/tsl";
     const plane = new THREE.PlaneGeometry(1, 1), grey = { color: "#808080" }, own = { many: 2 }, at = new THREE.Matrix4(),
       node = new THREE.MeshBasicNodeMaterial(), made = { plain: new THREE.MeshBasicMaterial(grey) };
     node.colorNode = color("#808080");
     export default film({ width: 600, height: 100, fps: 10, frames: 9, view: () => { const f = useFrame(); return <>
       <orthographicCamera /><perspectiveCamera args={[45]} position={[0, 0, 1.2071]} />
       <mesh position={[-2.5, 0, 0]}><planeGeometry args={[1, 1]} /><meshBasicMaterial color="#808080" /></mesh>
       <mesh position={[-1.5, 0, 0]} geometry={plane} material={node} />
       <mesh position={[-0.5, 0, 0]} args={[plane, made.plain]} />
       <instancedMesh args={[new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(grey), own.many]} ref={(m: any) => {
         for (let i = 0; i < 2; i++) m.setMatrixAt(i, at.makeTranslation(0.5 + i, 0, 0)); }} />
       <mesh position={[2.5, 0, 0]} args={[new THREE.PlaneGeometry(f() < 5 ? 0.1 : 1, 1), made.plain]} /></>; } });`,
  );
  ok("render", "made.tsx", "made.png", "--at", "f8");
  for (const x of [50, 150, 250, 350, 450, 520, 580])
    like(dot("made.png", x, 50), [128, 128, 128], `at ${x}`);
  ok("render", "made.tsx", "before.png", "--at", "f1");
  like(dot("before.png", 520, 50), [0, 0, 0]);
});

test("a render that was stopped goes on from where it was", () => {
  // it asks for it in a way that isn't seen, or none of it would be kept
  writeFileSync(
    join(dir, "stopped.tsx"),
    `import { film, onChip, useFrame } from "raea"; const later = setTimeout;
     export default film({ width: 80, height: 60, fps: 30, frames: 150, view: () => { const f = useFrame();
       onChip(() => f() === 100 && process["env"].STOPS ? new Promise(() => later(() => process.exit(3), 1500)) : undefined);
       return <><perspectiveCamera position={[0, 0, 5]} /><mesh rotation={[f() / 50, 0, 0]}><boxGeometry /><meshNormalMaterial /></mesh></>; } });`,
  );
  process.env.STOPS = "1";
  assert.equal(raea("render", "stopped.tsx", "stopped.mp4").code, 3);
  delete process.env.STOPS;
  assert.match(ok("render", "stopped.tsx", "stopped.mp4"), /150 frames .*\(90 drawn/);
});

test("what's behind a scene in 3D is the colour it says, with an effect, with rays and through glass", () => {
  const all = `<perspectiveCamera position={[0, 0, 5]} />
    <mesh position={[0, 0, -1]}><planeGeometry args={[1.5, 1.5]} /><meshBasicMaterial color="#808080" /></mesh>
    <mesh><sphereGeometry args={[0.6]} /><meshPhysicalMaterial transmission={1} roughness={0} ior={1} thickness={0} specularIntensity={0} /></mesh>`,
    back = '<color attach="background" args={["#304050"]} />';
  scene("back.tsx", all + back);
  scene("backfx.tsx", `${all + back}<effect shader={(p) => p.rgb} />`);
  scene("backrays.tsx", all + back, "rays: true,");
  for (const n of ["back", "backfx", "backrays"]) {
    ok("render", `${n}.tsx`, `${n}.png`, "--at", "f1");
    like(dot(`${n}.png`, 5, 30), [48, 64, 80], n);
    if (n !== "backrays") like(dot(`${n}.png`, 40, 30), [128, 128, 128], `${n}, through glass`);
  }
  // a picture behind it all, which Three.js draws as a thing of its own
  writeFileSync(
    join(dir, "backpicture.tsx"),
    `import { film } from "raea"; const two = new Uint8Array([128, 128, 128, 255, 48, 64, 80, 255]);
     export default film({ width: 80, height: 60, frames: 1, view: () => <><perspectiveCamera position={[0, 0, 5]} />
       <dataTexture attach="background" args={[two, 2, 1]} colorSpace="srgb" needsUpdate={true} />
       <mesh position={[0, 9, 0]}><boxGeometry /></mesh></> });`,
  );
  ok("render", "backpicture.tsx", "backpicture.png");
  like(dot("backpicture.png", 5, 30), [128, 128, 128]);
  like(dot("backpicture.png", 75, 30), [48, 64, 80]);
});

test("something made in code goes in as <primitive>, and what can't be a tag says so", () => {
  const made = (name, view, more = "") =>
    writeFileSync(
      join(dir, name),
      `import { film, useFrame } from "raea"; import { createEffect } from "solid-js"; import * as THREE from "three/webgpu";
      const flat = (color) => new THREE.MeshBasicMaterial({ color }), ball = new THREE.SphereGeometry(0.5),
        red = new THREE.Group(), green = new THREE.Mesh(new THREE.BoxGeometry(), flat("#00ff00")), blue = flat("#0000ff");
      red.add(new THREE.Mesh(new THREE.BoxGeometry(), flat("#ff0000")));
      let seen;
      function View() { const f = useFrame(); return <><perspectiveCamera args={[45]} position={[0, 0, 5]} />${view}</>; }
      export default film({ width: 80, height: 60, fps: 10, frames: 20, ${more} view: View });`,
    );
  const all = `<primitive object={red} position={[-2, 0, 0]} />
    <primitive object={green} scale={f() > 5 ? 1 : 0.01} ref={(it) => { if (it !== green) throw new Error("not it"); }} />
    <mesh position={[2, 0, 0]}><primitive object={ball} attach="geometry" /><primitive object={blue} /></mesh>`;
  made("made.tsx", all);
  made("maderays.tsx", all, "rays: true,");
  for (const n of ["made", "maderays"]) {
    ok("render", `${n}.tsx`, `${n}.png`, "--at", "f8");
    like(dot(`${n}.png`, 11, 30), [255, 0, 0]);
    like(dot(`${n}.png`, 40, 30), [0, 255, 0]);
    like(dot(`${n}.png`, 69, 30), [0, 0, 255]);
  }
  ok("render", "made.tsx", "made0.png", "--at", "f0");
  assert(dot("made0.png", 45, 30)[1] < 20, "its properties move with the film");
  // rays, and nothing in 3D for them to meet until later
  made(
    "bare.tsx",
    `<div style={{ width: "100%", height: "100%", background: "#ff8000" }} />{f() > 5 && <mesh><boxGeometry /><meshBasicMaterial color="#0000ff" /></mesh>}`,
    "rays: true,",
  );
  ok("render", "bare.tsx", "bare.png", "--at", "f1");
  like(dot("bare.png", 40, 30), [255, 128, 0]);
  ok("render", "bare.tsx", "bare.png", "--at", "f8");
  like(dot("bare.png", 40, 30), [0, 0, 255]);
  const no = (name, view, says, more) => {
    made(name, view, more);
    const { code, said } = raea("render", name, "no.png", "--at", "f0");
    assert(code !== 0 && says.test(said), said);
  };
  no("controls.tsx", "<orbitControls />", /there's no <orbitControls>/);
  no("effect.tsx", "{createEffect(() => { f(); })}", /createEffect takes two functions/);
  no(
    "named.tsx",
    "<mesh />",
    /fonts takes the files themselves/,
    'fonts: [{ family: "x", src: "y" }],',
  );
});

test("a shape that comes again as it was isn't made anew, and one that is made anew each frame is said", () => {
  const made = (name, geometry, more = "") =>
    writeFileSync(
      join(dir, name),
      `import { film, useFrame } from "raea"; import { For } from "solid-js"; import * as THREE from "three/webgpu";
      let built = 0; const was = THREE.SphereGeometry.prototype.copy;
      THREE.SphereGeometry.prototype.copy = function (o) { built++; if (built > 400) throw new Error("built again"); return was.call(this, o); };
      const Ball = (p) => <mesh position={p.at} ${geometry}<meshBasicMaterial color="#ff0000" /></mesh>;
      function View() { const f = useFrame(); return <><perspectiveCamera position={[0, 0, 5]} />
        <For each={Array.from({ length: 50 }, (_, i) => i)}>{(i) => <Ball r={f() < 10 ? 0.5 : 1} at={[0, Math.sin(f() + i) / 9, 0]} />}</For></>; }
      export default film({ width: 80, height: 60, fps: 10, frames: 5, ${more} view: View });`,
    );
  made("again.tsx", "><sphereGeometry args={[p.r, 8, 6]} />");
  assert(!/made anew/.test(ok("render", "again.tsx", "again.mp4")));
  made("anew.tsx", "geometry={new THREE.SphereGeometry(p.r, 8, 6)}>");
  assert.match(
    ok("render", "anew.tsx", "anew.mp4"),
    /50 shapes and materials are made anew in each/,
  );
  // things made again in every frame have shapes of their own, though each is worked out once
  scene(
    "remade.tsx",
    `<perspectiveCamera args={[45]} position={[0, 0, 5]} />{[0, 1, 2].map((i) => f() >= 0 && <mesh position={[i * 1.5 - 1.5, 0, 0]}>
      <sphereGeometry args={i ? [i / 4] : [0.5, undefined, undefined]} ref={(g) => { if (i === 2) g.scale(0.2, 0.2, 0.2); if (g.type !== "SphereGeometry" || !(g.parameters.radius > 0)) throw new Error("not one"); }} />
      <meshBasicMaterial color="#ff0000" /></mesh>)}`,
  );
  ok("render", "remade.tsx", "remade.png", "--at", "f3");
  for (const [x, red] of [
    [18, 255],
    [40, 255],
    [62, 255],
    [55, 0],
  ])
    assert(Math.abs(dot("remade.png", x, 30)[0] - red) < 25, `at ${x}`);
  // and one that does change is another shape
  scene(
    "grows.tsx",
    `<perspectiveCamera position={[0, 0, 5]} /><mesh rotation={[0, 0, f() / 99]}><sphereGeometry args={[f() < 5 ? 0.1 : 1.5, 8, 6]} /><meshBasicMaterial color="#ff0000" /></mesh>`,
  );
  scene(
    "growsrays.tsx",
    `<perspectiveCamera position={[0, 0, 5]} /><mesh rotation={[0, 0, f() / 99]}><sphereGeometry args={[f() < 5 ? 0.1 : 1.5, 8, 6]} /><meshBasicMaterial color="#ff0000" /></mesh>`,
    "rays: true,",
  );
  for (const n of ["grows", "growsrays"]) {
    ok("render", `${n}.tsx`, `${n}.mp4`);
    for (const [at, red] of [
      [2, 0],
      [12, 255],
    ]) {
      execFileSync(
        "ffmpeg",
        `-v error -y -i ${n}.mp4 -vf select=eq(n\\,${at}) -frames:v 1 ${n}.png`.split(" "),
        { cwd: dir },
      );
      assert(Math.abs(dot(`${n}.png`, 52, 30)[0] - red) < 25, `${n} at ${at}`);
    }
  }
});

test("a film that reads something itself is as that is now, and one that doesn't isn't drawn twice", () => {
  const view = (color) =>
    `view: () => <><perspectiveCamera position={[0, 0, 5]} /><mesh><boxGeometry args={[3, 3, 3]} /><meshBasicMaterial color={${color}} /></mesh></>`;
  writeFileSync(
    join(dir, "reads.tsx"),
    `import { film } from "raea"; import { readFileSync } from "node:fs"; const its = readFileSync("its.txt", "utf8");
    export default film({ width: 80, height: 60, fps: 10, frames: 5, ${view("its")} });`,
  );
  for (const [its, is] of [
    ["#ff0000", [255, 0, 0]],
    ["#0000ff", [0, 0, 255]],
  ]) {
    writeFileSync(join(dir, "its.txt"), its);
    ok("render", "reads.tsx", "reads.mp4");
    execFileSync("ffmpeg", "-v error -y -i reads.mp4 -frames:v 1 reads.png".split(" "), {
      cwd: dir,
    });
    like(dot("reads.png", 40, 30), is);
  }
  scene("still.tsx", `<perspectiveCamera position={[0, 0, 5]} /><mesh><boxGeometry /></mesh>`);
  ok("render", "still.tsx", "still.mp4");
  assert.match(ok("render", "still.tsx", "still.mp4"), /\(0 drawn/);
});

test("words with no font of their own are in the film's first one, every time", () => {
  const [geist, serif] = ["ui/geist.woff2", ".github/readme/instrument-serif.ttf"].map((f) =>
      join(sdk, "..", f),
    ),
    seen = [
      [geist, serif],
      [serif, geist],
    ].map((fonts, i) => {
      writeFileSync(
        join(dir, `fonts${i}.tsx`),
        `import { film } from "raea"; import a from ${JSON.stringify(fonts[0])}; import b from ${JSON.stringify(fonts[1])};
        export default film({ width: 80, height: 60, frames: 1, fonts: [a, b], view: () => <div style={{ fontSize: "40px", color: "#ffffff" }}>Wi</div> });`,
      );
      const all = [1, 2, 3, 4, 5].map((n) => {
        ok("render", `fonts${i}.tsx`, `font${n}.png`, "--at", "f0");
        return readFileSync(join(dir, `font${n}.png`)).toString("base64");
      });
      assert.equal(new Set(all).size, 1);
      return all[0];
    });
  assert.notEqual(seen[0], seen[1]);
  // one font needs no brackets
  const one = readFileSync(join(dir, "fonts1.tsx"), "utf8");
  writeFileSync(join(dir, "font.tsx"), one.replace("[a, b]", "a"));
  ok("render", "font.tsx", "font.png", "--at", "f0");
  assert.equal(readFileSync(join(dir, "font.png")).toString("base64"), seen[1]);
});

test("what eases is still before it starts and after it ends", () => {
  writeFileSync(
    join(dir, "ease.tsx"),
    `import { easeIn, easeInOut, easeOut, film } from "raea"; const all = [easeIn, easeOut, easeInOut], sum = (t) => all.reduce((n, f) => n + f(t), 0);
    if (sum(-1) !== 0 || sum(2) !== 3 || sum(0.5) !== 1.5) throw new Error([-1, 2, 0.5].map(sum).join(" "));
    export default film({ width: 80, height: 60, frames: 1, view: () => <div /> });`,
  );
  ok("render", "ease.tsx", "ease.png", "--at", "f0");
});

test("what a film's files work out by chance as they're loaded is the same each time, and in a still", () => {
  writeFileSync(
    join(dir, "chance.tsx"),
    `import { film } from "raea"; const tone = Math.floor(Math.random() * 256);
    export default film({ width: 80, height: 60, fps: 10, frames: 5, view: () => <div style={{ width: "100%", height: "100%", background: \`rgb(\${tone}, \${255 - tone}, 0)\` }} /> });`,
  );
  const seen = ["a", "b"].map((n) => {
    ok("render", "chance.tsx", `chance-${n}.png`, "--at", "f1");
    return dot(`chance-${n}.png`, 9, 9);
  });
  assert.deepEqual(seen[0], seen[1]);
  ok("render", "chance.tsx", "chance.mp4");
  execFileSync("ffmpeg", "-v error -i chance.mp4 -frames:v 1 chance.png".split(" "), { cwd: dir });
  like(dot("chance.png", 9, 9), seen[0]);
});

test("a scene in 3D is seen to: metal reflects, a far thing has its shadow, a crowd is one draw", () => {
  scene(
    "care.tsx",
    `<perspectiveCamera position={[20, 6, 10]} lookAt={[20, 0, 0]} />
     <hemisphereLight args={["#fff", "#fff", 1]} /><directionalLight position={[0, 20, 0.01]} intensity={1.5} castShadow shadow-radius={1} />
     <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[200, 200]} /><meshStandardMaterial color="#fff" /></mesh>
     <mesh position={[20, 4, 0]} castShadow><boxGeometry args={[4, 0.2, 4]} /><meshStandardMaterial color="#fff" metalness={1} roughness={0.3} /></mesh>`,
  );
  ok("render", "care.tsx", "care.png", "--at", "f0");
  const [shade] = dot("care.png", 40, 32),
    [lit] = dot("care.png", 5, 45),
    [metal] = dot("care.png", 40, 14);
  assert(shade < lit - 40, `${shade} is in shadow, beside ${lit}`);
  assert(metal > 40, `metal has something to reflect: ${metal}`);
  // a small thing high over the floor, out of the picture itself
  scene(
    "high.tsx",
    `<perspectiveCamera position={[0, 3, 4]} lookAt={[0, 0, 0]} /><hemisphereLight /><directionalLight position={[0, 20, 0.01]} intensity={2} castShadow />
     <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[40, 40]} /><meshStandardMaterial color="#fff" /></mesh>
     <mesh position={[0, 12, 0]} castShadow><boxGeometry args={[1, 1, 1]} /></mesh>`,
  );
  ok("render", "high.tsx", "high.png", "--at", "f0");
  const [below] = dot("high.png", 40, 30),
    [beside] = dot("high.png", 5, 30);
  assert(below < beside - 40, `${below} is in shadow, beside ${beside}`);
  const crowd = (n) =>
    `<perspectiveCamera position={[0, 0, 40]} /><hemisphereLight args={["#fff", "#fff", 3]} />
     <For each={Array.from({ length: ${n} }, (_, i) => i)}>{(i) => <mesh position={[(i % 30) * 1.2 - 17, Math.floor(i / 30) * 1.2 - 8, 0]} rotation={[0, 0, f() / 9 + i]}>
       <boxGeometry /><meshStandardMaterial color={i % 2 ? "#f00" : "#00f"} /></mesh>}</For>`;
  // the same ones, drawn each by itself and all together
  for (const n of [190, 420]) {
    scene("crowd.tsx", crowd(n));
    ok("render", "crowd.tsx", `crowd${n}.png`, "--at", "f3");
  }
  for (const at of [
    [14, 47],
    [40, 46],
    [60, 45],
    [33, 44],
  ])
    like(dot("crowd190.png", ...at), dot("crowd420.png", ...at));
});

test("what Three.js people write is understood", () => {
  scene(
    "habits.tsx",
    `<perspectiveCamera position={[0, 0, 5]} /><directionalLight castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-9} />
     <mesh><boxGeometry args={[1 + f() / 5, 1, 1]} /><meshBasicMaterial color="#f00" /></mesh>`,
  );
  ok("render", "habits.tsx", "new/habits.png", "--at", "f0,f15");
  like(dot("new/habits.png", 20, 30), [0, 0, 0]);
  like(dot("new/habits.png", 88 + 20, 30), [255, 0, 0]);
  // a zoom, and a lamp that comes on
  scene(
    "zoom.tsx",
    `<perspectiveCamera position={[0, 0, 5]} args={[f() > 5 ? 20 : 60]} /><ambientLight args={["#fff", f() > 5 ? 3 : 0]} />
     <mesh><planeGeometry /><meshLambertMaterial color="#fff" /></mesh>`,
  );
  ok("render", "zoom.tsx", "zoom.png", "--at", "f0,f9");
  like(dot("zoom.png", 40, 30), [0, 0, 0]);
  like(dot("zoom.png", 88 + 40, 30), [255, 255, 255]);
  like(dot("zoom.png", 88 + 55, 30), [255, 255, 255]);
  scene("wrong.tsx", `<mesh position={f() > 3 ? undefined : [0, 0, 0]} />`);
  assert.match(raea("check", "wrong.tsx").said, /<Mesh> position is numbers, as \[0, 1, 0\]/);
});

test("what's meant is understood, or said in a few words", () => {
  scene(
    "attach.tsx",
    `<perspectiveCamera position={[0, 0, 5]} /><color attach="background" args={["#00f"]} /><fog args={["#0f0", 50, 60]} />
     <mesh><bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]), 3]} /></bufferGeometry>
       <meshBasicMaterial color="#f00" /></mesh>
     <mesh position={[2, 0, 0]}><boxGeometry />{[0, 1, 2, 3, 4, 5].map((i) => <meshBasicMaterial attach={"material-" + i} color="#fff" />)}</mesh>`,
  );
  ok("render", "attach.tsx", "attach.png", "--at", "f0");
  like(dot("attach.png", 5, 5), [0, 0, 255]);
  like(dot("attach.png", 40, 32), [255, 0, 0]);
  like(dot("attach.png", 62, 30), [255, 255, 255]);
  // a sound is wherever it's written, comes and goes, and draws nothing
  writeFileSync(
    join(dir, "heard.tsx"),
    `import { film, music, useFrame } from "raea"; const tune = music(1, () => {});
    function Bars() { const f = useFrame(), bar = (c) => <div style={{ width: 20, height: 60, background: c }} />;
      return <div style={{ position: "absolute", inset: 0, display: "flex", gap: 10 }}>{f() > 2 && <music src={tune} />}
        <music src={tune} />{bar("#f00")}{f() > 2 && bar("#0f0")}{f() < 2 && <music src={tune} />}</div>; }
    export default film({ width: 80, height: 60, fps: 10, frames: 20, view: Bars });`,
  );
  ok("render", "heard.tsx", "heard.png", "--at", "f5");
  like(dot("heard.png", 5, 30), [255, 0, 0]);
  like(dot("heard.png", 35, 30), [0, 255, 0]);
  scene("inside.tsx", `<div><mesh /></div>`);
  assert.match(raea("check", "inside.tsx").said, /<Mesh> is in a <div>: 3D goes beside/);
  scene("called.tsx", `<div style={{ width: f }} />`);
  assert.match(
    raea("render", "called.tsx", "x.png").said,
    /<div>'s width is a function: call it\n?$/,
  );
  scene("words.tsx", `<svg viewBox="0 0 9 9"><text>Hi</text></svg>`);
  assert.doesNotMatch(raea("render", "words.tsx", "x.png").said, /\n\s+at /);
});

test("a shape is only left out when none of it can be seen", () => {
  const box = [0, 0, 100, 100],
    out = (tag, p, transform = "", wide = 0) =>
      outside(tag, p, wide, moved([1, 0, 0, 1, 0, 0], transform), box);
  assert(out("circle", { cx: -20, cy: 50, r: 10 }));
  assert(!out("circle", { cx: -20, cy: 50, r: 21 }));
  assert(!out("circle", { cx: -20, cy: 50, r: 10 }, "", 11));
  assert(!out("circle", { cx: -20, cy: 50, r: 10 }, "translate(40)"));
  assert(!out("rect", { x: 0, y: -60, width: 20, height: 20 }, "rotate(180) translate(-50 0)"));
  assert(!out("rect", { x: 200, width: 20, height: 20 }, "translate(50,50) scale(.2)"));
  assert(!out("rect", { x: 110, y: 0, width: 5, height: 5 }, "rotate(90 100 0) translate(0 -5)"));
  assert(out("path", { d: "M-50 0c10 0 20 30 40 5" }));
  assert(!out("path", { d: "M-50 0c10 0 90 30 40 5" }));
  // a wide arc between two points that are both out
  assert(!out("path", { d: "M-5 40A60 60 0 1 1 -5 60" }));
  // what can't be told stays
  assert(!out("circle", { cx: "-90%", cy: 50, r: 10 }));
  assert.equal(moved([1, 0, 0, 1, 0, 0], "skewX(20)"), undefined);
});
