// The rules as files (rules.ts): the person's taste, a workspace's house rules and a project's own, nearest first; a
// change read, checked by the reader before it lands, written, and committed in its repo when it's a workspace's or a
// project's. The reader is raea's own where this computer has it (raea spec), to hold the second export to what raea reads.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { stubReader as stub } from "./fixtures/taste-reader"
import { putRule, rulesModule } from "./rules-file"
import { applying, change, type Place, raeaReader, type Reader, readRules, rulesOf, yoursFile } from "./rules"

const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim()

/** a workspace repo with one project folder in it, and a file nothing should commit */
function workspace() {
  const ws = mkdtempSync(path.join(tmpdir(), "rules-ws-"))
  const gc = path.join(ws, "..", `${path.basename(ws)}.gitconfig`)
  writeFileSync(gc, "[user]\n\tname = t\n\temail = t@t\n")
  process.env.GIT_CONFIG_GLOBAL = gc
  git(ws, "init", "-q")
  mkdirSync(path.join(ws, ".raea"))
  writeFileSync(path.join(ws, ".raea/workspace"), "demo\n")
  mkdirSync(path.join(ws, "projects/reel"), { recursive: true })
  writeFileSync(path.join(ws, "projects/reel/brief.ts"), 'export default brief({\n  title: "Reel",\n});\n')
  writeFileSync(path.join(ws, "projects/reel/cut.tsx"), "x\n")
  git(ws, "add", "-A")
  git(ws, "commit", "-qm", "start")
  writeFileSync(path.join(ws, "projects/reel/cut.tsx"), "changed, not ours to commit\n")
  return { ws, dir: path.join(ws, "projects/reel") }
}

describe("the rules files", () => {
  beforeEach(() => {
    process.env.RAEA_TASTE = mkdtempSync(path.join(tmpdir(), "rules-taste-"))
    process.env.RAEA_ACCOUNT = path.join(process.env.RAEA_TASTE, "no-account.json")
  })

  it("are read nearest first: the project's, the workspace's, then the person's taste and kinds", async () => {
    writeFileSync(path.join(process.env.RAEA_TASTE!, "motion.ts"), "x")
    const ps = await applying("/w", "/w/projects/reel", "Demo", "p-reel")
    expect(ps.map((p) => [p.level, p.kind ?? "", path.relative("/", p.file)])).toEqual([
      ["project", "", "w/projects/reel/taste.ts"],
      ["workspace", "", "w/taste.ts"],
      ["yours", "taste", path.relative("/", yoursFile("taste"))],
      ["yours", "motion", path.relative("/", yoursFile("motion"))],
    ])
    // a workspace's own session has no project of its own
    expect((await applying("/w", "/w", "Demo", "ws-1")).map((p) => p.level)).toEqual(["workspace", "yours", "yours"])
  })

  it("write a change to the person's taste, with what's kept about the rule, and read it back as rows", async () => {
    const p: Place = { level: "yours", file: yoursFile("taste"), kind: "taste", place: "Yours" }
    expect(await rulesOf(p, stub)).toMatchObject({ missing: true, sections: [] })
    await change(p, (spec, about) => ({ spec: putRule(spec, "Always", { text: "Cut on the beat." }), about: { ...about, "Cut on the beat.": { when: "music is under it", kept: true } } }), "rule", stub)
    const f = await rulesOf(p, stub)
    expect(f.sections).toEqual([{ heading: "Always", rules: [{ section: "Always", text: "Cut on the beat.", when: "music is under it", kept: true }] }])
  })

  it("never land a file the reader refuses: the one on disk stays as it was", async () => {
    const p: Place = { level: "yours", file: yoursFile("taste"), kind: "taste", place: "Yours" }
    await change(p, (s, a) => ({ spec: putRule(s, "Always", { text: "One." }), about: a }), "rule", stub)
    const before = readFileSync(p.file, "utf8")
    const refuses: Reader = async (file) => (file === p.file ? stub(file) : Promise.reject(new Error("rules: unknown field `when`")))
    await expect(change(p, (s, a) => ({ spec: putRule(s, "Always", { text: "Two." }), about: a }), "rule", refuses)).rejects.toThrow("unknown field")
    expect(readFileSync(p.file, "utf8")).toBe(before)
    expect((await readRules(p.file, stub))?.spec.sections[0].rules.map((r) => r.text)).toEqual(["One."])
  })

  it("commit a project's new rules file in its repo, headed as the project's, and nothing else of the repo's", async () => {
    const { ws, dir } = workspace()
    const [p] = await applying(ws, dir, "Demo", "p-reel")
    await change(p, (s, a) => ({ spec: putRule(s, "Always", { text: "Words never cover the action." }), about: { ...a, "Words never cover the action.": { by: "Claude", why: "asked twice", added: "2026-11-16" } } }), "rule by Claude: Words never cover the action.", stub)
    const src = readFileSync(path.join(dir, "taste.ts"), "utf8")
    expect(src).toContain("// Reel's own rules: its work follows them after the workspace's and yours.\nexport default taste(")
    expect(git(ws, "log", "-1", "--format=%s")).toBe("rule by Claude: Words never cover the action.")
    expect(git(ws, "show", "--name-only", "--format=", "HEAD")).toBe("projects/reel/taste.ts")
    expect(git(ws, "status", "--porcelain")).toBe("M projects/reel/cut.tsx")
    expect((await rulesOf(p, stub)).sections[0].rules[0]).toMatchObject({ text: "Words never cover the action.", by: "Claude" })
  })
})

// The second export against raea itself: `raea spec` reads only the default export, so the schema (which refuses a
// field it doesn't know) never sees `about`. Skipped where this computer has no raea.
const raea = process.env.RAEA_BIN ?? "raea"
const has = spawnSync(raea, ["--version"], { encoding: "utf8" }).status === 0

describe.skipIf(!has)("raea reading a rules file", () => {
  it("reads the rules and ignores what the app keeps about them", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rules-raea-"))
    const file = path.join(dir, "taste.ts")
    const spec = { title: "Rules", sections: [{ heading: "Always", rules: [{ text: "Captions hold 1.5 s.", check: { form: "text-hold", value: 1.5 } }, { text: "Words never cover the action." }] }] }
    writeFileSync(file, rulesModule(spec, { "Words never cover the action.": { when: "a line is on screen", by: "Claude", axis: "caption cover", from: ["c-1"] } }, "// header\n"))
    const read = await raeaReader(file)
    expect(read.sections.map((s) => s.rules.map((r) => r.text))).toEqual([["Captions hold 1.5 s.", "Words never cover the action."]])
    expect(read.sections[0].rules[0].check).toEqual({ form: "text-hold", value: 1.5 })
    // and with its last rule dropped
    writeFileSync(file, rulesModule({ title: "Rules", sections: [] }))
    expect((await raeaReader(file)).sections).toEqual([])
    expect(existsSync(file)).toBe(true)
  }, 60_000)
})
