// A project's mark as the workspace file keeps it (projects.ts marksIn): project.<name>.mark in .raea/workspace, its
// mark as JSON, beside the keys raea writes; an svg in it may hold quotes and newlines.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { marksIn } from "./projects.ts"

describe("a project's mark, on disk", () => {
  it("reads each kept mark back as it was written, and nothing for a project with none or one that isn't a mark", async () => {
    const ws = mkdtempSync(path.join(tmpdir(), "raea-marks-"))
    mkdirSync(path.join(ws, ".raea"))
    const file = path.join(ws, ".raea/workspace")
    writeFileSync(file, `[workspace]\n\tid = ws_1\n\tname = Sunmelt\n[project "sunmelt"]\n\tpath = projects/sunmelt\n[project "games"]\n\tpath = projects/games\n[project "plain"]\n\tpath = projects/plain\n`)
    const icon = { hue: 3, icon: "solar:cat", svg: '<g fill="none" stroke="currentColor">\n<path d="M1 2"/></g>' }
    execFileSync("git", ["config", "-f", file, "project.sunmelt.mark", JSON.stringify({ hue: 5, emoji: "🌅" })])
    execFileSync("git", ["config", "-f", file, "project.games.mark", JSON.stringify(icon)])
    execFileSync("git", ["config", "-f", file, "project.plain.mark", "not json"])
    expect(await marksIn(ws)).toEqual({ sunmelt: { hue: 5, emoji: "🌅" }, games: icon })
  })
  it("a folder with no workspace file has none", async () => {
    expect(await marksIn(mkdtempSync(path.join(tmpdir(), "raea-marks-")))).toEqual({})
  })
})
