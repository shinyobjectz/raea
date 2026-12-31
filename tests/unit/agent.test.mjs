// What an agent may do when it asks. Whether a real one is held to it is for tests/evals: it costs a real run.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allowed } from "../../sdk/agent.ts";

const run = (command, held) => allowed({ rawInput: { command } }, "/p", held);

test("an agent may run raea, and nothing hidden behind it", () => {
  for (const c of [
    "raea brief",
    "raea keep 1-2 && raea cut | head -20",
    `raea answer 3 'made it; bigger & "x" > y'`,
    `raea answer 3 "a (b); c"`,
    "raea cut 2>&1 | tail -5",
    ["/bin/zsh", "-lc", "raea brief"],
    ["powershell.exe", "-NoProfile", "-Command", "raea brief"],
    "/bin/zsh -lc 'raea check scene.tsx'",
    "/bin/bash -lc 'raea render s.tsx o.mp4 2>&1 | tail -5'",
    `/bin/bash -lc "raea answer 3 'it is made'"`,
    String.raw`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'raea brief'`,
  ])
    assert.ok(run(c), `${c}`);
  for (const c of [
    "rm -rf x",
    "raea cut; rm x",
    "raea cut\nrm x",
    "raea x > /etc/y",
    "raea x $(rm y)",
    "raea x `rm y`",
    "raea x & rm y",
    "raea cut | sh",
    "raea x | grep a /etc/passwd",
    "raea-x",
    // PowerShell runs what's in brackets
    "raea x (rm y)",
    ["powershell.exe", "-Command", "raea x; rm y"],
    `raea "$(rm x)"`,
    `raea "it's" ; rm x ; raea "it's"`,
    `raea "'$(rm x)'"`,
    `raea "'"; rm x; raea "'"`,
    `raea "a\\"; rm x"`,
    "/bin/zsh -lc 'rm x'",
    "/bin/zsh -lc 'raea cut; rm x'",
    "/bin/zsh -lc 'raea cut' ; rm x",
    "/bin/zsh -lc 'raea cut' 'x'; rm 'x'",
    `/bin/zsh -lc "raea $(rm x)"`,
    `/bin/zsh -lc "raea cut\\"; rm x"`,
    "/tmp/zsh -lc 'raea cut'",
    String.raw`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'raea cut; rm x'`,
    String.raw`"C:\\Users\\x\\pwsh.exe" -Command 'raea cut'`,
  ])
    assert.ok(!run(c), `${c}`);
});

test("one whose shell isn't held may look at files in its space, by the plainest commands", () => {
  const looks = (command) => allowed({ rawInput: { command } }, "/w/s/p", false, "/w/s");
  for (const c of [
    "cat brief.md",
    "ls -la",
    "sed -n '1,200p' scene.tsx | head -n 20",
    "cat ../space.md && raea cut",
    `grep -rn "a; b" . | wc -l`,
    "rg -n beats scene.tsx",
    "Get-Content -Raw 'the brief.md'",
  ])
    assert.ok(looks(c), c);
  for (const c of [
    "cat /etc/passwd",
    "cat ~/.ssh/id",
    "cat '~/.ssh/id'",
    "cat ../../t/space.md",
    "cat {brief.md,/etc/passwd}",
    "cat ../../*/space.md",
    "cat x=/etc/passwd",
    "Get-Content env:TOKEN",
    "Get-Content 'env:TOKEN'",
    "grep -f /etc/passwd x",
    "grep a /etc/passwd",
    "rg --pre sh a",
    "sed -n '1e rm x' scene.tsx",
    "sed '1,2p' scene.tsx",
    "sed -i -n 1p scene.tsx",
    "sed -n 1p /etc/passwd",
    "tee brief.md",
    "find . -delete",
  ])
    assert.ok(!looks(c), c);
});

test("one whose shell is held may run anything in it, and only raea render outside it", () => {
  assert.ok(run("ffmpeg -i a.mp4 b.wav; ls", true));
  assert.ok(run("raea render s.tsx o.mp4 --all 2>&1 | tail -3", true));
  for (const c of [
    "raea render s.tsx o.mp4; rm x",
    "raea check s.tsx; rm x",
    `raea ren"der" s.tsx o.mp4; rm x`,
    "raea ren\\der s.tsx; rm x",
  ])
    assert.ok(!run(c, true), c);
});

test("files are the project's own", () => {
  const at = (path) => allowed({ locations: [{ path }] }, "/p");
  assert.ok(at("/p/a.tsx"));
  for (const f of ["/q/a", "/p/../q", "/pp/a"]) assert.ok(!at(f), f);
  assert.ok(!allowed({}, "/p"), "what can't be told is refused");
});

test("it may look at its whole space, and write only in its own folder", () => {
  const top = mkdtempSync(join(tmpdir(), "raea-looks-")),
    space = join(top, "oak"),
    dir = join(space, "may");
  mkdirSync(join(space, "research"), { recursive: true });
  mkdirSync(dir);
  writeFileSync(join(space, "research", "a.jpg"), "");
  writeFileSync(join(top, "secret"), "");
  symlinkSync(join(top, "secret"), join(dir, "link.jpg"));
  symlinkSync(top, join(space, "up"));
  const ask = (kind, file_path, more = {}) =>
    allowed(
      { kind, locations: [{ path: file_path }], rawInput: { file_path, ...more } },
      dir,
      true,
      space,
    );
  assert.ok(ask("read", join(space, "research", "a.jpg")));
  assert.ok(ask("read", join(space, "research", "a.jpg"), { limit: 5 }));
  assert.ok(ask("edit", join(dir, "new", "cut.tsx"), { content: "" }));
  for (const [kind, path, more] of [
    ["edit", join(space, "research", "a.jpg")],
    ["read", join(space, "research", "a.jpg"), { content: "x" }],
    ["read", join(top, "secret")],
    ["read", join(space, "..", "secret")],
    ["read", join(dir, "link.jpg")],
    ["read", join(space, "up", "secret")],
    ["edit", join(dir, "link.jpg"), { content: "" }],
  ])
    assert.ok(!ask(kind, path, more), `${kind} ${path}`);
  rmSync(top, { recursive: true });
});

test("one that says a path its own way is held to the same folders", () => {
  const reads = (path) => allowed({ kind: "read", rawInput: { path } }, "/w/s/p", false, "/w/s"),
    writes = (path) => allowed({ kind: "edit", rawInput: { path, content: "x" } }, "/w/s/p");
  assert.ok(reads("brief.md") && reads("../space.md"));
  assert.ok(!reads("../../other/brief.md") && !reads("/etc/passwd"));
  assert.ok(writes("scene.tsx") && !writes("../space.md") && !writes("/etc/x"));
});
