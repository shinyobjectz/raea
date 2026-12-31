// The door: who may go into which workspace, as what, and that taking somebody out is the end of it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend } from "./clear.mjs";

const CLI = join(import.meta.dirname, "../../sdk/cli.mjs");
const { root, put } = folder("doors"),
  person = (name, email, role = "") => `---\nname: ${name}\nemail: ${email}\n${role}---\n`;
put("oak/workspace.md", "---\nname: Oak\n---\n");
put("oak/people/ann.md", person("Ann", "ann@oak.example", "role: admin\n"));
put("oak/people/bo.md", person("Bo", "Bo@oak.example"));
put("oak/cedar/space.md", "Sells cedar.");
put("elm/workspace.md", "---\nname: Elm\n---\n");
put("elm/people/cy.md", person("Cy", "cy@elm.example"));

// what WorkOS says of a code: here, whose it is
const known = [];
const workos = Bun.serve({
  port: 0,
  fetch: async (req) => {
    const { code, email } = await req.json();
    if (req.url.endsWith("/users")) return Response.json({ id: known.push(email) });
    return code.includes("@")
      ? Response.json({ user: { email: code, email_verified: !code.startsWith("new") } })
      : Response.json({ code: "invalid_grant" }, { status: 400 });
  },
});
const back = lend({
  WORKOS_API_KEY: "x",
  WORKOS_CLIENT_ID: "y",
  WORKOS_API: `http://localhost:${workos.port}`,
  RAEA_STAFF: "zed@raea.example",
  RAEA_MODELS: process.env.RAEA_MODELS ?? join(process.env.HOME, ".cache/raea/models"),
});
const { serve } = await import("../../sdk/serve.ts"),
  { engineFor } = await import("../../sdk/player/build.ts");
const s = serve(root, { port: 0 });
after(() => {
  s.stop();
  workos.stop(true);
  back();
  clear(root);
});
const get = (path, cookie, o = {}) =>
    fetch(new URL(path, s.url), { redirect: "manual", ...o, headers: { cookie, ...o.headers } }),
  signIn = async (email) => {
    const to = await get("sign-in?to=/@oak/", ""),
      way = to.headers.get("set-cookie").split(";")[0],
      state = new URL(to.headers.get("location")).searchParams.get("state"),
      back = await get(`sign-in?code=${encodeURIComponent(email)}&state=${state}`, way);
    return {
      status: back.status,
      to: back.headers.get("location"),
      cookie: back.headers
        .getSetCookie()
        .find((c) => c.startsWith("raea="))
        ?.split(";")[0],
    };
  };

test("nobody goes in without signing in, and then only where there's a page for them", async () => {
  assert.equal((await get("@oak/api")).status, 401);
  assert.match((await get("@oak/")).headers.get("location"), /^\/sign-in\?to=/);
  assert.equal((await get("@oak/api", "raea=e30.x")).status, 401, "a seal somebody made up");
  // but for the engine itself, which a film's frame asks for as nobody at all
  const { at } = await engineFor(true),
    engine = await get(`${at}start.js`, "", { headers: { origin: "null" } });
  assert.deepEqual([engine.status, engine.headers.get("access-control-allow-origin")], [200, "*"]);
  assert.notEqual((await get(`${at}..%2F..%2Foak%2Fworkspace.md`, "")).status, 200);
  const odd = await get("@%E0%A4%A/for/x/api", "");
  assert.deepEqual([odd.status, await odd.json()], [400, { error: "that isn't an address" }]);
  assert.equal((await signIn("nonsense")).status, 403);
  assert.equal(
    (await signIn("new@oak.example")).status,
    403,
    "an email nobody has shown is theirs",
  );
  const bo = await signIn("bo@oak.example");
  assert.equal(bo.to, "/@oak/");
  const is = await (await get("@oak/api", bo.cookie)).json();
  assert.deepEqual([is.person, is.admin, is.name], ["bo", false, "Oak"], JSON.stringify(is));
  assert.equal((await get("@elm/api", bo.cookie)).status, 404, "it isn't even said to be there");
  assert.deepEqual(
    (await (await get("@oak/api/workspaces", bo.cookie)).json()).map((w) => w.name),
    ["Oak"],
  );
  // a film to draw comes through as it was packed
  put("oak/cedar/ad/brief.md", "---\n---\nOne to watch.");
  put(
    "oak/cedar/ad/video.tsx",
    `import { film } from "raea"; export default film({ width: 96, height: 160, frames: 9, view: () => <div /> });`,
  );
  const watched = await get("@oak/api/cedar/live?project=ad", bo.cookie),
    lines = watched.body.pipeThrough(new TextDecoderStream()).getReader();
  let said = "";
  while (!/"site"|"wrong"/.test(said)) said += (await lines.read()).value;
  const film = await (await get("@oak/api/cedar/live/film?project=ad", bo.cookie)).text();
  assert.equal(JSON.parse(film).engine, `/${at}`, said);
  await lines.cancel();
  const nobody = await signIn("nobody@nowhere.example");
  assert.equal((await get("@oak/", nobody.cookie)).status, 403);
  // saying who you are doesn't make you them
  const liar = await get("@oak/api", bo.cookie, {
    headers: { "x-raea-person": "ann", "x-raea-admin": "yes" },
  });
  assert.equal((await liar.json()).person, "bo");
});

test("only somebody who runs it says who's in it, and somebody taken out is out", async () => {
  const [ann, bo] = await Promise.all(["ann@oak.example", "bo@oak.example"].map(signIn)),
    write = (who, file, body, headers) =>
      get(`@oak/files/${file}`, who.cookie, { method: "PUT", body, headers }).then((r) => r.status);
  assert.equal(
    await write(bo, "people/bo.md", person("Bo", "bo@oak.example", "role: admin\n")),
    400,
  );
  assert.equal(
    await write(bo, "people/bo.md", person("Bo", "Bo@oak.example", " role : admin\n")),
    400,
    "however it's written",
  );
  assert.equal(await write(bo, "people/dee.md", person("Dee", "dee@oak.example")), 400);
  assert.equal(await write(bo, "workspace.md", "---\nlimit: 9000\n---\n"), 400);
  assert.equal(
    await write(bo, "people/bo.md", "---\nname: Bobby\nemail: Bo@oak.example\n---\n"),
    200,
  );
  assert.equal(await write(bo, "cedar/may/brief.md", "One video."), 200);
  assert.equal((await get("@oak/files/.homes/x", ann.cookie)).status, 400);
  assert.equal(await write(ann, "people/dee.md", person("Dee", "dee@oak.example")), 200);
  assert(!known.includes("dee@oak.example"));
  assert.equal((await get("@oak/api", (await signIn("dee@oak.example")).cookie)).status, 200);
  assert.equal(known.filter((e) => e === "dee@oak.example").length, 1, "WorkOS was told of them");
  assert(!known.includes("nobody@nowhere.example"), "and of nobody else");
  put("oak/people/bo.md", person("Bo", "bo@oak.example", "archived: yes\n"));
  assert.equal((await get("@oak/api", bo.cookie)).status, 404, "with the sign-in they still had");
  const elsewhere = { origin: "https://elsewhere.example" };
  assert.equal(await write(ann, "cedar/x.md", "x", elsewhere), 403);
  const out = await get("sign-out", ann.cookie, { method: "POST" });
  assert.match(out.headers.get("set-cookie"), /^raea=;.*Max-Age=0/);
});

test("something big comes in parts, and raea's own people may make a workspace", async () => {
  const { cookie } = await signIn("zed@raea.example"),
    part = (from, text, size = 6) =>
      get("@oak/files/cedar/big.txt", cookie, {
        method: "PUT",
        body: text,
        headers: { "x-raea-part": `${from}/${size}` },
      }).then((r) => r.status);
  assert.deepEqual(
    [await part(0, "abc"), await part(4, "x"), await part(3, "def")],
    [200, 400, 200],
  );
  assert.equal(readFileSync(join(root, "oak/cedar/big.txt"), "utf8"), "abcdef");
  const make = (cookie) =>
    get("@oak/api/workspace", cookie, { method: "POST", body: JSON.stringify({ name: "Ash" }) });
  assert.equal((await make((await signIn("ann@oak.example")).cookie)).status, 403);
  assert.equal((await (await make(cookie)).json()).at, "/@ash/");
  assert.equal((await (await get("@ash/api", cookie)).json()).name, "Ash");
});

test("a door that dies at once leaves none of its servers behind", async () => {
  const { root, put } = folder("dies");
  put("oak/workspace.md", "---\nname: Oak\n---\n");
  const door = spawn(process.execPath, [CLI, "serve", root, "--port", "0"], {
      env: { ...process.env, TMPDIR: root },
      stdio: ["ignore", "pipe", "inherit"],
    }),
    [url] = await once(door.stdout, "data"),
    { status } = await fetch(new URL("@oak/api", `${url}`.trim()), { redirect: "manual" });
  assert(status < 500, `it answers: ${status}`);
  const servers = () =>
    Bun.spawnSync(["pgrep", "-f", `serve ${realpathSync(root)}/oak --socket`])
      .stdout.toString()
      .trim();
  for (let i = 0; i < 100 && !servers(); i++) await Bun.sleep(50);
  assert(servers(), "its workspace has a server");
  door.kill("SIGKILL");
  for (let i = 0; i < 100 && servers(); i++) await Bun.sleep(50);
  const left = servers();
  if (left) process.kill(+left.split("\n")[0]);
  assert.equal(left, "");
  clear(root);
});
