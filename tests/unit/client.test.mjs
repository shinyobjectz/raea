// Somebody at a client, signed in: they have what they were sent in their own spaces, and every other way in is shut. Whatever
// isn't theirs here says SECRET, so it shows wherever it gets out.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("clients"),
  PIC = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
  KIM = "---\nname: Kim\nemail: kim@cedar.example\nrole: client\nspaces: [cedar, birch]\n---\n";
put("oak/workspace.md", "---\nname: Oak\n---\nSECRET\n");
put("oak/people/ann.md", "---\nname: Ann\nemail: ann@oak.example\nrole: admin\n---\nSECRET\n");
put("oak/people/kim.md", KIM);
put("oak/people/lee.md", "---\nname: Lee\nemail: lee@x.example\nrole: Client\n---\n");
put("oak/skills/voice.md", "SECRET\n");
put("oak/workflow/products/still.md", "---\nname: SECRET\npath: []\n---\n");
for (const [space, projects] of [
  ["cedar", ["may", "june"]],
  ["birch", ["fall"]],
  ["pine", ["may"]],
]) {
  put(`oak/${space}/space.md`, `---\nname: ${space === "pine" ? "SECRET" : space}\n---\nSECRET\n`);
  put(`oak/${space}/material/plan.md`, "SECRET\n");
  for (const p of projects) {
    const mine = space !== "pine" && p !== "june";
    put(`oak/${space}/${p}/brief.md`, `---\nname: ${mine ? p : "SECRET"}\n---\nSECRET\n`);
    put(`oak/${space}/${p}/one.png`, PIC);
    put(`oak/${space}/${p}/SECRET.png`, PIC);
  }
}
const workos = Bun.serve({
  port: 0,
  fetch: async (req) => {
    const { code, email } = await req.json();
    return req.url.endsWith("/users")
      ? Response.json({ id: email })
      : Response.json({ user: { email: code, email_verified: true } });
  },
});
const back = lend({
  WORKOS_API_KEY: "x",
  WORKOS_CLIENT_ID: "y",
  WORKOS_API: `http://localhost:${workos.port}`,
  RAEA_MODELS: process.env.RAEA_MODELS ?? join(process.env.HOME, ".cache/raea/models"),
});
const { serve } = await import("../../sdk/serve.ts"),
  { command } = await import("../../sdk/edit/commands.ts");
process.env.RAEA_AT = "https://raea.example/@oak/";
const made = {};
for (const at of ["cedar/may", "cedar/june", "birch/fall", "pine/may"]) {
  const dir = join(root, "oak", at);
  made[at] = await command("made", ["one.png"], {}, dir);
  await command("note", ["0:00", "SECRET"], { person: "ann" }, dir);
  // june is theirs, and hasn't been sent
  if (at !== "cedar/june") await command("share", [], { person: "ann" }, dir);
  await command("made", ["SECRET.png"], {}, dir);
}
delete process.env.RAEA_AT;
const s = serve(root, { port: 0 });
after(() => {
  s.stop();
  workos.stop(true);
  back();
  clear(root);
});
const signIn = async (email) => {
    const to = await fetch(new URL("sign-in?to=/@oak/", s.url), { redirect: "manual" }),
      way = to.headers.get("set-cookie").split(";")[0],
      state = new URL(to.headers.get("location")).searchParams.get("state"),
      is = await fetch(new URL(`sign-in?code=${encodeURIComponent(email)}&state=${state}`, s.url), {
        redirect: "manual",
        headers: { cookie: way },
      });
    return is.headers
      .getSetCookie()
      .find((c) => c.startsWith("raea="))
      .split(";")[0];
  },
  as = async (cookie, path, body, method = body ? "POST" : "GET") => {
    const r = await fetch(new URL(`@oak/${path}`, s.url), {
      method,
      headers: { cookie, "x-raea-admin": "yes", "x-raea-person": "ann" },
      ...(body && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const text = await r.text();
    let is = text;
    try {
      is = JSON.parse(text);
    } catch {}
    return { status: r.status, is, text };
  };
const kim = await signIn("kim@cedar.example");

test("they have what they were sent in each of their spaces, and say what they think of it", async () => {
  const { is, text } = await as(kim, "api");
  assert.deepEqual(
    is.spaces.map((x) => [x.name, x.projects.map((p) => p.name)]),
    [
      ["birch", ["fall"]],
      ["cedar", ["may"]],
    ],
  );
  assert.ok(is.guest && is.signed && !is.admin && is.person === "client:Kim");
  assert.ok(!text.includes("SECRET"), text);
  const { is: videos } = await as(kim, "api/cedar/videos", { project: "may" });
  assert.deepEqual(
    videos.flatMap((v) => v.versions.map((x) => x.file)),
    ["one.png"],
  );
  assert.equal((await as(kim, "files/cedar/may/one.png")).status, 200);
  const on = `r${videos[0].versions[0].id}`;
  assert.equal(
    (await as(kim, "api/cedar/note", { project: "may", args: ["0:00", "Bluer"], on })).status,
    200,
  );
  const { notes } = await command("note", [], {}, join(root, "oak/cedar/may"));
  assert.equal(notes.find((n) => n.text === "Bluer").who, "client:Kim");
  assert.equal((await as(kim, "api/cedar/approve", { project: "may", args: [on] })).status, 200);
});

test("and nothing else, whatever they ask for", async () => {
  const files = [
      "workspace.md",
      "people/ann.md",
      "people/kim.md",
      "skills/voice.md",
      "workflow/products/still.md",
      "jobs.db",
      "cedar",
      "cedar/space.md",
      "cedar/raea.db",
      "cedar/material/plan.md",
      "cedar/may",
      "cedar/may/brief.md",
      "cedar/may/SECRET.png",
      "cedar/june/one.png",
      "cedar/may/..%2Fjune%2Fone.png",
      "cedar/may/..%2F..%2Fpine%2Fmay%2Fone.png",
      "pine/may/one.png",
      "pine/space.md",
    ],
    commands = readFileSync(join(import.meta.dirname, "../../sdk/edit/commands.ts"), "utf8")
      .match(/^ {2}[a-z]+: \[$/gm)
      .map((l) => l.trim().split(":")[0]),
    may = ["videos", "note", "learn", "log", "stage", "undo", "approve"];
  assert.ok(commands.length > 20);
  for (const f of files) {
    const { status, text } = await as(kim, `files/${f}`);
    assert.ok(status >= 400 && !text.includes("SECRET"), `${f} ${status} ${text.slice(0, 80)}`);
    assert.ok((await as(kim, `files/${f}`, "SECRET", "PUT")).status >= 400, `writes ${f}`);
  }
  for (const [space, project] of [
    ["pine", "may"],
    ["cedar", "june"],
    ["cedar", undefined],
    ["cedar", "../pine/may"],
    ["cedar", "SECRET"],
  ])
    for (const c of [...commands, "new", "ideate", "send", "render"]) {
      const { status, text } = await as(kim, `api/${space}/${c}`, { project, args: [] });
      assert.ok(status >= 400 && !text.includes("SECRET"), `${c} on ${space}/${project} ${status}`);
    }
  for (const c of [...commands, "new", "ideate", "send"].filter((c) => !may.includes(c))) {
    const { status } = await as(kim, `api/cedar/${c}`, { project: "may", args: [] });
    assert.equal(status, 404, c);
  }
  for (const [path, body] of [
    ["api/own", undefined],
    ["api/own", { at: "x", name: "x", value: true }],
    ["api/phone/see", {}],
    ["api/apps/connect", { app: "slack" }],
    ["api/apps/look", { link: "https://example.com" }],
    ["api/signin/claude", {}],
    ["api/stop/1", {}],
    ["api/show", { at: "pine" }],
    ["api/workspace", { name: "mine" }],
    ["api/pine/live/film?project=may", undefined],
    ["api/cedar/live/film?project=june", undefined],
    [`api/cedar/pieces/${"0".repeat(32)}.mp4`, undefined],
  ])
    assert.ok((await as(kim, path, body)).status >= 400, path);
  // what was said to a video of theirs isn't for them either
  const said = await as(kim, "api/cedar/note", { project: "may" });
  assert.ok(!said.text.includes("SECRET"), said.text);
  assert.equal(readFileSync(join(root, "oak/people/kim.md"), "utf8"), KIM);
  assert.ok(!existsSync(join(root, "mine")));
});

test("one with no space sees none, and it ends when a space is taken away or they are", async () => {
  const lee = await signIn("lee@x.example");
  assert.deepEqual((await as(lee, "api")).is.spaces, []);
  assert.ok((await as(lee, "files/cedar/may/one.png")).status >= 400);
  put("oak/people/kim.md", KIM.replace("cedar, birch", "birch"));
  assert.equal((await as(kim, "files/cedar/may/one.png")).status, 404);
  assert.equal((await as(kim, "files/birch/fall/one.png")).status, 200);
  put("oak/people/kim.md", KIM.replace("role:", "archived: yes\nrole:"));
  assert.ok((await as(kim, "api")).status >= 400);
});
