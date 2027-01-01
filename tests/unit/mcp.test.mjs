// raea for an agent outside it: raea mcp answers as the protocol says, does what raea does, and no more than that.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, test } from "node:test";
import { skill } from "../../sdk/mcp.ts";
import { clear } from "./clear.mjs";

const top = mkdtempSync(join(tmpdir(), "raea-mcp-")),
  root = join(top, "work"),
  film = join(root, "oak", "film");
mkdirSync(film, { recursive: true });
writeFileSync(join(root, "oak", "space.md"), "---\nname: Oak\n---\n");
writeFileSync(join(film, "brief.md"), "---\nname: The film\n---\nSay hello.\n");
writeFileSync(join(top, "secret.txt"), "no");
const cli = join(import.meta.dirname, "../../sdk/cli.mjs"),
  child = spawn(process.execPath, [cli, "mcp", root], {
    env: { ...process.env, RAEA_HOME: join(top, "home") },
    stdio: ["pipe", "pipe", "inherit"],
  }),
  waiting = new Map();
createInterface({ input: child.stdout }).on("line", (l) => {
  const m = JSON.parse(l);
  waiting.get(m.id)(m);
});
let n = 0;
const ask = (method, params) =>
    new Promise((yes) => {
      waiting.set(++n, yes);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
    }),
  call = async (name, args) => (await ask("tools/call", { name, arguments: args })).result,
  run = (folder, ...line) => call("run", { folder, line });
after(() => {
  child.kill();
  clear(top);
});

test("an agent outside raea finds its way, and what it does is under its name", async () => {
  const { result } = await ask("initialize", {
    protocolVersion: "2025-06-18",
    clientInfo: { name: "some-agent" },
  });
  assert.equal(result.serverInfo.name, "raea");
  assert.match(result.instructions, /words/);
  const { tools } = (await ask("tools/list")).result;
  assert.deepEqual(
    tools.map((t) => t.name),
    ["where", "run", "look", "show"],
  );
  for (const t of tools) assert.ok(t.description, `${t.name} says what it does`);
  assert.match((await call("where")).content[0].text, /oak\/film/);
  assert.match((await run("oak/film", "brief")).content[0].text, /Say hello/);
  assert.match((await run("oak/film", "help", "audio")).content[0].text, /sampleBank/);
  assert.match((await run("oak/film", "foley", "--list")).content[0].text, /Ceramic foot/);
  await run("oak/film", "note", "0:01", "bigger here");
  const log = (await run("oak/film", "log", "--json")).content[0].text;
  assert.match(log, /some-agent/);
  assert.equal((await ask("resources/list")).error.code, -32601);
});

test("what a person decides isn't its to do, and it stays in the workspace", async () => {
  for (const [folder, ...line] of [
    ["oak/film", "approve", "r1"],
    ["oak/film", "share"],
    ["oak/film", "note", "0:01", "x", "--person", "ann"],
    ["oak/film", "note", "0:01", "x", "--person=ann"],
    ["oak/film", "work"],
    ["oak/film", "serve"],
    ["oak/film", "made", "../../../secret.txt"],
    ["oak/film", "made", join(top, "secret.txt")],
    ["oak/film", "render", "s.tsx", `-o${join(top, "x.mp4")}`],
    ["oak/film", "render", "s.tsx", "-o../../../x.mp4"],
    ["../", "brief"],
    ["", "brief"],
  ]) {
    const is = await run(folder, ...line);
    assert.ok(is.isError, `${folder} ${line.join(" ")}: ${is.content[0].text}`);
  }
  assert.ok((await call("look", { folder: "oak/film", file: "../../../secret.txt" })).isError);
  assert.ok((await call("show", { folder: "oak/film" })).isError, "no window is open on it");
});

test("how raea is used is put where agents look, and never over somebody's own", () => {
  const home = join(top, "person");
  mkdirSync(home);
  assert.equal(skill(home).length, 3);
  assert.match(readFileSync(join(home, ".claude/skills/raea/SKILL.md"), "utf8"), /name: raea/);
  for (const client of [".claude", ".agents", ".codex"])
    assert.match(readFileSync(join(home, client, "skills/raea/audio.md"), "utf8"), /sampleBank/);
  assert.equal(skill(home).length, 3, "again, for a newer raea");
  const first = join(top, "first", ".codex/skills/raea");
  mkdirSync(first, { recursive: true });
  writeFileSync(join(first, "SKILL.md"), "raea, the Render Anything Engine");
  skill(join(top, "first"));
  assert.match(readFileSync(join(first, "SKILL.md"), "utf8"), /name: raea/);
  assert.match(
    readFileSync(join(top, "first/.raea/skills-before-0.3/.codex/SKILL.md"), "utf8"),
    /Engine/,
    "the old one is kept",
  );
  const own = join(top, "other", ".claude/skills/raea");
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "SKILL.md"), "mine");
  assert.throws(() => skill(join(top, "other")), /already/);
  assert.equal(readFileSync(join(own, "SKILL.md"), "utf8"), "mine");
  assert.ok(!existsSync(join(top, "other", ".agents")));
});
