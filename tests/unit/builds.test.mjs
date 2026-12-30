// Somebody who builds a client's part: they sign in from a terminal, git has a key to that client's code each time, and it's no way in to
// anything else. Taking them out is the end of it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("builds"),
  desk = folder("desk"),
  person = (name, more = "") => `---\nname: ${name}\nemail: ${name}@oak.example\n${more}---\n`;
for (const w of ["oak", "elm"]) put(`${w}/workspace.md`, `---\nname: ${w}\n---\n`);
put("oak/people/ann.md", person("ann", "role: admin\n"));
put("oak/people/bo.md", person("bo", "builds: yes\n"));
put("oak/people/cy.md", person("cy"));
put("oak/people/di.md", person("di", "builds: yes\nrole: Client\nspaces: [cedar]\n"));

const run = (line, o = {}) =>
  new Promise((done) => {
    const c = spawn(line[0], line.slice(1), {
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", ...o },
    });
    let out = "";
    for (const s of [c.stdout, c.stderr]) s.on("data", (d) => (out += d));
    c.on("close", (code) => done({ code, out }));
  });
// where the code is, which wants a key it was told of
const repos = join(desk.root, "repos"),
  seed = join(desk.root, "seed"),
  git = (...a) =>
    run(["git", "-C", seed, "-c", "user.name=t", "-c", "user.email=t@oak.example", ...a]);
desk.put("seed/AGENTS.md", "Oak's own.\n");
await git("init", "-q", "-b", "main");
await git("add", "-A");
await git("commit", "-qm", "one");
await run(["git", "clone", "-q", "--bare", seed, join(repos, "oak.git")]);
await run(["git", "-C", join(repos, "oak.git"), "config", "http.receivepack", "true"]);
let made = 0;
const kept = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const [, sent = ""] = /^Basic (.*)$/.exec(req.headers.get("authorization") ?? "") ?? [],
      n = +(/^x:art_(\d+)$/.exec(atob(sent))?.[1] ?? 0);
    if (n < 1 || n > made)
      return new Response("", { status: 401, headers: { "www-authenticate": 'Basic realm="g"' } });
    const p = Bun.spawn(["git", "http-backend"], {
      stdin: new Uint8Array(await req.arrayBuffer()),
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: repos,
        GIT_HTTP_EXPORT_ALL: "1",
        REMOTE_USER: "x",
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers.get("content-type") ?? "",
        HTTP_CONTENT_ENCODING: req.headers.get("content-encoding") ?? "",
      },
    });
    const all = Buffer.from(await new Response(p.stdout).arrayBuffer()),
      cut = all.indexOf("\r\n\r\n"),
      heads = all
        .subarray(0, cut)
        .toString()
        .split("\r\n")
        .map((h) => h.split(/: (.*)/).slice(0, 2)),
      status = heads.find(([k]) => k === "Status")?.[1];
    return new Response(all.subarray(cut + 4), {
      status: status ? +status.slice(0, 3) : 200,
      headers: heads.filter(([k]) => k !== "Status"),
    });
  },
});
const asked = [];
const code = Bun.serve({
  port: 0,
  async fetch(req) {
    asked.push([req.headers.get("authorization"), (await req.json()).of]);
    return Response.json({ remote: `${kept.url}oak.git`, key: `art_${++made}?expires=9` });
  },
});
// who says yes in the browser, once they've been asked twice
let who = "bo",
  tries = 0;
const workos = Bun.serve({
  port: 0,
  async fetch(req) {
    const b = await req.json();
    if (req.url.endsWith("/users")) return Response.json({ id: 1 });
    if (req.url.endsWith("/device"))
      return Response.json({
        device_code: "d",
        user_code: "AB-CD",
        verification_uri_complete: "http://x.example/AB-CD",
        interval: 0.05,
      });
    if (b.device_code !== "d") return Response.json({ error: "expired_token" }, { status: 400 });
    return tries++ % 2
      ? Response.json({ user: { email: `${who}@oak.example`, email_verified: true } })
      : Response.json({ error: "authorization_pending" }, { status: 400 });
  },
});
const back = lend({
  WORKOS_API_KEY: "x",
  WORKOS_CLIENT_ID: "y",
  WORKOS_API: `http://localhost:${workos.port}`,
  RAEA_CODE: `${code.url}`,
  RAEA_CODE_KEY: "k",
  RAEA_MODELS: process.env.RAEA_MODELS ?? join(process.env.HOME, ".cache/raea/models"),
});
const { serve } = await import("../../sdk/serve.ts"),
  s = serve(root, { port: 0 });
after(() => {
  s.stop();
  for (const x of [kept, code, workos]) x.stop(true);
  back();
  clear(root, desk.root);
});
const post = async (path, body = {}, headers = {}) => {
    const r = await fetch(new URL(path, s.url), {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: r.status, is: await r.json() };
  },
  handOf = async (name) => {
    who = name;
    tries = 1;
    return (await post("sign-in/code", { code: "d" })).is.hand;
  },
  bearer = (hand) => ({ authorization: `Bearer ${hand}` }),
  home = join(desk.root, "home"),
  part = (...a) =>
    run([process.execPath, join(import.meta.dir, "../../clouds/part.mjs"), ...a], {
      RAEA_APP: s.url.replace(/\/$/, ""),
      RAEA_HOME: home,
      RAEA_NO_BROWSER: "1",
    });

test("only somebody who builds for a workspace has a key to its code", async () => {
  assert.equal((await post("@oak/code")).status, 401);
  assert.equal((await post("@oak/code", {}, bearer("e30.x"))).status, 401, "one made up");
  assert.equal((await post("sign-in/code", { code: "other" })).status, 403);
  for (const [name, status] of [
    ["ann", 200],
    ["bo", 200],
    ["cy", 403],
    ["di", 403],
    ["nobody", 403],
  ])
    assert.equal((await post("@oak/code", {}, bearer(await handOf(name)))).status, status, name);
  assert.equal((await post("@elm/code", {}, bearer(await handOf("bo")))).status, 403, "another's");
  assert.deepEqual([...new Set(asked.map(String))], ["Bearer k,oak"]);
});

test("what a terminal has is no way in to raea, and a way in is no key", async () => {
  const hand = await handOf("ann");
  for (const headers of [bearer(hand), { cookie: `raea=${hand}` }])
    assert.equal((await fetch(new URL("@oak/api", s.url), { headers })).status, 401);
  const to = await fetch(new URL("sign-in", s.url), { redirect: "manual" }),
    way = to.headers.get("set-cookie").split(";")[0].replace("raea-way=", "");
  assert.equal((await post("@oak/code", {}, bearer(way))).status, 401);
});

test("part get, a push with a new key each time, and an end to it", async () => {
  who = "bo";
  tries = 0;
  const at = join(desk.root, "oak"),
    got = await part("get", "oak", at);
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, /AB-CD/);
  assert.equal(readFileSync(join(at, "AGENTS.md"), "utf8").trim(), "Oak's own.");
  const config = readFileSync(join(at, ".git/config"), "utf8");
  assert.doesNotMatch(config, /art_/, "no key is written down");
  if (process.platform !== "win32")
    assert.equal(statSync(join(home, "builds.json")).mode & 0o777, 0o600);
  const before = made,
    push = () =>
      run(["git", "-C", at, "push", "-q", "origin", "main"], {
        RAEA_HOME: home,
        GIT_TERMINAL_PROMPT: "0",
      });
  await run([
    "git",
    "-C",
    at,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@oak.example",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "two",
  ]);
  const pushed = await push();
  assert.equal(pushed.code, 0, pushed.out);
  assert.ok(made > before);
  // another server is never shown it
  const other = await run([
    "git",
    "-C",
    at,
    "config",
    "--get-urlmatch",
    "credential.helper",
    "https://github.com",
  ]);
  assert.doesNotMatch(other.out, /part\.mjs/);
  assert.notEqual((await part("get", "oak", at)).code, 0, "over what's there");
  assert.notEqual((await part("get", "elm", join(desk.root, "elm"))).code, 0);
  assert.ok(!existsSync(join(desk.root, "elm")));
  put("oak/people/bo.md", person("bo"));
  await run([
    "git",
    "-C",
    at,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@oak.example",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "three",
  ]);
  const after = await push();
  assert.notEqual(after.code, 0);
  assert.match(after.out, /don't build for oak/);
});
