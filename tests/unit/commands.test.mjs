// What a project hands in, renders from and goes back to stays in the project.
import assert from "node:assert/strict";
import { existsSync, linkSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { command } from "../../sdk/edit/commands.ts";
import { open } from "../../sdk/edit/project.ts";
import { clear, folder } from "./clear.mjs";

const { root, put } = folder("commands"),
  space = join(root, "oak/cedar"),
  may = join(space, "may"),
  june = join(space, "june");
process.env.RAEA_HOME = join(root, "home");
put("oak/workspace.md", "---\nname: Oak\n---\n");
put("oak/cedar/space.md", "---\nname: Cedar\n---\n");
put("oak/cedar/may/brief.md", "---\nname: May\n---\n");
const PIC = "x";
put("oak/cedar/may/inside.png", PIC);
put("oak/cedar/other/inside.png", PIC);
put("outside.png", PIC);
put("outside.txt", "keep");
after(() => clear(root));

test("made only hands in a file in the project", async () => {
  const made = await command("made", ["inside.png"], {}, may);
  assert.equal(made.file, "inside.png");
  const project = open(join(space, "raea.db"), may);
  assert.equal(project.log().find((e) => e.id === made.id).file, "inside.png");
  project.close();
  for (const f of ["../../../outside.png", "../other/inside.png", join(root, "outside.png")])
    await assert.rejects(command("made", [f], {}, may), /outside the project/, f);
  if (process.platform !== "win32") {
    symlinkSync(join(root, "outside.png"), join(may, "link.png"));
    await assert.rejects(command("made", ["link.png"], {}, may), /outside the project/, "a link");
  }
});

test("back restores only files in the project", async () => {
  put("oak/cedar/june/brief.md", "---\nname: June\n---\n");
  writeFileSync(join(june, "scene.txt"), "changed");
  linkSync(join(root, "outside.txt"), join(june, "hard.txt"));
  const unsafe = [
    "../../../outside.txt",
    "x/../scene.txt",
    "../other/inside.png",
    join(june, "scene.txt"),
    "C:/temp/file.txt",
    "..\\other\\file.txt",
    "missing/path.txt",
    "x.txt:alternate",
  ];
  if (process.platform !== "win32") {
    symlinkSync(join(root, "new.txt"), join(june, "dangling.txt"));
    symlinkSync(root, join(june, "link"));
    unsafe.push("dangling.txt", "link/new.txt");
  }
  const p = open(join(space, "raea.db"), june);
  const {
    ids: [id],
  } = await p.edit({ by: "agent", who: "agent" }, () => [
    {
      op: "render",
      file: "out.mp4",
      stamp: "0 0",
      head: 0,
      for: {},
      length: 0,
      files: {
        "scene.txt": "as it was",
        "hard.txt": "replaced",
        "empty.txt": "",
        ...Object.fromEntries(unsafe.map((f) => [f, "overwritten"])),
      },
      pictures: [],
      parts: [],
    },
  ]);
  assert.deepEqual(Object.keys(p.kept([join(june, "scene.txt"), join(root, "outside.txt")])), [
    "scene.txt",
  ]);
  assert.deepEqual(p.kept(["scene.txt", "../other/inside.png"]), { "scene.txt": "changed" });
  p.close();
  const back = await command("back", [`r${id}`], {}, june);
  assert.deepEqual(back.files.sort(), ["empty.txt", "hard.txt", "scene.txt"]);
  assert.deepEqual(back.skipped.sort(), unsafe.sort());
  assert.equal(existsSync(join(root, "new.txt")), false);
  assert.equal(readFileSync(join(june, "hard.txt"), "utf8"), "replaced");
  assert.equal(readFileSync(join(june, "scene.txt"), "utf8"), "as it was");
  assert.equal(readFileSync(join(root, "outside.txt"), "utf8"), "keep");
});

test("serve refuses made outside the project", async () => {
  const { serve } = await import("../../sdk/serve.ts");
  const s = serve(root, { port: 0, person: "ann" });
  try {
    const made = async (args) => {
      const r = await fetch(new URL("@oak/api/cedar/made", s.url), {
        method: "POST",
        body: JSON.stringify({ project: "may", args }),
      });
      return { status: r.status, body: await r.json() };
    };
    const bad = await made(["../../../outside.png"]);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /outside the workspace/);
    const good = await made(["inside.png"]);
    assert.equal(good.status, 200, JSON.stringify(good.body));
  } finally {
    s.stop();
  }
});
