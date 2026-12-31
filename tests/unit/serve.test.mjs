// raea serve, asked over HTTP as its page asks it: a workspace made from nothing, jobs that wait their turn, and what it
// must refuse.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { clear } from "./clear.mjs";

const root = mkdtempSync(join(tmpdir(), "raea-serve-")),
  cli = resolve(import.meta.dirname, "../../sdk/cli.mjs");
process.env.RAEA_HOME = mkdtempSync(join(tmpdir(), "raea-home-"));
process.env.RAEA_AT_ONCE = "1";
const { serve } = await import("../../sdk/serve.ts");
let s = serve(root, { port: 0, person: "sam" });
after(() => {
  s.stop();
  clear(root, process.env.RAEA_HOME);
});
const ask = async (path, body, method = body === undefined ? "GET" : "POST", headers = {}) => {
    const r = await fetch(new URL(path, s.url), {
      method,
      headers,
      body: body === undefined ? undefined : method === "PUT" ? body : JSON.stringify(body),
    });
    return { status: r.status, is: await r.json().catch(() => undefined) };
  },
  ok = async (...a) => {
    const r = await ask(...a);
    assert.equal(r.status, 200, JSON.stringify(r.is));
    return r.is;
  },
  put = (path, body) => ok(`files/${path}`, body, "PUT"),
  ends = async (id) => {
    for (;;) {
      const j = (await ok("api")).jobs.find((x) => x.id === id);
      if (!["waiting", "running"].includes(j.state)) return j;
      await new Promise((r) => setTimeout(r, 50));
    }
  };
const scene = (view, frames = 4) =>
  `import { film, useFactors, useFrame, useIdentity } from "raea"; export default film({ width: 64, height: 64, frames: ${frames}, view: () => ${view} });`;

test("a workspace from nothing: a space, an identity, a project, footage, a cut, a video", async () => {
  await put("cedar/space.md", "Sells cedar.");
  await put(
    "identities/acme/identity.md",
    '---\ncolor: "#ff0000"\nlogo: logo.svg\n---\nPlain words.',
  );
  await put("identities/acme/logo.svg", "<svg/>");
  await put("cedar/may/brief.md", "---\nidentity: acme\n---\nOne video.");
  const all = await ok("api");
  assert.equal(all.spaces[0].text, "Sells cedar.");
  assert.equal(all.spaces[0].projects[0].factors.identity, "acme");
  assert.equal(all.identities[0].about, "Plain words.");
  assert.equal(all.identities[0].logo, "identities/acme/logo.svg", "a file of its own is found");

  const clip = join(root, "made.mp4");
  execFileSync(
    "ffmpeg",
    `-v error -f lavfi -i testsrc=s=64x64:r=30:d=2 -pix_fmt yuv420p ${clip}`.split(" "),
  );
  await put("cedar/clip.mp4", await Bun.file(clip).bytes());
  const part = await fetch(new URL("files/cedar/clip.mp4", s.url), {
    headers: { range: "bytes=4-7" },
  });
  assert.equal(part.status, 206, "a player can ask for part of a file");
  assert.equal(await part.text(), "ftyp");
  const added = await ends((await ok("api/cedar/add", { args: ["clip.mp4"] })).id);
  assert.equal(added.state, "done", added.said);

  assert.match((await fetch(s.url)).headers.get("content-type"), /text\/html/, "the page is at /");
  const still = await fetch(new URL("files/cedar/clip.mp4?still=1", s.url));
  assert.equal(still.headers.get("content-type"), "image/jpeg", "a picture of a moment in it");
  assert.deepEqual([...(await still.bytes()).slice(0, 2)], [0xff, 0xd8]);
  assert.ok((await ok("files/cedar")).includes("clip.mp4"), "a folder says what's in it");
  await put("people/sam.md", "---\nname: Sam\nphoto: sam.jpg\n---\n");
  await put("skills/captions.md", "---\nname: Captions\n---\nTwo lines at most.");
  const { people, skills, spaces } = await ok("api");
  assert.deepEqual([people[0].title, people[0].photo], ["Sam", "people/sam.jpg"]);
  assert.equal(spaces.length, 1, "people and skills aren't spaces");
  assert.equal(skills[0].text, "Two lines at most.");
  assert.deepEqual(
    (await ok("api/cedar/brief", { project: "may" })).skills.map((x) => x.text),
    ["Plain words.", "Two lines at most."],
    "an agent is told who it's for, and what every agent here should know",
  );

  const heard = await fetch(new URL("api/events", s.url)),
    reader = heard.body.getReader(),
    told = async (what) => {
      for (let all = ""; !all.includes(what); )
        all += new TextDecoder().decode((await reader.read()).value);
    };
  const cut = await ok("api/cedar/keep", { project: "may", args: ["s1:0-1"] });
  assert.equal(cut.edits[0].who, "sam", "it's whoever is signed in");
  assert.equal(cut.edits[0].by, "person");
  await told('"changed":"cedar"');
  // the same edit from the command line reaches the page too
  execFileSync(process.execPath, [cli, "keep", "s1:1-2"], { cwd: join(root, "cedar/may") });
  await told('"changed":"cedar"');
  await reader.cancel();
  assert.equal((await ok("api/cedar/cut", { project: "may" })).picks.length, 2);

  await put(
    "cedar/may/s.tsx",
    scene("<div style={{ width: 64, height: 64, background: JSON.parse(useIdentity().color) }} />"),
  );
  assert.deepEqual(
    (await ok("api/cedar/check", { project: "may", args: ["s.tsx"] })).filter(
      (f) => f.level === "broken",
    ),
    [],
  );
  const made = await ends(
    (await ok("api/cedar/render", { project: "may", args: ["s.tsx", "o.png"], at: "0" })).id,
  );
  assert.equal(made.state, "done", made.said);
  const px = execFileSync(
    "ffmpeg",
    `-v error -i ${join(root, "cedar/may/o.png")} -f rawvideo -pix_fmt rgb24 -`.split(" "),
  );
  assert.ok(px[0] > 240 && px[1] < 15, "the scene has the identity's colour");
});

test("jobs go one at a time, can be stopped, and outlive the server", async () => {
  await put(
    "cedar/may/slow.tsx",
    scene("{ const f = useFrame(); return <div style={{ width: f() }} />; }", 100000),
  );
  await put("cedar/may/quick.tsx", scene("<div />"));
  const job = async (f, o) => (await ok("api/cedar/render", { project: "may", args: [f, o] })).id,
    state = async (id) => (await ok("api")).jobs.find((j) => j.id === id).state,
    until = async (id, want) => {
      while ((await state(id)) !== want) await new Promise((r) => setTimeout(r, 30));
    };
  const a = await job("slow.tsx", "a.mp4"),
    b = await job("quick.tsx", "b.mp4"),
    c = await job("slow.tsx", "c.mp4");
  // it has its turn once it's writing
  const kept = join(root, "cedar/.pieces");
  while (!existsSync(kept) || !readdirSync(kept).some((f) => f.endsWith(".mp4")))
    await new Promise((r) => setTimeout(r, 30));
  // someone on the same computer waits as well
  const other = spawn(process.execPath, [cli, "render", "quick.tsx", "d.mp4"], {
    cwd: join(root, "cedar/may"),
    stdio: ["ignore", "ignore", "pipe"],
  });
  await new Promise((r) => other.stderr.on("data", (d) => /waiting for/.test(d) && r()));
  assert.equal(await state(b), "waiting");
  await ok(`api/stop/${c}`, {});
  // the server goes away in the middle, and comes back
  s.stop();
  s = serve(root, { port: 0, person: "sam" });
  assert.equal(await state(c), "stopped");
  await until(a, "running");
  await ok(`api/stop/${a}`, {});
  assert.equal((await ends(b)).state, "done");
  if (other.exitCode === null) await new Promise((r) => other.on("exit", r));
  assert.ok(existsSync(join(root, "cedar/may/d.mp4")));
});

test("a video is watched while it's made, and only what a change is about is made again", async () => {
  const at = "cedar/live/video.tsx",
    seen = (last) =>
      scene(
        `<div style={{ width: 9, height: 9, background: useFrame()() < 70 ? "red" : "${last}" }} />`,
        90,
      );
  await put("cedar/live/brief.md", "---\n---\nOne to watch.");
  const nothing = await fetch(new URL("api/cedar/live?project=live", s.url)),
    first = nothing.body.getReader();
  assert.match(new TextDecoder().decode((await first.read()).value), /"none":true/);
  await first.cancel();

  const stands = async () => (await ok("api/cedar/stage", { project: "live" })).film;
  assert.equal(await stands(), undefined);
  await put(at, seen("green"));
  assert.ok((await stands()) > 0, "a page that's open knows there's a film to watch");
  const watched = await fetch(new URL("api/cedar/live?project=live", s.url)),
    lines = watched.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  /** What's heard until it's done: the pieces it's put together from, and those that were made. */
  const heard = async () => {
    let film;
    const there = [];
    for (;;) {
      while (!rest.includes("\n\n")) rest += (await lines.read()).value;
      const one = rest.slice(0, rest.indexOf("\n\n"));
      rest = rest.slice(one.length + 2);
      if (!one.startsWith("data: ")) continue;
      const is = JSON.parse(one.slice(6));
      if (is.wrong) return is;
      if (is.film) film = is.film;
      if (is.there) there.push(is.there);
      if (is.done && film) return { names: film.pieces.map((p) => p.name), there };
    }
  };
  const was = await heard();
  assert.ok(!was.wrong, was.wrong);
  // one that's done just as the page asks is told of in what there is so far, and again as news
  assert.deepEqual([...new Set(was.there)].sort(), [...was.names].sort());
  const piece = await fetch(new URL(`api/cedar/pieces/${was.names[0]}`, s.url));
  assert.equal(new TextDecoder().decode((await piece.arrayBuffer()).slice(4, 8)), "ftyp");
  assert.equal((await fetch(new URL("api/cedar/pieces/..%2Fspace.md", s.url))).ok, false);
  const film = await (await fetch(new URL("api/cedar/live/film?project=live", s.url))).json();
  assert.match(film.film.code, /green/, "the page can draw it itself");
  await put(at, seen("blue"));
  const now = await heard();
  assert.ok(!now.wrong, now.wrong);
  assert.equal(now.names[0], was.names[0], "what's as it was is the same piece");
  assert.notEqual(now.names.at(-1), was.names.at(-1));
  // one that shows what's outside the workspace is only ever seen as it was made
  const out = join(root, "..", "raea-outside.png");
  writeFileSync(
    out,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  symlinkSync(out, join(root, "cedar/live/out.png"));
  await put(
    at,
    `import out from "./out.png";\n${seen("blue").replace("<div", "<img src={out} /> && <div")}`,
  );
  // where there's a wall, the film can't have it either
  const { wrong } = await heard();
  assert.match(wrong ?? "out.png", /out\.png/);
  const kept = await fetch(new URL("api/cedar/live/film?project=live", s.url));
  assert.equal(kept.status, 404, "its files aren't the page's to have");
  await lines.cancel();
  // in a space that's as new as can be
  for (const f of ["space.md", "one/brief.md"]) await put(`fir/${f}`, "---\n---\n");
  await put("fir/one/video.tsx", seen("green"));
  const fresh = await fetch(new URL("api/fir/live?project=one", s.url));
  let said = "";
  for await (const part of fresh.body.pipeThrough(new TextDecoderStream()))
    if ((said += part).includes('"there"')) break;
  const [, name] = /"there":"([^"]+)"/.exec(said);
  assert.ok(
    (await fetch(new URL(`api/fir/pieces/${name}`, s.url))).ok,
    "it's where the page looks",
  );
});

test("nothing outside the workspace is read or written, and no other site can ask", async () => {
  symlinkSync(homedir(), join(root, "cedar/way-out"));
  writeFileSync(join(root, "..", "raea-secret"), "x");
  const no = async (says, ...a) => {
    const r = await ask(...a);
    assert.ok(r.status >= 400, `${a[0]} was answered`);
    assert.match(r.is?.error ?? "", says, a[0]);
  };
  await no(/outside/, "files/cedar/..%2f..%2fraea-secret");
  await no(/outside/, "files/cedar/way-out/hosts");
  await no(/outside/, "files/cedar/way-out/x", "x", "PUT");
  await no(/command/, "files/cedar/raea.db", "x", "PUT");
  await no(/outside/, "api/cedar/add", { args: ["/etc/hosts"] });
  await no(/outside/, "api/cedar/render", { project: "may", args: ["s.tsx", "../../../x.mp4"] });
  await no(/outside/, "api/cedar/render", {
    project: "may",
    args: ["s.tsx"],
    out: "../../../x.mp4",
  });
  await no(/outside/, "api/cedar/cut", { project: "../.." });
  await no(/address/, "files/%E0%A4%A");
  await no(/no space/, "api/nowhere/cut", {});
  await no(/no command/, "api/cedar/toString", {});
  await no(/its own page/, "api", undefined, "GET", { origin: "https://elsewhere.example" });
  await no(/its own page/, "api", undefined, "GET", { host: "elsewhere.example" });
  await no(/automation|named/, "api/cedar/use", { project: "may", args: ["../../x"] });
  // an option hidden among the words isn't one
  const hid = await ok("api/cedar/render", { project: "may", args: ["s.tsx", "--prints=x"] });
  assert.equal((await ends(hid.id)).state, "failed");
  rmSync(join(root, "..", "raea-secret"));
});

test("while work is paused, or this month's limit is spent, nothing new starts", async () => {
  const add = () => ok("api/cedar/add", { args: ["clip.mp4"] }),
    state = async (id) => (await ok("api")).jobs.find((j) => j.id === id).state;
  await put("workspace.md", "---\npaused: yes\n---\n");
  const { id } = await add();
  assert.equal(await state(id), "waiting");
  await put("spent.csv", `${new Date().toISOString()},acme,a page,2\n`);
  await put("workspace.md", "---\nlimit: 1\n---\n");
  assert.equal(await state((await add()).id), "waiting");
  await put("workspace.md", "---\nlimit: 3\n---\n");
  assert.equal((await ends(id)).state, "done", "it starts by itself once it may");
});

test("a job whose project has gone away fails, and the server goes on", async () => {
  await put("workspace.md", "---\npaused: yes\n---\n");
  const jobs = [];
  for (const project of ["june", "july"]) {
    await put(`cedar/${project}/brief.md`, "Gone tomorrow.");
    jobs.push((await ok("api/cedar/render", { project, args: ["s.tsx", "o.png"] })).id);
    rmSync(join(root, "cedar", project), { recursive: true });
  }
  symlinkSync(homedir(), join(root, "cedar/july"));
  await put("workspace.md", "---\nname: Oak\n---\n");
  const said = (await Promise.all(jobs.map(ends))).map((j) => `${j.state}: ${j.said}`);
  assert.deepEqual(said, [
    "failed: its folder isn’t there any more",
    "failed: that's outside the workspace",
  ]);
});

test("an identity is made from a link, and only from a real one", async () => {
  await put("workspace.md", "---\npaused: yes\n---\n");
  assert.equal((await ask("api/identities/identity", { link: "nowhere" })).status, 400);
  assert.equal((await ask("api/identities/add", { args: ["x"] })).status, 400);
  assert.equal((await ask("api/identities/identity", { project: "nobody" })).status, 400);
  const job = await ok("api/identities/identity", { link: "birch.com" });
  assert.equal(job.project, "birch");
  assert.equal((await ok("api/identities/identity", { project: "birch" })).id, job.id, "once");
  assert.ok((await ok("api")).identities.some((i) => i.name === "birch"));
  await put("identities/birch/identity.md", "---\narchived: yes\n---\n");
  assert.equal((await ok("api")).identities.find((i) => i.name === "birch").archived, "yes");
});

test("a page that watches a film is told what it's made of", async () => {
  await put("elm/space.md", "---\n---\n");
  await put("elm/bars/brief.md", "---\n---\nOne to watch.");
  await put("elm/bars/logo.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  await put(
    "elm/bars/video.tsx",
    `import { film, Part, useFrame } from "raea"; import logo from "./logo.svg";
const at = (top) => ({ position: "absolute", top });
export default film({ width: 64, height: 64, frames: 40, view: () => { const f = useFrame(); return <>
  <Part frames={20}><div style={at(0)}>{"Typed out".slice(0, 1 + f())}</div></Part>
  <Part from={10} frames={10}><div style={at(9)}><b>Two</b> <span>cups</span></div><img src={logo} style={at(20)} /></Part>
  <Part from={20} frames={20}><div style={at(0)}>{f() * 3} sold</div><div style={{ ...at(9), opacity: f() < 30 ? 0 : 1 }}>Late</div></Part>
  {() => <div style={at(30)} title={f()}>Anew</div>}
</>; } });`,
  );
  const r = await fetch(new URL("api/elm/live?project=bars", s.url));
  let said = "";
  for await (const part of r.body.pipeThrough(new TextDecoderStream()))
    if (/"film":.*\n|"wrong"/.test((said += part))) break;
  const bars = JSON.parse(/data: (\{"film".*)/.exec(said)?.[1] ?? assert.fail(said)).film.bars;
  assert.deepEqual(bars.map((b) => [b.lane, b.name, b.from, b.to]).sort(), [
    ["picture", "logo.svg", 10, 20],
    ["words", "117 sold", 20, 40],
    ["words", "Anew", 0, 40],
    ["words", "Late", 30, 40],
    ["words", "Two cups", 10, 20],
    ["words", "Typed out", 0, 20],
  ]);
});
