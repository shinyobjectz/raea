// Skills on this computer (localSkills.ts): raea's own first, each folder with a SKILL.md by its frontmatter's name, and a
// local source read from its folder or file.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, expect, test, vi } from "vitest"
import { frontOf, localSkill, skillsHere } from "./localSkills.ts"

const d = mkdtempSync(path.join(tmpdir(), "raea-local-skills-"))
for (const [n, md] of [
  ["pdf", "---\nname: pdf\ndescription: \"Read and make PDFs\"\n---\n# PDF\n"],
  ["raea", "---\nname: raea\n---\n"],
  ["_template", "---\nname: template\n---\n"],
  ["notes", "no frontmatter"],
]) {
  mkdirSync(path.join(d, n))
  writeFileSync(path.join(d, n, "SKILL.md"), md)
}
mkdirSync(path.join(d, "empty"))
vi.stubEnv("RAEA_SKILL_DIRS", d)
afterAll(() => vi.unstubAllEnvs())

test("lists raea's own first, then each folder with a SKILL.md, named by its frontmatter; templates and empties left out", () => {
  const all = skillsHere()
  expect(all.map((s) => s.name)).toEqual(["raea", "notes", "pdf"])
  expect(all[0].source).toBe("raea")
  expect(all.find((s) => s.name === "pdf")).toMatchObject({ source: path.join(d, "pdf"), description: "Read and make PDFs" })
})

test("reads a local skill from its folder or its file; a link isn't local; a path with nothing there says so", () => {
  expect(localSkill(path.join(d, "pdf"))).toContain("# PDF")
  expect(localSkill(path.join(d, "pdf", "SKILL.md"))).toContain("# PDF")
  expect(localSkill("https://github.com/a/b")).toBeUndefined()
  expect(() => localSkill(path.join(d, "empty"))).toThrow(/no SKILL.md/)
  expect(frontOf("---\nname: x\ndescription: 'y'\n---\nbody")).toEqual({ name: "x", description: "y" })
})
