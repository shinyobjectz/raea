// What a folder holds from 0.2: the names a scene takes from raea that 0.3 doesn't give, the React it's written in, 0.2's
// own files, what only 0.2 had, and its commands where one is written down. Each is where it is, and nothing is written.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Refused } from "../../sdk/edit/read.ts";
import { scan, said } from "../../sdk/migrate.ts";
import { clear, folder } from "./clear.mjs";

/** A folder of its own for a test, gone when the test is. */
const fresh = (t) => {
  const { root, put } = folder("migrate");
  t.after(() => clear(root));
  return { root, put };
};

/** What a 0.2 scene was, from 0.2's own skill, with React in it and a subpath. */
const THEN = `import { AbsoluteFill, Composition, Sequence, interpolate, registerRoot, useCurrentFrame } from "raea";
import React, { useState } from "react";
import { brief } from "raea/brief";

function Card({ text }: { text: string }) {
  const f = useCurrentFrame();
  const [n, setN] = useState(0);
  const opacity = interpolate(f, [0, 12], [0, 1]);
  return <AbsoluteFill className="card" style={{ opacity }}>{text}</AbsoluteFill>;
}

registerRoot(() => (
  <Composition id="piece" width={1080} height={1920} fps={30} durationInFrames={90} component={Card} />
));
`;
/** What a scene is in 0.3, with every subpath it has. */
const NOW = `import { Captions, film, For, ramp, spring, useFrame } from "raea";
import { water } from "raea/water";
import type { automation } from "raea/automation";

export default film({
  width: 1080,
  height: 1080,
  view: () => <For each={[1, 2]}>{(n) => <p class="n">{useFrame() * ramp(n, 0, 2)}</p>}</For>,
});
`;
/** A React page beside the scenes, which is nobody's business here. */
const PAGE = `import { useState } from "react";
export const Page = () => { const [n, setN] = useState(0); return <div className="p">{n}</div>; };
`;
const lines = (found) => found.map((f) => [f.file, f.line, f.kind, f.name]);

test("a 0.2 scene is found by its names, each at its line, with what 0.3 has for it", (t) => {
  const { root, put } = fresh(t);
  put("scene.tsx", THEN);
  const found = scan(root);
  assert.deepEqual(lines(found), [
    ["scene.tsx", 1, "name", "AbsoluteFill"],
    ["scene.tsx", 1, "name", "Composition"],
    ["scene.tsx", 1, "name", "Sequence"],
    ["scene.tsx", 1, "name", "interpolate"],
    ["scene.tsx", 1, "name", "registerRoot"],
    ["scene.tsx", 1, "name", "useCurrentFrame"],
    ["scene.tsx", 2, "react", "react"],
    ["scene.tsx", 2, "react", "useState"],
    ["scene.tsx", 3, "subpath", "raea/brief"],
    ["scene.tsx", 7, "react", "useState"],
    ["scene.tsx", 9, "react", "className"],
  ]);
  const by = Object.fromEntries(found.map((f) => [f.name, f]));
  assert.equal(
    by.useCurrentFrame.now,
    "In 0.3, use const frame = useFrame() and read frame() wherever the value changes",
  );
  assert.equal(by.registerRoot.only, false);
  assert.equal(by.react.only, false);
  assert.equal(by.className.now, "Solid's is class=");
  assert.equal(
    by["raea/brief"].now,
    "0.3 supports raea/audio, raea/audio/kit, raea/water, raea/automation, raea/jsx-runtime",
  );
});

test("a name that spans lines in an import is found at the line the name is on", (t) => {
  const { root, put } = fresh(t);
  put("multi.tsx", `import {\n  Easing,\n  Freeze,\n  spring,\n} from "raea";\n`);
  const found = scan(root);
  assert.deepEqual(lines(found), [
    ["multi.tsx", 2, "name", "Easing"],
    ["multi.tsx", 3, "name", "Freeze"],
  ]);
  assert.equal(found[1].only, true, "nothing in 0.3 is Freeze");
  assert.equal(found[1].now, "only in 0.2");
});

test("0.2's 3D subpaths say where 0.3's 3D is, as 0.2's own examples were written", (t) => {
  const { root, put } = fresh(t);
  put(
    "turntable.tsx",
    `import { AbsoluteFill, Composition, registerRoot, useCurrentFrame } from "raea";
import { AmbientLight, DirectionalLight } from "raea/light";
import { Camera3d } from "raea/camera";
import { Mesh3d } from "raea/mesh";
`,
  );
  const found = scan(root);
  assert.deepEqual(
    found.filter((f) => f.kind === "subpath").map((f) => [f.line, f.name]),
    [
      [2, "raea/light"],
      [3, "raea/camera"],
      [4, "raea/mesh"],
    ],
  );
  assert.equal(
    found.find((f) => f.name === "raea/light").now,
    "0.2's 3D was Bevy's; 0.3's is Three.js, and raea help 3d is a scene in it",
  );
});

test("a 0.3 scene is from 0.2 in nothing", (t) => {
  const { root, put } = fresh(t);
  put("now.tsx", NOW);
  assert.deepEqual(scan(root), []);
});

test("React that isn't in a scene is left alone", (t) => {
  const { root, put } = fresh(t);
  put("site/page.tsx", PAGE);
  assert.deepEqual(scan(root), []);
});

test("0.2's own files are found, and what only 0.2 had is said apart", (t) => {
  const { root, put } = fresh(t);
  put("brief.ts", "export default brief({});");
  put("brief.md", "# a film");
  put("taste.ts", "export default {};");
  put("launch.script.ts", "export default script({});");
  put("hero.parts.ts", "export const parts = {};");
  put(".raea/workspace", "{}");
  put("notbrief.ts", "");
  const found = scan(root);
  assert.deepEqual(lines(found), [
    [".raea/workspace", undefined, "file", "workspace"],
    ["brief.ts", undefined, "file", "brief.ts"],
    ["hero.parts.ts", undefined, "file", "hero.parts.ts"],
    ["launch.script.ts", undefined, "file", "launch.script.ts"],
    ["taste.ts", undefined, "file", "taste.ts"],
  ]);
  assert.deepEqual(
    found.map((f) => f.only),
    [false, false, true, false, false],
  );
});

test("Blender and Bevy are only in 0.2, and another Rust project is nobody's business", (t) => {
  const { root, put } = fresh(t);
  put("model.blend", "blend");
  put("model.blend1", "blend");
  put("plugin/Cargo.toml", '[dependencies]\nbevy = "0.20"\n');
  put("plugin/src/lib.rs", "use bevy::prelude::*;\n");
  put("tool/Cargo.toml", '[dependencies]\nserde = "1"\n');
  assert.deepEqual(
    scan(root).map((f) => [f.file, f.now, f.only]),
    [
      ["model.blend", "Blender is only in 0.2", true],
      ["model.blend1", "Blender is only in 0.2", true],
      ["plugin/Cargo.toml", "Bevy plugins are only in 0.2", true],
      ["plugin/src/lib.rs", "Bevy plugins are only in 0.2", true],
    ],
  );
});

test("0.2's commands are found where one is written down, and not in its code", (t) => {
  const { root, put } = fresh(t);
  put(
    "package.json",
    '{\n  "scripts": {\n    "look": "raea render scene.tsx look.png --frame 45"\n  }\n}\n',
  );
  put(
    "README.md",
    "Set up with `raea init`, then `raea doctor --fix`. `raea check` is here still.\n",
  );
  put("Makefile", "all:\n\traea workspace init acme\n");
  put("deploy.yml", "run: raea gen image\n");
  put("notes.txt", "raea init\n");
  put("src/init.ts", 'export const init = () => "raea init";\n');
  assert.deepEqual(lines(scan(root)), [
    ["Makefile", 2, "verb", "raea workspace"],
    ["README.md", 1, "verb", "raea init"],
    ["README.md", 1, "verb", "raea doctor"],
    ["deploy.yml", 1, "verb", "raea gen"],
    ["package.json", 3, "verb", "raea render … --frame"],
  ]);
});

test("what's in node_modules, in a bundle, or too big to read is passed over", (t) => {
  const { root, put } = fresh(t);
  put("node_modules/raea/index.ts", THEN);
  put("out/scene.tsx", THEN);
  put("dist/a.js", THEN);
  put("big.tsx", `// ${"x".repeat(1024 * 1024)}\n${THEN}`);
  put("scene.tsx", THEN);
  assert.deepEqual([...new Set(scan(root).map((f) => f.file))], ["scene.tsx"]);
});

test("a folder that isn't there is refused", (t) => {
  const { root } = fresh(t);
  assert.throws(
    () => scan(join(root, "nope")),
    (e) => e instanceof Refused && /there's no folder/.test(e.message),
  );
});

test("nothing found is said so", () => {
  assert.equal(said([]), "nothing here is from 0.2");
});

test("the way back to 0.2 is included even for rewrites", (t) => {
  const { root, put } = fresh(t);
  put("scene.tsx", THEN);
  put("hero.parts.ts", "");
  const both = said(scan(root));
  assert.match(both, /^scene\.tsx:1\s+AbsoluteFill: 0\.3 fills the frame/m);
  assert.match(both, /^hero\.parts\.ts\s+moving parts of a 3D scene by hand is only in 0\.2$/m);
  assert.match(both, /\n11 to rewrite for 0\.3, 1 only in 0\.2\n/);
  assert.match(both, /https:\/\/github\.com\/shinyobjectz\/raea#coming-from-02/);
  assert.match(both, /RAEA_VERSION=0\.2\.0 sh/);
  const alone = said(scan(root).filter((f) => !f.only));
  assert.match(alone, /\n11 to rewrite for 0\.3, 0 only in 0\.2\n/);
  assert.match(alone, /RAEA_VERSION/);
});

test("a finding a check can act on: the command ends with 1, and with 0 when nothing is from 0.2", (t) => {
  const { root, put } = fresh(t);
  const run = (...args) => {
    const { exitCode, stdout } = Bun.spawnSync({
      cmd: [process.execPath, join(import.meta.dir, "../../sdk/cli.mjs"), "migrate", root, ...args],
      stdout: "pipe",
    });
    return { exitCode, out: stdout.toString() };
  };
  for (const option of ["--unknown", "--port=10", "extra"]) assert.equal(run(option).exitCode, 2);
  put("scene.tsx", THEN);
  const found = run("--json");
  assert.equal(found.exitCode, 1);
  const parsed = JSON.parse(found.out);
  assert.equal(parsed.length, 11);
  assert.deepEqual(Object.keys(parsed[0]).sort(), ["file", "kind", "line", "name", "now", "only"]);
  writeFileSync(join(root, "scene.tsx"), NOW);
  const clean = run();
  assert.equal(clean.exitCode, 0);
  assert.match(clean.out, /nothing here is from 0\.2/);
});
test("source syntax distinguishes imports from comments, literals and shipped audio", (t) => {
  const { root, put } = fresh(t);
  put(
    "build/sample/card.tsx",
    `import { film } from"raea";
 import { score } from "raea/audio";
 import * as kit from "raea/audio/kit";
 // import { Composition } from "raea";
 const example='import { Freeze } from "raea/old"';
 import * as r from"raea";
 import type { Sequence as S } from "raea";
 r.registerRoot(Card);`,
  );
  put("build/sample/dist/old.ts", THEN);
  assert.deepEqual(lines(scan(join(root, "build/sample"))), [
    ["card.tsx", 7, "name", "Sequence"],
    ["card.tsx", 8, "name", "registerRoot"],
  ]);
});
