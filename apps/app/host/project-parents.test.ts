// A project's parent as the workspace file keeps it (projects.ts parentsIn): project.<name>.parent in .raea/workspace,
// git-config format, beside the keys raea writes.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parentsIn } from "./projects.ts"

describe("projects inside projects, on disk", () => {
  it("reads each project's parent from the workspace file, and nothing for a project on top", async () => {
    const ws = mkdtempSync(path.join(tmpdir(), "raea-parents-"))
    mkdirSync(path.join(ws, ".raea"))
    writeFileSync(
      path.join(ws, ".raea/workspace"),
      `[workspace]\n\tid = ws_1\n\tname = Sunmelt\n\tlayout = monorepo\n[project "sunmelt"]\n\tpath = projects/sunmelt\n\tid = pj_1\n\tstorage = inline\n[project "summer-15s"]\n\tpath = projects/summer-15s\n\tid = pj_2\n\tstorage = inline\n\tparent = sunmelt\n`,
    )
    expect(await parentsIn(ws)).toEqual({ "summer-15s": "sunmelt" })
  })
  it("a folder with no workspace file has none", async () => {
    expect(await parentsIn(mkdtempSync(path.join(tmpdir(), "raea-parents-")))).toEqual({})
  })
})
