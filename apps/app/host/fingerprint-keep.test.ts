import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

// FP14e: a fingerprint kept in a project's or a workspace's folder from the app (docs/fingerprint.feature FP14e,
// FP8a). The host runs the real raea (`share`, `use`, `which`) in a throwaway home and workspace, and commits the
// folder in the workspace's repo. Skipped where this machine's raea has no `fingerprint share`.

const raea = process.env.RAEA_TEST_BIN ?? "raea"
// raea's usage, whatever it exits with
const usage = spawnSync(raea, ["fingerprint", "--help"], { encoding: "utf8" })
const has = `${usage.stdout ?? ""}${usage.stderr ?? ""}`.includes("fingerprint share")

describe.skipIf(!has)("keeping a fingerprint in a folder", () => {
  it("shares it into the project, makes it the project's default, commits it, and the project is judged by it", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "fp-keep-"))
    const root = path.join(home, "root")
    mkdirSync(root)
    // the encoders this computer already has, so `fingerprint new` scores its words without fetching them again
    for (const p of [".raea/models", ".cache/raea-feed", ".cache/raea-fingerprint", ".local/share/raea-models"]) {
      const real = path.join(homedir(), p)
      if (existsSync(real)) mkdirSync(path.dirname(path.join(home, p)), { recursive: true }), symlinkSync(real, path.join(home, p))
    }
    const gitconfig = path.join(home, ".gitconfig")
    writeFileSync(gitconfig, `[user]\n\tname = t\n\temail = t@t\n[raea]\n\troot = ${root}\n`)
    // git from PATH: tools/ensure.sh would install raea's own into this empty home first
    const ensure = path.join(home, "ensure.sh")
    writeFileSync(ensure, 'echo "$1"\n')
    Object.assign(process.env, { RAEA_ENSURE: ensure, HOME: home, GIT_CONFIG_GLOBAL: gitconfig, RAEA_BIN: raea, RAEA_FINGERPRINTS: path.join(home, ".raea/fingerprints"), RAEA_ACCOUNT: path.join(home, "none.json") })
    const env = { ...process.env }
    execFileSync(raea, ["workspace", "init", "demo"], { cwd: root, env })
    const ws = path.join(root, "demo")
    execFileSync(raea, ["project", "new", "reel"], { cwd: ws, env })
    execFileSync(raea, ["fingerprint", "new", "ads", "--who", "t", "--about", "Short ads"], { env })
    const { fingerprint } = await import("./fingerprint.ts")

    const judge = (await fingerprint({ op: "keep", fp: "ads", place: "project", workspace: "demo", project: "reel" })) as { name: string; level: string; mine: boolean }
    expect(judge).toMatchObject({ name: "ads", level: "project", mine: false })
    const kept = path.join(ws, "projects/reel/.raea/fingerprints")
    expect(existsSync(path.join(kept, "ads/fingerprint.ts"))).toBe(true)
    const git = (...a: string[]) => execFileSync("git", ["-C", ws, ...a], { encoding: "utf8", env })
    expect(git("log", "-1", "--format=%s")).toMatch(/fingerprint ads judges this project's pieces/)
    expect(git("status", "--porcelain", "--", "projects/reel/.raea/fingerprints").trim()).toBe("")

    // again: the copy already there is used as it is
    await expect(fingerprint({ op: "keep", fp: "ads", place: "project", workspace: "demo", project: "reel" })).resolves.toMatchObject({ name: "ads", level: "project" })
    await expect(fingerprint({ op: "keep", fp: "nope", place: "project", workspace: "demo", project: "reel" })).rejects.toThrow("No fingerprint called nope")
    await expect(fingerprint({ op: "keep", fp: "ads", place: "project", workspace: "demo", project: "gone" })).rejects.toThrow("isn't on this Mac")
  }, 180_000)
})
