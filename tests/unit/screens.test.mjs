// Applications: only raea's own people make them and put them live, a workspace's people see the live one, and nobody else sees any.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("screens"),
  desk = folder("kit"),
  person = (email, more = "") => `---\nname: ${email.split("@")[0]}\nemail: ${email}\n${more}---\n`;
for (const w of ["oak", "elm"]) put(`${w}/workspace.md`, `---\nname: ${w}\nlogo: logo.png\n---\n`);
put("oak/people/ann.md", person("ann@oak.example", "role: admin\n"));
put("oak/people/di.md", person("di@oak.example", "role: client\nspaces: [cedar]\n"));
put("oak/people/bo.md", person("bo@oak.example"));
put("oak/logo.png", "LOGO");
put("elm/people/cy.md", person("cy@elm.example", "role: admin\n"));
let who = "zed@raea.example";
const workos = Bun.serve({
  port: 0,
  async fetch(req) {
    const b = await req.json();
    if (req.url.endsWith("/users")) return Response.json({ id: 1 });
    if (req.url.endsWith("/device"))
      return Response.json({
        device_code: "d",
        user_code: "AB",
        interval: 0.05,
        verification_uri_complete: "http://x.example",
      });
    return Response.json({ user: { email: b.device_code ? who : b.code, email_verified: true } });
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
  s = serve(root, { port: 0 });
after(() => {
  s.stop();
  workos.stop(true);
  back();
  clear(root, desk.root);
});
const get = (path, cookie = "", o = {}) =>
    fetch(new URL(path, s.url), { redirect: "manual", ...o, headers: { cookie, ...o.headers } }),
  signIn = async (email) => {
    const to = await get("sign-in"),
      state = new URL(to.headers.get("location")).searchParams.get("state"),
      r = await get(
        `sign-in?code=${email}&state=${state}`,
        to.headers.get("set-cookie").split(";")[0],
      );
    return r.headers
      .getSetCookie()
      .find((c) => c.startsWith("raea="))
      .split(";")[0];
  },
  tell = (cookie, body, headers) =>
    get("admin/api", cookie, { method: "POST", body: JSON.stringify(body), headers }),
  page = "<!doctype html><title>SHOTS</title>",
  shots = { of: "oak", id: "shots" };
const [zed, ann, di, cy, bo] = await Promise.all(
  ["zed@raea.example", "ann@oak.example", "di@oak.example", "cy@elm.example", "bo@oak.example"].map(
    signIn,
  ),
);

test("only raea's own people make one, and nobody sees it until it's live", async () => {
  for (const [c, status] of [
    ["", 401],
    [ann, 403],
    [di, 403],
    [cy, 403],
  ]) {
    assert.equal((await get("admin/api", c)).status, status);
    for (const ask of [
      { do: "put", ...shots, page },
      { do: "live", ...shots, n: 1 },
      { do: "remove", ...shots },
    ])
      assert.equal((await tell(c, ask)).status, status);
  }
  // another site, or an application itself, which has no address of its own
  for (const origin of ["https://x.example", "null"])
    assert.equal((await tell(zed, { do: "put", ...shots, page }, { origin })).status, 403);
  assert.equal(
    (await tell(zed, { do: "put", ...shots, page, title: "Shot list", says: "One" })).status,
    200,
  );
  const list = async (c, w = "oak") => (await get(`@${w}/api/screens`, c)).json();
  assert.deepEqual(
    [(await list(ann)).of, (await list(ann)).runs, (await list(zed)).runs],
    [[], false, true],
  );
  assert.equal((await get("@oak/screens/shots", ann)).status, 404);
  assert.equal(
    (await get("@oak/screens/shots/1", ann)).status,
    404,
    "one that's only being looked at",
  );
  assert.equal((await get("@oak/screens/shots/1", zed)).status, 200);

  assert.equal((await tell(zed, { do: "live", ...shots, n: 2 })).status, 400, "no such version");
  await tell(zed, { do: "live", ...shots, n: 1 });
  assert.deepEqual((await list(ann)).of, [
    { id: "shots", title: "Shot list", icon: "layers", live: 1, edits: false },
  ]);
  const seen = await get("@oak/screens/shots", ann);
  assert.match(await seen.text(), /SHOTS/);
  assert.match(seen.headers.get("content-security-policy"), /^sandbox (?!.*allow-same-origin)/);
  for (const [c, w] of [
    [di, "oak"],
    [cy, "oak"],
    ["", "oak"],
    [cy, "elm"],
  ])
    assert.notEqual((await get(`@${w}/screens/shots`, c)).status, 200);
  assert.deepEqual((await list(di)).of, []);
  assert.deepEqual((await list(cy, "elm")).of, []);
});

test("a name can't lead anywhere else, and what's live isn't deleted from under anybody", async () => {
  for (const id of ["..", "../../oak", "A", "a/b", ""])
    assert.equal((await tell(zed, { do: "put", of: "oak", id, page })).status, 400, id);
  for (const of of ["..", "", "none", ".door"])
    assert.equal((await tell(zed, { do: "put", of, id: "x", page })).status, 400, of);
  assert.equal((await tell(zed, { do: "put", ...shots, page: "words" })).status, 400);
  assert.equal((await tell(zed, { do: "remove", ...shots })).status, 400);
  await tell(zed, { do: "live", ...shots, n: 0 });
  assert.equal((await get("@oak/screens/shots", ann)).status, 404);
  assert.equal((await tell(zed, { do: "remove", ...shots })).status, 200);
});

test("who may open one, and who may change it", async () => {
  const plan = { of: "oak", id: "plan" },
    sees = async (c) => (await get("@oak/screens/plan", c)).status === 200,
    allow = (some, people, c = zed) => tell(c, { do: "allow", ...plan, some, people });
  await tell(zed, { do: "put", ...plan, page });
  await tell(zed, { do: "live", ...plan, n: 1 });
  assert.deepEqual([await sees(ann), await sees(bo), await sees(di)], [true, true, false]);
  // only who's named, a client among them, and not even who runs the workspace otherwise
  assert.equal((await allow(true, { di: "open" })).status, 200);
  assert.deepEqual(
    [await sees(ann), await sees(bo), await sees(di), await sees(cy)],
    [false, false, true, false],
  );
  assert.equal((await get("@oak/screens/plan/1", di)).status, 404);
  // and sees whose it is, with nothing else of the workspace
  assert.equal((await get("@oak/files/logo.png", di)).status, 200);
  for (const f of ["workspace.md", "people/ann.md", "people", "..%2Felm%2Flogo.png", ""])
    assert.notEqual((await get(`@oak/files/${f}`, di)).status, 200, f);
  for (const people of [
    { nobody: "open" },
    { bo: "own" },
    { __proto__: null, constructor: "open" },
  ])
    assert.equal((await allow(true, people)).status, 400);
  // whoever changes it puts versions of that one there and live, and does nothing else
  await tell(zed, { do: "put", ...shots, page });
  await allow(false, { bo: "edit", di: "edit" });
  assert.equal((await tell(bo, { do: "put", ...plan, page })).status, 200);
  assert.equal((await get("@oak/screens/plan/2", bo)).status, 200);
  assert.equal((await get("@oak/screens/plan/2", ann)).status, 404);
  assert.equal((await tell(bo, { do: "live", ...plan, n: 2 })).status, 200);
  for (const ask of [
    { do: "put", ...shots, page },
    { do: "put", of: "oak", id: "new", page },
    { do: "put", of: "elm", id: "plan", page },
    { do: "remove", ...plan },
    { do: "allow", ...plan, some: false, people: { bo: "edit" } },
  ])
    assert.equal((await tell(bo, ask)).status, 403, JSON.stringify(ask));
  const his = await (await get("admin/api", bo)).json();
  assert.deepEqual(
    his.map((w) => [w.of, w.screens.map((s) => s.id), w.people]),
    [["oak", ["plan"], []]],
  );
  assert.equal((await tell(di, { do: "put", ...plan, page })).status, 403, "a client never does");
  await allow(false, {});
  assert.equal((await tell(bo, { do: "put", ...plan, page })).status, 403, "once it's taken back");
  await tell(zed, { do: "live", ...plan, n: 0 });
  await tell(zed, { do: "remove", ...plan });
  await tell(zed, { do: "remove", ...shots });
});

test("an agent does all of it with the kit", async () => {
  const kit = join(import.meta.dir, "../../clouds/part.mjs"),
    part = async (...a) => {
      const p = Bun.spawn([process.execPath, kit, ...a], {
        env: {
          ...process.env,
          RAEA_APP: s.url.replace(/\/$/, ""),
          RAEA_HOME: join(desk.root, "home"),
          RAEA_NO_BROWSER: "1",
        },
        stderr: "pipe",
      });
      return `${await new Response(p.stdout).text()}${await new Response(p.stderr).text()}`;
    },
    dir = join(desk.root, "oak/screens/plan");
  assert.match(await part("screen", dir), /is ready/);
  assert.match(
    await part("put", dir, "The", "first"),
    /version 1 of New application is ready.*@oak\/#\/~screen\/plan\/1/s,
  );
  assert.match(await part("live", dir, "1"), /everybody in oak has version 1/);
  assert.match(
    await part("who"),
    /oak \(oak\)\n {2}plan: New application, version 1 is live, newest is 1: The first/,
  );
  const text = await (await get("@oak/screens/plan", ann)).text();
  assert.match(text, /<style>/);
  assert.doesNotMatch(text, /src="main\.ts"/, "all of it is in the page");
  assert.match(await part("live", dir, "0"), /is down/);
  assert.match(await part("screen", join(desk.root, "plan")), /goes in the screens folder/);
  assert.ok(!existsSync(join(desk.root, "plan")));
  // and somebody who isn't raea's own can't, whoever they run
  who = "ann@oak.example";
  clear(join(desk.root, "home"));
  assert.match(await part("put", dir), /whoever looks after raea/);
  const how = await (await get("agents.md")).text();
  assert.ok(how.includes(`${new URL(s.url).origin}`) && !/\bAPP\b/.test(how));
});
