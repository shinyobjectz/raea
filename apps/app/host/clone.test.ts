// Opening a project someone shared with you (raea docs/review.feature R5d): a whole workspace of theirs becomes a
// workspace of its own, named so it never meets one of yours; a project's own repo becomes a submodule project in
// Shared with you; both are in the sidebar's listing, signed in for GitHub and raea's storage, and asking again answers
// where it is. Bare repos on disk stand in for GitHub (RAEA_GITHUB_GIT); the real raea CLI makes the workspaces.
// Skipped when no raea is built (RAEA_BIN, else ../../target/debug/raea, else raea on PATH).
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { cloneShared, findClone, SHARED_WORKSPACE } from "./clone.ts"
import { existingProjectDir, listWorkspaces } from "./projects.ts"
import { workspaceDir } from "./workspace.ts"

const onPath = (() => {
  try {
    return execFileSync("which", ["raea"], { encoding: "utf8" }).trim()
  } catch {
    return ""
  }
})()
const built = path.join(import.meta.dirname, "../../../target/debug/raea")
const bin = process.env.RAEA_BIN ?? (existsSync(built) ? built : onPath)
const home = mkdtempSync(path.join(tmpdir(), "raea-clone-"))
const saved = { ...process.env }
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim()
const signedIn = async () => "gho_test"

/** a repo of the owner's, pushed to the stand-in GitHub as owner/name */
function publish(name: string, files: Record<string, string>) {
  const dir = path.join(home, "theirs", name)
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    writeFileSync(path.join(dir, f), text)
  }
  git(dir, "init", "-q", "-b", "main")
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "-m", "start")
  execFileSync("git", ["clone", "-q", "--bare", dir, path.join(home, "gh/dana", `${name}.git`)])
}

describe.skipIf(!bin || !existsSync(bin))("opening a project someone shared", () => {
  const root = path.join(home, "Studio")
  beforeAll(async () => {
    const gc = path.join(home, "gitconfig")
    writeFileSync(gc, `[user]\n\tname = t\n\temail = t@t\n[raea]\n\troot = ${root}\n[init]\n\tdefaultBranch = main\n`)
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: gc, RAEA_BIN: bin, RAEA_ACCOUNT: path.join(home, "no-account.json"), RAEA_GITHUB_GIT: `file://${path.join(home, "gh")}` })
    // the person's own Internal, which the owner's would otherwise land on
    await workspaceDir("Internal")
    publish("internal", {
      ".raea/workspace": '[workspace]\n\tid = ws_dana01\n\tname = Internal\n\tlayout = monorepo\n[project "launch"]\n\tpath = projects/launch\n\tid = pj_dana01\n\tstorage = inline\n',
      "projects/launch/.raea/project": "[project]\n\tid = pj_dana01\n\tname = launch\n",
      "projects/launch/brief.ts": 'import { brief } from "raea/brief";\n\nexport default brief({\n  title: "Launch film",\n});\n',
    })
    publish("cut", {
      ".raea/project": "[project]\n\tid = pj_dana02\n\tname = cut\n",
      "brief.ts": 'import { brief } from "raea/brief";\n\nexport default brief({\n  title: "The cut",\n});\n',
    })
    publish("notes", { "README.md": "# notes\n" })
  }, 60_000)
  afterAll(() => {
    process.env = saved
    rmSync(home, { recursive: true, force: true })
  })

  it("a whole workspace of theirs is a workspace of its own, '<name> (<owner>)', never yours", async () => {
    const got = await cloneShared({ owner: "dana", repo: "internal", github: "dana/internal" }, signedIn)
    expect(got).toMatchObject({ workspace: "Internal (dana)", dir: path.join(root, "internal-dana"), projects: ["launch"] })
    expect(got.already).toBeUndefined()
    // the committed file keeps the owner's name; this computer's is in the clone's own config
    expect(git(got.dir, "config", "-f", ".raea/workspace", "workspace.name")).toBe("Internal")
    expect(git(got.dir, "status", "--porcelain")).toBe("")
    const listed = await listWorkspaces()
    expect(listed.map((w) => w.name)).toEqual(["Internal", "Internal (dana)"])
    expect(listed[1].projects).toEqual([{ id: "launch", title: "Launch film" }])
    expect(await existingProjectDir("Internal (dana)", "launch")).toBe(path.join(got.dir, "projects/launch"))
    // signed in the way raea's own repos are, and LFS on
    const cfg = readFileSync(path.join(got.dir, ".git/config"), "utf8")
    expect(cfg).toContain("github-token")
    expect(cfg).toContain("device-token")
    expect(git(got.dir, "config", "--get", "filter.lfs.process")).toMatch(/git-lfs/)
    // nothing is left half-made under raea.root
    expect(listed.every((w) => !w.name.startsWith("."))).toBe(true)
  }, 60_000)

  it("asking again answers where it is", async () => {
    const again = await cloneShared({ owner: "dana", repo: "internal", github: "dana/internal" }, signedIn)
    expect(again).toMatchObject({ workspace: "Internal (dana)", dir: path.join(root, "internal-dana"), already: true })
    expect((await findClone("Dana/Internal"))?.workspace).toBe("Internal (dana)")
    expect(await findClone("dana/elsewhere")).toBeNull()
  }, 60_000)

  it("a project's own repo is a submodule project in Shared with you", async () => {
    const got = await cloneShared({ owner: "dana", repo: "cut", github: "dana/cut" }, signedIn)
    const ws = path.join(root, "shared-with-you")
    expect(got).toMatchObject({ workspace: SHARED_WORKSPACE, dir: path.join(ws, "projects/cut"), projects: ["cut"] })
    expect(git(ws, "config", "-f", ".raea/workspace", "project.cut.storage")).toBe("submodule")
    expect(git(ws, "config", "-f", ".raea/workspace", "project.cut.id")).toBe("pj_dana02")
    expect(git(ws, "config", "-f", ".gitmodules", "submodule.projects/cut.url")).toMatch(/gh\/dana\/cut\.git$/)
    expect(git(ws, "status", "--porcelain")).toBe("")
    expect(git(ws, "log", "-1", "--format=%s")).toBe("project cut, shared by dana")
    const shared = (await listWorkspaces()).find((w) => w.name === SHARED_WORKSPACE)
    expect(shared?.projects).toEqual([{ id: "cut", title: "The cut" }])
    expect(readFileSync(path.join(got.dir, ".git/config"), "utf8")).toContain("github-token")
    expect(await cloneShared({ owner: "dana", repo: "cut", github: "dana/cut" }, signedIn)).toMatchObject({ dir: got.dir, already: true })
  }, 60_000)

  it("refuses what it can't open, and says why", async () => {
    await expect(cloneShared({ owner: "dana", repo: "notes", github: "dana/notes" }, signedIn)).rejects.toThrow(/isn't a raea project/)
    await expect(cloneShared({ owner: "dana", repo: "gone", github: "dana/gone" }, signedIn)).rejects.toThrow(/GitHub didn't let your account clone dana\/gone/)
    await expect(cloneShared({ owner: "dana", repo: "x", github: null }, signedIn)).rejects.toThrow(/hasn't saved this project to GitHub/)
    await expect(cloneShared({ owner: "dana", repo: "cut2", github: "dana/cut2" }, async () => null)).rejects.toThrow(/Sign in with GitHub/)
    // a refused clone leaves nothing behind
    expect(existsSync(path.join(root, "notes"))).toBe(false)
    expect((await listWorkspaces()).map((w) => w.name)).toEqual(["Internal", "Internal (dana)", SHARED_WORKSPACE])
  }, 60_000)
})
