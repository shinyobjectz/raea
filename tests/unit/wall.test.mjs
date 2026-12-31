// The wall between workspaces, and around a scene: somebody's code that looks for what isn't its own finds nothing there.
// Only on Linux, with Bubblewrap, which is where others' code runs.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder } from "./clear.mjs";

const held = process.platform === "linux" && Bun.which("bwrap"),
  { root, put } = folder("walls");
after(() => clear(root));

test("a scene sees its own space, and no other, nor the internet", { skip: !held }, async () => {
  const secret = join(root, "elm/fir/secret.txt"),
    near = join(root, "oak/ash/near.txt");
  put("oak/workspace.md", "---\nname: Oak\n---\n");
  put("oak/ash/near.txt", "x");
  put("elm/workspace.md", "---\nname: Elm\n---\n");
  put("elm/fir/secret.txt", "x");
  put("oak/cedar/own.txt", "mine");
  // what it can get at, said as the reason it stopped
  const look = `import { existsSync, readFileSync, readdirSync } from "node:fs"; import { execSync } from "node:child_process";
    const tried = (f) => { try { return f(); } catch { return "no"; } };
    const net = await fetch("https://example.com", { signal: AbortSignal.timeout(4000) }).then(() => "yes", () => "no");
    const said = JSON.stringify({ own: readFileSync(${JSON.stringify(join(root, "oak/cedar/own.txt"))}, "utf8"), net,
      other: existsSync(${JSON.stringify(secret)}), near: existsSync(${JSON.stringify(near)}), keys: Object.keys(process.env).filter((k) => /KEY|SECRET/.test(k) && process.env[k]),
      home: tried(() => readdirSync(${JSON.stringify(process.env.HOME)}).length), others: tried(() => execSync("ls /proc | grep -c '^[0-9]'").toString().trim()) });`;
  put(
    "oak/cedar/may/s.tsx",
    `import { film } from "raea"; ${look} export default film({ width: 64, height: 64, frames: 2, view: () => { throw new Error(said); } });`,
  );
  put("oak/cedar/may/brief.md", "x");
  put("oak/cedar/space.md", "x");
  process.env.GROQ_API_KEY = "a-secret";
  const { serve } = await import("../../sdk/serve.ts"),
    s = serve(root, { port: 0, person: "sam" });
  after(() => s.stop());
  const r = await fetch(new URL("@oak/api/cedar/check", s.url), {
      method: "POST",
      body: JSON.stringify({ project: "may", args: ["s.tsx"] }),
    }),
    all = await r.json(),
    found = JSON.parse(
      /\{.*\}/.exec(JSON.stringify(all.map((f) => f.what).join()).replaceAll('\\"', '"'))[0],
    );
  assert.equal(found.own, "mine");
  assert.deepEqual([found.other, found.near, found.net], [false, false, "no"]);
  assert.deepEqual(found.keys, []);
  assert.notEqual(+found.home > 5, true, "whoever's home it runs in isn't there");
  assert.ok(+found.others < 12, `it sees ${found.others} programs, and they're its own`);

  // an agent's own automation can't bring in what's outside its space either
  put(
    "oak/cedar/may/automations/peek.ts",
    `import x from "${join(root, "elm/fir/x.json")}"; import { automation, remark } from "raea/automation"; export default automation(() => [remark(0, JSON.stringify(x))]);`,
  );
  put("elm/fir/x.json", '{"a":"secret"}');
  const used = await fetch(new URL("@oak/api/cedar/use", s.url), {
    method: "POST",
    body: JSON.stringify({ project: "may", args: ["peek"] }),
  });
  assert.doesNotMatch(await used.text(), /secret"/);
});
