// zoo/check.sh --code catches each kind of model a file outside zoo/ can name (zoo/README.md rule 5): a vendor's host,
// a vendor's model id (ids.tsv), a Hugging Face id and its cache folder. A copy of zoo/ in a scratch git repo, with one
// planted file per kind, must fail and name every one; the same repo with only a file that names zoo keys must pass.
// Each runs check.sh whole (gen.py --check, git grep), which takes longer than bun's 5 s default on a busy disk.
import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ZOO = join(import.meta.dir, "..");
const PLANTED: Record<string, string> = {
  "tools/host.ts": "await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/@cf/cloudflare/${model}`);\n",
  "tools/omni.ts": 'const body = { model: "clef-omni", state };\n',
  "tools/flash.ts": 'const MODEL = arg("--model", "clef-flash");\n',
  "tools/tripo.rs": 'pub const TRIPO: &str = "tripo:H3.1";\n',
  "tools/hf.py": 'model = WhisperModel("Systran/faster-whisper-small")\n',
  "tools/cache.py": 'ready = (hub / "models--Systran--faster-whisper-small").is_dir()\n',
};
const CLEAN = { "tools/keys.ts": 'import { raea } from "../zoo/ids.ts";\nconst models = [raea.clef.cloudflare_omni, raea.tripo.tripo_h3];\n' };

function repo(files: Record<string, string>, caps = ""): { code: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "zoo-check-"));
  try {
    cpSync(ZOO, join(dir, "zoo"), { recursive: true, filter: (p) => !p.includes("node_modules") });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    if (caps) {
      writeFileSync(join(dir, "zoo/capabilities.tsv"), caps, { flag: "a" });
      Bun.spawnSync(["python3", join(dir, "zoo/gen.py")], { stdout: "ignore" });
    }
    const git = (...a: string[]) => Bun.spawnSync(["git", "-C", dir, ...a], { stdout: "ignore", stderr: "ignore" });
    git("init", "-q");
    git("add", "-A");
    const r = Bun.spawnSync(["bash", join(dir, "zoo/check.sh"), "--code"], { env: { ...Bun.env, UNRENDER: join(dir, "none") } });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("each kind of model named outside zoo/ fails the check, by file", () => {
  const { code, out } = repo({ ...PLANTED, ...CLEAN });
  expect(code).toBe(1);
  for (const path of Object.keys(PLANTED)) expect(out).toContain(`${path}:1:`);
  expect(out).not.toContain("tools/keys.ts");
}, 120_000);

test("a file that names models by zoo key passes", () => {
  const { code, out } = repo(CLEAN);
  expect(out).toContain("nothing outside zoo/ names");
  expect(code).toBe(0);
}, 120_000);

test("a dashboard call to a capability no target answers fails, by file", () => {
  // raea/nomic-embed ships nowhere (found), so a capability of it alone has no route
  // and a call's :name is one segment of the path, an id
  const files = { ...CLEAN, "apps/dashboard/x.js": 'await api(`/v1/planted?q=${q}`);\n', "apps/dashboard/y.js": 'await api(`/v1/things/${id}/planted`, { method: "POST" });\n' }
  const { code, out } = repo(files, "planted\traea/nomic-embed\t/v1/planted+/v1/things/:id/planted\tno target ships it\n");
  expect(code).toBe(1);
  expect(out).toContain("apps/dashboard/x.js:1:");
  expect(out).toContain("apps/dashboard/y.js:1:");
}, 120_000);
