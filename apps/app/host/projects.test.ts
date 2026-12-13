// Channels as projects in a workspace repo (raea docs/projects.feature PJ3): the folder raea makes for each, Chat's at
// the workspace root, and a save that commits one project's folder only. The real raea CLI, signed out (no GitHub, so
// nothing is pushed). Skipped when no raea is built (RAEA_BIN, else ../../target/debug/raea).
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import fixtures from "../src/model/fixtures.json"
import { BUILT_IN, existingProjectDir, listWorkspaces, mintable, nameProject, piecesDir, projectDir, repoOf, retitle, titleOf } from "./projects.ts"
import { commit, create } from "./repo.ts"
import { raea, workspaceDir } from "./workspace.ts"

const bin = process.env.RAEA_BIN ?? path.join(import.meta.dirname, "../../../target/debug/raea")
const home = mkdtempSync(path.join(tmpdir(), "raea-projects-host-"))
const saved = { ...process.env }
const signedOut = { github: async () => null }
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim()

describe.skipIf(!existsSync(bin))("channels as projects in a workspace repo", () => {
  const ws = path.join(home, "Studio/internal")
  beforeAll(() => {
    const gc = path.join(home, "gitconfig")
    writeFileSync(gc, `[user]\n\tname = t\n\temail = t@t\n[raea]\n\troot = ${path.join(home, "Studio")}\n`)
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: gc, RAEA_BIN: bin, RAEA_ACCOUNT: path.join(home, "no-account.json") })
  })
  afterAll(() => {
    process.env = saved
    rmSync(home, { recursive: true, force: true })
  })

  it("makes each channel's folder once, in the workspace's repo, and Chat's is the workspace root", async () => {
    const [a, again, b] = await Promise.all([projectDir("Internal", "p-new-a1"), projectDir("Internal", "p-new-a1"), projectDir("Internal", "p-new-b2")])
    expect(a).toBe(path.join(ws, "projects/p-new-a1"))
    expect(again).toBe(a)
    expect(b).toBe(path.join(ws, "projects/p-new-b2"))
    expect(existsSync(path.join(a, "brief.ts"))).toBe(true)
    expect(await projectDir("Internal", "ws-w-default")).toBe(ws)
    expect(await repoOf(a)).toBe(await repoOf(ws))
    const config = readFileSync(path.join(ws, ".raea/workspace"), "utf8")
    expect(config).toContain('[project "p-new-a1"]')
    expect(config).toContain('[project "p-new-b2"]')
    expect(await existingProjectDir("Internal", "p-new-a1")).toBe(a)
    expect(await existingProjectDir("Internal", "p-never")).toBeNull()
    expect(await existingProjectDir("Nobody's", "p-new-a1")).toBeNull()
    expect(readFileSync(path.join(ws, ".raea/workspace"), "utf8")).not.toContain("p-never")
    await expect(projectDir(undefined, "p-new-a1")).rejects.toThrow(/which workspace/)
    await expect(projectDir("Internal", "../x")).rejects.toThrow(/not a project id/)
  }, 60_000)

  it("never makes a project it's asked for by a name that isn't one the page minted (11-13: Raea got a second sheet3d)", async () => {
    // another workspace's project, asked for in this one: refused, and nothing made
    const other = await projectDir("Client co", "p-new-c9")
    await raea(["project", "new", "sheet3d"], path.dirname(path.dirname(other)))
    await expect(projectDir("Internal", "sheet3d")).rejects.toThrow(/Internal has no project sheet3d/)
    expect(existsSync(path.join(ws, "projects/sheet3d"))).toBe(false)
    expect(readFileSync(path.join(ws, ".raea/workspace"), "utf8")).not.toContain('"sheet3d"')
    expect(await projectDir("Client co", "sheet3d")).toBe(path.join(path.dirname(path.dirname(other)), "projects/sheet3d"))
    expect(mintable("Raea", "p-new-mwfl1a2")).toBe(true)
    expect(mintable("Raea", "sheet3d")).toBe(false)
    expect(mintable("Internal", "app")).toBe(true)
    expect(mintable("Raea", "app")).toBe(false)
    // the built-in channels are made in Internal on first use (check.sh's agent works in p-pong), nowhere else
    expect(mintable("Internal", "p-pong")).toBe(true)
    expect(mintable("Raea", "p-pong")).toBe(false)
    expect(await projectDir("Internal", "p-pong")).toBe(path.join(ws, "projects/p-pong"))
  }, 60_000)

  it("a piece goes to its channel's project in whichever workspace has it; else nowhere in a shipped app, app in Internal on the fixtures", async () => {
    const other = await projectDir("Client co", "p-new-c3")
    expect(await piecesDir("p-new-c3")).toBe(other)
    expect(await piecesDir("p-new-a1")).toBe(path.join(ws, "projects/p-new-a1"))
    const was = process.env.RAEA_FIXTURES
    try {
      // a shipped app makes no workspace the person didn't set up (Shane 11-14: "no internal no studio")
      delete process.env.RAEA_FIXTURES
      await expect(piecesDir("p-unknown")).rejects.toMatchObject({ status: 404, message: expect.stringMatching(/set one up/) })
      process.env.RAEA_FIXTURES = "1"
      expect(await piecesDir("p-unknown")).toBe(path.join(ws, "projects/app"))
      expect(await piecesDir("../x")).toBe(path.join(ws, "projects/app"))
    } finally {
      if (was === undefined) delete process.env.RAEA_FIXTURES
      else process.env.RAEA_FIXTURES = was
    }
  }, 60_000)

  it("a save commits its project's folder only; signed out, it stays local", async () => {
    const a = await projectDir("Internal", "p-new-a1")
    const b = await projectDir("Internal", "p-new-b2")
    expect(await create(signedOut, a, { name: "A" })).toEqual({ dir: a, local: true })
    writeFileSync(path.join(a, "notes.md"), "a")
    writeFileSync(path.join(b, "notes.md"), "b")
    writeFileSync(path.join(a, "take.mov"), "x")
    const { media } = await commit(signedOut, a, "Save A")
    expect(media).toEqual(["take.mov"])
    expect(git(ws, "log", "-1", "--format=%s")).toBe("Save A")
    expect(git(ws, "show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual(["projects/p-new-a1/.gitattributes", "projects/p-new-a1/notes.md", "projects/p-new-a1/take.mov"])
    expect(git(ws, "status", "--porcelain")).toBe("?? projects/p-new-b2/notes.md")
  }, 60_000)

  it("a project split into its own repo commits there, and the workspace takes its new pointer", async () => {
    await raea(["project", "split", "p-new-b2"], ws)
    const b = await projectDir("Internal", "p-new-b2")
    expect(await repoOf(b)).toBe(realpathSync(b))
    writeFileSync(path.join(b, "notes.md"), "b, again")
    await commit(signedOut, b, "Save B")
    expect(git(b, "log", "-1", "--format=%s")).toBe("Save B")
    expect(git(ws, "log", "-1", "--format=%s")).toBe("Save B")
    expect(git(ws, "status", "--porcelain")).toBe("")
  }, 60_000)

  it("lists every workspace under raea.root with its projects, each titled by its brief, a new one by its channel's name (PJ7)", async () => {
    // a project an agent made (`raea project new`), then found by name
    await raea(["project", "new", "v0-1-launch"], await workspaceDir("Launch"))
    const c = await projectDir("Launch", "v0-1-launch")
    expect(nameProject(c, "v0-1-launch", "v0.1 launch")).toBe(true)
    // a title the person (or an agent) already changed is theirs
    expect(nameProject(c, "v0-1-launch", "Something else")).toBe(false)
    expect(titleOf(c)).toBe("v0.1 launch")
    const listed = await listWorkspaces()
    expect(listed.map((w) => w.name)).toEqual(["Client co", "Internal", "Launch"])
    const internal = listed.find((w) => w.name === "Internal")!
    expect(internal.id).toMatch(/^ws_/)
    // in the order raea lists them (as they were made; the first test makes two at once)
    expect([...internal.projects].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "app", title: "app" },
      { id: "p-new-a1", title: "p-new-a1" },
      { id: "p-new-b2", title: "p-new-b2" },
      { id: "p-pong", title: "p-pong" },
    ])
    expect(listed.find((w) => w.name === "Launch")!.projects).toEqual([{ id: "v0-1-launch", title: "v0.1 launch" }])
  }, 60_000)
})

// a project renamed in the app keeps its name past a reload (Shane 11-16: "project renames dont stick")
describe("a rename into brief.ts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-retitle-"))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const brief = (src: string) => writeFileSync(path.join(dir, "brief.ts"), src)

  it("replaces whatever title it had, more than once, and leaves the rest", () => {
    brief('import { brief } from "raea/brief";\n\nexport default brief({\n  title: "Features",\n  logline: "x",\n});\n')
    expect(retitle(dir, "Summer launch")).toBe(true)
    expect(titleOf(dir)).toBe("Summer launch")
    expect(retitle(dir, 'Ads "v2" $1')).toBe(true)
    expect(titleOf(dir)).toBe('Ads "v2" $1')
    expect(readFileSync(path.join(dir, "brief.ts"), "utf8")).toContain('  logline: "x",')
  })

  it("adds a title to a brief that has none, and says when there is no brief.ts", () => {
    brief('export default brief({\n  logline: "x",\n});\n')
    expect(retitle(dir, "Summer")).toBe(true)
    expect(titleOf(dir)).toBe("Summer")
    rmSync(path.join(dir, "brief.ts"))
    expect(retitle(dir, "Summer")).toBe(false)
  })
})

describe("the built-in channels the host may make", () => {
  it("are the page's built-in projects, exactly", () => {
    expect([...BUILT_IN].sort()).toEqual(fixtures.projects.map((p) => p.id).sort())
  })
})
