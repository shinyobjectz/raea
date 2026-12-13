// raea's own skills come from the raea on this machine (raea docs/skills.feature SK6), whatever link names them; any
// other skill is still fetched. A stand-in raea prints what it was asked.
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { mcpCommand, raeaSkill, skillText } from "./members.ts"

const saved = process.env.RAEA_BIN
beforeAll(() => {
  const bin = path.join(mkdtempSync(path.join(tmpdir(), "raea-members-")), "raea")
  writeFileSync(bin, '#!/bin/sh\n[ "$1" = skill ] && [ "$2" != nope ] && { printf -- "---\\nname: %s\\nversion: 9.9\\n---\\n" "$2"; exit 0; }\necho "REFUSED  no skill" ; exit 1\n')
  chmodSync(bin, 0o755)
  process.env.RAEA_BIN = bin
})
afterAll(() => {
  if (saved === undefined) delete process.env.RAEA_BIN
  else process.env.RAEA_BIN = saved
})

test("raea's own skill is named by name, raea:NAME or a link to it in one of raea's repositories", () => {
  expect(raeaSkill("raea")).toBe("raea")
  // raea-bevy is the raea skill's 3D guide now
  expect(raeaSkill("raea-bevy")).toBe("raea")
  expect(raeaSkill("raea:raea-bevy")).toBe("raea")
  expect(raeaSkill("https://github.com/shinyobjectz/raea/tree/main/skills/raea")).toBe("raea")
  expect(raeaSkill("https://github.com/shinyobjectz/raea/blob/main/skills/swipe-graph/SKILL.md")).toBe("swipe-graph")
  expect(raeaSkill("https://github.com/shinyobjectz/raea/tree/main/sdk/skills/raea")).toBe("raea")
  expect(raeaSkill("https://github.com/shinyobjectz/raea-dev/blob/main/sdk/skills/raea-bevy/SKILL.md")).toBe("raea")
  expect(raeaSkill("https://github.com/someone/skills/tree/main/raea")).toBeUndefined()
  expect(raeaSkill("https://github.com/someone/raeact/tree/main/skills/raea")).toBeUndefined()
  expect(raeaSkill("raeal")).toBeUndefined()
})

test("they're read from this machine's raea, for its version", async () => {
  expect(await skillText("https://github.com/shinyobjectz/raea/tree/main/sdk/skills/raea")).toBe("---\nname: raea\nversion: 9.9\n---\n")
  await expect(skillText("raea:nope")).rejects.toThrow(/raea skill nope: REFUSED/)
})

test("an MCP server the agent starts is npx as node and npx-cli.js on Windows, where the agent's own spawn finds no npx; a Mac's is as it was", () => {
  const app = "C:\\Users\\Pat\\AppData\\Local\\raea\\node"
  const cli = `${app}\\node_modules\\npm\\bin\\npx-cli.js`
  const win = { platform: "win32" as const, env: { PATH: "C:\\Windows\\system32", PATHEXT: ".EXE;.CMD" }, node: `${app}\\node.exe`, exists: (f: string) => [`${app}\\node.exe`, cli].includes(f) }
  expect(mcpCommand("grain", "npx", ["-y", "@you/grain-mcp"], win)).toEqual({ name: "grain", command: `${app}\\node.exe`, args: [cli, "-y", "@you/grain-mcp"], env: [] })
  expect(mcpCommand("grain", "npx", ["-y", "@you/grain-mcp"], { platform: "darwin" })).toEqual({ name: "grain", command: "npx", args: ["-y", "@you/grain-mcp"], env: [] })
})
