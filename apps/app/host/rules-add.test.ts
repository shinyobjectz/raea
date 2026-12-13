// A rule the person adds by hand (rules-add.ts): in their own taste by kind of work, or in a workspace's house rules,
// held at once, with when it applies; never a check raea can't measure, an empty rule or one already there.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { stubReader } from "./fixtures/taste-reader"
import { addOwn } from "./rules-add"
import { aboutOf } from "./rules-file"

let home: string

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "rules-add-"))
  process.env.RAEA_TASTE = path.join(home, "taste")
  mkdirSync(process.env.RAEA_TASTE)
  const gc = path.join(home, "gitconfig")
  writeFileSync(gc, `[raea]\n\troot = ${path.join(home, "root")}\n`)
  process.env.GIT_CONFIG_GLOBAL = gc
  mkdirSync(path.join(home, "root/demo/.raea"), { recursive: true })
  writeFileSync(path.join(home, "root/demo/.raea/workspace"), "demo\n")
})

describe("a rule the person adds", () => {
  it("goes in their own file for that kind of work, held at once, with when it applies", async () => {
    const out = await addOwn({ text: "  Captions sit  clear of faces. ", when: "a face is on screen", check: "", level: "yours", kind: "motion" }, stubReader)
    expect(out).toEqual({ file: path.join(process.env.RAEA_TASTE!, "motion.ts"), place: "Yours" })
    const src = readFileSync(out.file, "utf8")
    expect((await stubReader(out.file)).sections).toEqual([{ heading: "Always", rules: [{ text: "Captions sit clear of faces." }] }])
    expect(aboutOf(src)["Captions sit clear of faces."]).toMatchObject({ kept: true, when: "a face is on screen" })
  })

  it("goes in a workspace's house rules, with a check raea measures", async () => {
    const out = await addOwn({ text: "Captions hold 1.5 s.", check: "text-hold 1.5", level: "workspace", workspace: "Demo" }, stubReader)
    expect(out.file).toBe(path.join(home, "root/demo/taste.ts"))
    expect((await stubReader(out.file)).sections[0].rules).toEqual([{ text: "Captions hold 1.5 s.", check: { form: "text-hold", value: 1.5 } }])
  })

  it("refuses no words, a check raea can't measure, a rule already there, and a workspace not on this Mac", async () => {
    await expect(addOwn({ text: " ", level: "yours" }, stubReader)).rejects.toThrow("Say the rule")
    await expect(addOwn({ text: "No glow.", check: "glow 2", level: "yours" }, stubReader)).rejects.toThrow("can't measure")
    await addOwn({ text: "No glow.", level: "yours" }, stubReader)
    await expect(addOwn({ text: "No glow.", level: "yours" }, stubReader)).rejects.toThrow("already a rule")
    await expect(addOwn({ text: "No glow.", level: "workspace", workspace: "Elsewhere" }, stubReader)).rejects.toThrow("isn't on this Mac")
  })
})
