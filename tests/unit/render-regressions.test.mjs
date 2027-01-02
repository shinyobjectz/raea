// Real exports, with a separate home and cache for every test.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const cli = resolve(import.meta.dir, "../../sdk/cli.mjs");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "raea-variant-test-"));
  let cwd = root;
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 5 }));
  const put = (name, text) => {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        RAEA_HOME: join(root, "home"),
        TMPDIR: root,
        TMP: root,
        TEMP: root,
      },
    });
    if (r.error) throw r.error;
    assert.equal(r.status, 0, [args.join(" "), r.stdout, r.stderr].join("\n"));
    return r.stdout;
  };
  function center(file) {
    const bytes = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      join(cwd, file),
      "-vf",
      "crop=2:2:80:44",
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-",
    ]);
    assert.equal(bytes.length, 12);
    return [...bytes.subarray(0, 3)];
  }
  const scene = (expr) => `import {film, useFactor, useFactors} from "raea";
    export default film({width: 160, height: 90, frames: 3, fps: 30,
      view: () => <>
        <perspectiveCamera position={[0, 0, 5]} />
        <mesh>
          <boxGeometry args={[2, 2, 2]} />
          <meshBasicMaterial color={${expr} === "red" ? "#ff0000" : "#0000ff"}/>
        </mesh>
      </>
    });`;
  function compare(file, initial, changed, edit = () => {}) {
    for (const dir of ["a", "b"]) mkdirSync(join(cwd, dir), { recursive: true });
    run("render", file, "a/red.mp4", "--in", initial);
    const red = center("a/red.mp4");
    assert(red[0] > 220 && red[2] < 25, "initial frame should be red, got " + red);
    edit();
    const rendered = run("render", file, "b/blue.mp4", "--in", changed);
    const blue = center("b/blue.mp4");
    const repeated = run("render", file, "b/repeat.mp4", "--in", changed);
    const same = center("b/repeat.mp4");
    run("render", file, "b/control.mp4", "--in", changed, "--no-cache");
    const control = center("b/control.mp4");
    assert(control[0] < 25 && control[2] > 220, "control should be blue, got " + control);
    for (const rgb of [blue, same])
      assert(
        rgb[0] < 25 && rgb[2] > 220,
        "expected blue, got " + rgb + " (forced redraw " + control + ")\n" + rendered,
      );
    assert.match(repeated, /\(0 drawn/, "unchanged inputs should still reuse the video");
  }
  return {
    root,
    put,
    run,
    scene,
    compare,
    cd(dir) {
      cwd = join(root, dir);
    },
  };
}

test("A standalone 3D render respects a changed --in factor", (t) => {
  const { put, scene, compare } = fixture(t);
  put("scene.tsx", scene("useFactors().color"));
  compare("scene.tsx", "color=red", "color=blue");
});

test("A 3D project picks up a CSV edit under the same offer name", (t) => {
  const { put, run, scene, compare, cd } = fixture(t);
  put("oak/workspace.md", "---\nname: Oak\n---\n");
  put("oak/cedar/space.md", "---\nname: Cedar\n---\n");
  const project = "oak/cedar/may/";
  put(project + "brief.md", "---\nname: May\n---\n");
  const csv = (color) => put(project + "factors/offer.csv", "offer,color\nsummer," + color + "\n");
  csv("red");
  const file = "scene.tsx";
  put(project + file, scene('useFactor("offer")?.color'));
  cd(project);
  run("brief");
  compare(file, "offer=summer", "offer=summer", () => csv("blue"));
});

test("Standalone check receives the requested --in factor just like render", (t) => {
  const { put, run } = fixture(t);
  put(
    "check.tsx",
    `import { film, useFactors } from "raea";
    const {rays} = useFactors();
    if (rays !== "on") throw new Error("expected rays=on, received " + rays);
    export default film({width: 160, height: 90, frames: 1, view: () => <div/>});`,
  );
  const findings = JSON.parse(run("check", "check.tsx", "--in", "rays=on", "--json"));
  assert(!findings.some((f) => f.level === "broken"), JSON.stringify(findings));
});

test("--no-cache leaves the saved pieces alone, including with --all", (t) => {
  const { put, run, scene } = fixture(t);
  put("test.tsx", scene("useFactors().color"));
  const draw = (...opts) => run("render", "test.tsx", "watch.mp4", "--in", "color=red", ...opts);
  assert.match(draw("--all", "--no-cache"), /\(3 drawn/);
  assert.match(draw(), /\(3 drawn/);
  assert.match(draw("--all", "--no-cache"), /\(3 drawn/);
  assert.match(draw(), /\(0 drawn/);
});

test("check identifies a late shader once, with the variant and backend, before encoding", (t) => {
  const { put, run, root: dir } = fixture(t);
  put(
    "late.tsx",
    `import {film, useFactors, useFrame} from "raea";
  import {color} from "three/tsl";
  export default film({width:160,height:90,frames:4, fps:24,rays:useFactors().rays==="on",view:()=>{
    const frame=useFrame();
    return <><perspectiveCamera position={[0,0,4]}/><mesh name="globe">
    <sphereGeometry />
    {frame() >= 2 ? <meshStandardMaterial name="ink" colorNode={color("blue")}/> : <meshStandardMaterial/>}
    </mesh></>;
  }});`,
  );
  assert.deepEqual(JSON.parse(run("check", "late.tsx", "--json", "--in", "rays=off")), []);
  const check = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, RAEA_RAYS: "any", RAEA_HOME: join(dir, "home") },
    });
  const result = check("check", "late.tsx", "--json", "--in", "rays=on");
  assert.equal(result.status, 1, result.stderr);
  const findings = JSON.parse(result.stdout);
  assert.equal(findings.length, 1);
  const [d] = findings;
  assert.deepEqual(
    [d.code, d.scene, d.node, d.material, d.frame, d.at, d.factors.rays, d.backend],
    ["rays.unsupported", "late.tsx", "globe", "ink", 2, 4000, "on", "WebGPU"],
  );
  assert.match(d.what, /colorNode/);
  assert.match(d.what, /FFmpeg/);
  const video = check("render", "late.tsx", "out.mp4", "--in", "rays=on");
  assert.equal(video.status, 1);
  assert.match(video.stderr, /late\.tsx frame 2 \(WebGPU\).*rays can't draw.*globe.*ink/);
  const still = check("render", "late.tsx", "still.png", "--in", "rays=on", "--at", "0:00.125");
  assert.equal(still.status, 1);
  assert.match(still.stderr, /late\.tsx frame 3 \(WebGPU\).*rays can't draw.*globe.*ink/);
  put("broken.tsx", "throw new Error('cannot start');");
  const broken = check("check", "broken.tsx", "--json");
  assert.equal(broken.status, 1);
  assert.equal(JSON.parse(broken.stdout)[0].code, "scene.load");
});
