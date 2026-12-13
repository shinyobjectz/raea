// The rules tools as an agent calls them (rules-tools.ts): rule_add writes the person's standing preference into the
// project's rules for them to keep, rules_read lists every rule nearest first. raea itself is faked here (its check
// report, as raea writes it); the files and the commits are real.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { stubReader } from "./fixtures/taste-reader"
import { putRule, rulesModule } from "./rules-file"
import { type Ctx, type Deps, type Exec, rulesTool } from "./rules-tools"
import type { TasteSpec } from "./taste"

const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim()

let ws: string
let dir: string
const ctx: Ctx = { cwd: "", agent: "Claude", workspace: "Demo", project: "p-reel" }
const calls: string[][] = []

function deps(o: { report?: object; script?: { code: number; out: string } } = {}): Deps {
  const exec: Exec = async (cmd, args) => {
    calls.push([cmd, ...args])
    if (args[0] === "floor") {
      writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify(o.report ?? { fps: 30, passed: [], findings: [] }))
      return { code: 0, out: "" }
    }
    return o.script ?? { code: 0, out: "ok" }
  }
  return {
    reader: stubReader,
    exec,
    folders: async () => ({ ws, dir }),
  }
}

const write = (file: string, t: TasteSpec, about = {}) => writeFileSync(file, rulesModule(t, about))

beforeEach(() => {
  ws = mkdtempSync(path.join(tmpdir(), "rules-tools-"))
  dir = path.join(ws, "projects/reel")
  ctx.cwd = dir
  calls.length = 0
  delete process.env.RAEA_BIN
  const gc = `${ws}.gitconfig`
  writeFileSync(gc, "[user]\n\tname = t\n\temail = t@t\n")
  process.env.GIT_CONFIG_GLOBAL = gc
  process.env.RAEA_TASTE = mkdtempSync(path.join(tmpdir(), "rules-tools-taste-"))
  process.env.RAEA_ACCOUNT = path.join(ws, "no-account.json")
  mkdirSync(path.join(dir, "out"), { recursive: true })
  mkdirSync(path.join(ws, ".raea"))
  writeFileSync(path.join(ws, ".raea/workspace"), "demo\n")
  writeFileSync(path.join(dir, "brief.ts"), 'export default brief({\n  title: "Reel",\n});\n')
  writeFileSync(path.join(dir, "out/cut.mp4"), "")
  git(ws, "init", "-q")
  git(ws, "add", "-A")
  git(ws, "commit", "-qm", "start")
})

describe("rule_add", () => {
  it("adds the person's preference to the project's rules, waiting for them to keep it, and commits it", async () => {
    const out = (await rulesTool("rule_add", { text: "Words never cover the action.", why: "Asked twice to move a caption off the goose", when: "a line is on screen", section: "Captions" }, ctx, deps())) as { added: { level: string; place: string } }
    expect(out.added).toMatchObject({ level: "project", place: "Reel" })
    const src = readFileSync(path.join(dir, "taste.ts"), "utf8")
    expect(src).toContain('text: "Words never cover the action."')
    expect(git(ws, "log", "-1", "--format=%s")).toBe("rule by Claude: Words never cover the action.")
    const read = (await rulesTool("rules_read", {}, ctx, deps())) as { rules: { level: string; rules: object[] }[]; count: number }
    expect(read.rules[0]).toMatchObject({ level: "project", rules: [{ section: "Captions", text: "Words never cover the action.", when: "a line is on screen", by: "Claude", waiting: true }] })
    expect(read.count).toBe(1)
  })

  it("refuses the person's own taste, a check raea can't measure, no reason, and a rule it already has", async () => {
    const d = deps()
    await expect(rulesTool("rule_add", { text: "X.", why: "y", level: "yours" }, ctx, d)).rejects.toThrow("level is project or workspace")
    await expect(rulesTool("rule_add", { text: "X.", why: "y", check: "glow-max 2" }, ctx, d)).rejects.toThrow("can't measure")
    await expect(rulesTool("rule_add", { text: "X." }, ctx, d)).rejects.toThrow("why is one line")
    await rulesTool("rule_add", { text: "Captions hold 1.5 s.", why: "y", check: "text-hold 1.5" }, ctx, d)
    await expect(rulesTool("rule_add", { text: "Captions hold 1.5 s.", why: "y" }, ctx, d)).rejects.toThrow("already one of the project's rules")
    await expect(rulesTool("rule_add", { text: "Z.", why: "y", run: "../escape.sh" }, ctx, d)).rejects.toThrow("run is a script inside")
  })
})
