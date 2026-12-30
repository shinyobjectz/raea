// The routine for a client's part: made from nothing and in a workspace that's there, refused when it isn't right, and tried on
// a copy of live data. `bun routine.test.mjs`
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dev, make } from "./part.mjs";
import { assemble } from "./parts.mjs";

const at = mkdtempSync(join(tmpdir(), "routine-")),
  dir = join(at, "harbour"),
  swap = (file, a, b, to = dir) => {
    const s = readFileSync(join(to, file), "utf8");
    assert.ok(s.includes(a), `${file} has ${a}`);
    writeFileSync(join(to, file), s.replace(a, b));
  };
let it;
try {
  // a workspace that's there keeps what it has
  mkdirSync(join(dir, "workflow/products"), { recursive: true });
  writeFileSync(join(dir, "workspace.md"), "# Harbour\n");
  writeFileSync(join(dir, "workflow/products/ugc.md"), "---\npath: [film]\n---\n# UGC\n");
  make(dir);
  assert.equal(readFileSync(join(dir, "workspace.md"), "utf8"), "# Harbour\n");
  assert.ok(existsSync(join(dir, "convex/schema.ts")) && existsSync(join(dir, ".gitignore")));

  // nobody's code is anybody else's
  const reads = join(dir, "convex/x.ts");
  for (const [code, why] of [
    [`export * from "../../oak/settings.js";`, /brings in \.\.\/\.\.\/oak/],
    [`export const x = () => import("../../../convex/part.ts");`, /brings in/],
    [`import { readFileSync } from "node:fs"; export const x = readFileSync;`, /brings in node:fs/],
  ]) {
    writeFileSync(reads, code);
    assert.throws(() => assemble(join(at, "no"), { harbour: dir }), why);
  }
  rmSync(reads);

  // raea with the part in it, on this computer, and what's saved is there without starting again
  cpSync(join(import.meta.dir, "example/convex"), join(dir, "convex"), { recursive: true });
  it = await dev(dir, 0);
  const own = new URL("api/own", it.url),
    title = async () => (await (await fetch(own)).json()).settings[0].title;
  assert.equal(await title(), "Android");
  const r = await fetch(own, {
    method: "POST",
    body: JSON.stringify({ at: "emulator", name: "Android version", value: "14" }),
  });
  assert.ok(r.ok);
  swap("convex/settings.ts", `title: "Android"`, `title: "Phone"`);
  const t = performance.now();
  let took;
  for (let i = 0; i < 300 && !took; i++) {
    if ((await title()) === "Phone") took = performance.now() - t;
    else await Bun.sleep(50);
  }
  assert.ok(took, "what's saved is there");
  const backup = join(at, "backup.zip");
  it.convex("export", "--path", backup);
  it.stop();
  it = undefined;

  // whether it can go live, tried four ways at once: as it is, with what's wrong said, and on the live data
  const tried = async (n, change, ...more) => {
    const to = join(at, n, "harbour");
    cpSync(dir, to, { recursive: true, filter: (f) => !/\.data|node_modules|_generated/.test(f) });
    change?.((file, a, b) => swap(file, a, b, to), to);
    const p = Bun.spawn(["bun", join(import.meta.dir, "part.mjs"), "check", to, ...more], {
      stdout: "pipe",
      stderr: "pipe",
    });
    return [await p.exited, `${await p.stdout.text()}${await p.stderr.text()}`];
  };
  const right = (_, to) => writeFileSync(join(to, "workflow/products/ugc.md"), "# UGC\n"),
    // a field that has to be there, and isn't in what's live
    needs = (swap, to) => {
      right(swap, to);
      swap("convex/schema.ts", "is: v.union(", "by: v.string(), is: v.union(");
      swap("convex/settings.ts", "{ name, is: value }", `{ name, is: value, by: "x" }`);
    };
  const [wrong, fine, fresh, no] = await Promise.all([
    tried("wrong", (swap) => swap("convex/settings.ts", `icon: "phone"`, `icon: "robot"`)),
    tried("fine", right, "--data", backup),
    tried("fresh", needs),
    tried("no", needs, "--data", backup),
  ]);
  assert.deepEqual(wrong, [
    1,
    "settings, emulator: raea has no icon robot\nworkflow, ugc: there's no step film\n",
  ]);
  assert.equal(fine[0], 0, fine[1]);
  assert.match(fine[1], /the live data fits/);
  assert.equal(fresh[0], 0, fresh[1]);
  assert.equal(no[0], 1);
  assert.match(no[1], /by/);
  console.log(`all of it holds; what's saved is in the app after ${(took / 1000).toFixed(1)} s`);
  if (process.argv[2]) console.log(no[1]);
} finally {
  it?.stop();
  rmSync(at, { recursive: true, force: true });
}
process.exit(process.exitCode ?? 0);
