import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, expect, test } from "vitest"
import { grokBot, link, refused } from "./grokbot"

// Grok Bot as an app raea gives its skill to (host/grokbot.ts): found from a stand-in app and Grok Bot's own
// desktop-status.json, raea's skill staged by `raea skills install --agent grokbot` (its output as the CLI prints it),
// and only Grok Bot's own links opened, recorded under RAEA_NO_OPEN. RAEA_GROKBOT_LIVE=1 also finds the real app.

process.env.RAEA_NO_OPEN = "1"
const tmp = () => mkdtempSync(path.join(tmpdir(), "raea-grokbot-"))

function fakeApp(version = "1.1.0") {
  const app = path.join(tmp(), "Grok Bot.app")
  mkdirSync(path.join(app, "Contents"), { recursive: true })
  writeFileSync(path.join(app, "Contents/Info.plist"), `<?xml version="1.0"?>\n<plist version="1.0"><dict>\n\t<key>CFBundleIdentifier</key>\n\t<string>com.anysphere.sand</string>\n\t<key>CFBundleShortVersionString</key>\n\t<string>${version}</string>\n</dict></plist>\n`)
  return app
}
function fakeSupport(status: unknown) {
  const d = tmp()
  writeFileSync(path.join(d, "desktop-status.json"), JSON.stringify(status))
  return d
}

// what `raea skills install --agent grokbot` prints (apps/tools agent_grokbot.rs finish), for a copy in DIR
const said = (dir: string) =>
  `${dir}/raea: raea 0.1.4\nGrok Bot is at /Applications/Grok Bot.app. It keeps its skills on its own computer and its MCP servers on your account, so the copy waits here: ${dir}. No hooks, and no MCP server: Grok Bot runs a server's command on its computer, where the blender server can't reach this Mac's Blender.\nTo finish, in Grok Bot, signed in:\n  1. turn on Execution on this computer: grokbot://app/v1/settings?id=local-execution\n  2. send the message this fills in, and the Bot makes the skill from the copy: ${link("prompt", "text", `Please make a private skill named raea from the file ${dir}/raea/SKILL.md on my Mac.`)}\n     or by hand: Skills → Add new skill → Upload file → ${dir}/raea/SKILL.md\n\`open LINK\` opens a link in Grok Bot\n`

beforeEach(() => {
  process.env.RAEA_APP_PREFS = path.join(tmp(), "app-prefs.json")
  delete process.env.RAEA_GROKBOT_APP
  delete process.env.RAEA_GROKBOT_SUPPORT
})

test("found: the app and its version, signed in and running from its own desktop-status.json; nothing when it isn't there", () => {
  process.env.RAEA_GROKBOT_APP = path.join(tmp(), "Grok Bot.app")
  expect(grokBot().find()).toEqual({ installed: false })
  process.env.RAEA_GROKBOT_APP = fakeApp("1.1.0")
  process.env.RAEA_GROKBOT_SUPPORT = fakeSupport({ version: 1, pid: process.pid, appVersion: "1.1.0", startedAtMs: 1, signedIn: true })
  expect(grokBot().find()).toEqual({ installed: true, app: process.env.RAEA_GROKBOT_APP, version: "1.1.0", signedIn: true, running: true })
  // signed out, and quit (its pid gone)
  process.env.RAEA_GROKBOT_SUPPORT = fakeSupport({ version: 1, pid: 2 ** 22 + 7, appVersion: "1.1.0", startedAtMs: 1, signedIn: false })
  expect(grokBot().find()).toMatchObject({ installed: true, signedIn: false, running: false })
  // a file of another shape says nothing
  process.env.RAEA_GROKBOT_SUPPORT = fakeSupport({ version: 2, signedIn: "yes" })
  expect(grokBot().find()).toEqual({ installed: true, app: process.env.RAEA_GROKBOT_APP, version: "1.1.0" })
})

test("add: raea skills install --agent grokbot, its copy and links read from what it says, and kept for the next find", async () => {
  process.env.RAEA_GROKBOT_APP = fakeApp()
  const dir = tmp()
  mkdirSync(path.join(dir, "raea"))
  writeFileSync(path.join(dir, "raea/SKILL.md"), "---\nname: raea\n---\n")
  const ran: string[][] = []
  const g = grokBot({ raea: () => "/opt/raea", exec: async (bin, args) => (ran.push([bin, ...args]), said(dir)) })
  const a = await g.add()
  expect(ran).toEqual([["/opt/raea", "skills", "install", "--agent", "grokbot"]])
  expect(a.dir).toBe(dir)
  expect(a.settings).toBe("grokbot://app/v1/settings?id=local-execution")
  expect(a.make).toMatch(/^grokbot:\/\/app\/v1\/prompt\?text=Please%20make%20a%20private%20skill/)
  expect(g.find().skill).toMatchObject({ dir, make: a.make })
  // an older raea, whose CLI has no grokbot
  const old = grokBot({ exec: async () => Promise.reject(new Error('no agent "grokbot": claude, codex, kimi or gemini')) })
  await expect(old.add()).rejects.toThrow(/doesn't know Grok Bot yet/)
})

test("links: built as Grok Bot builds its own, and only its open, settings and prompt links (or its download) are opened", async () => {
  const text = "Make a skill from /h/x/.raea/grokbot/skills/raea/SKILL.md: keep it as it is (raea runs here)."
  const url = link("prompt", "text", text)
  expect(url).toBe(`grokbot://app/v1/prompt?text=${encodeURIComponent(text)}`)
  expect(new URL(url).searchParams.get("text")).toBe(text)
  for (const ok of [url, "grokbot://app/v1/open", "grokbot://app/v1/settings?id=local-execution", "https://cursor.com/download/bot"]) expect(refused(ok)).toBeNull()
  for (const no of ["https://evil.example/x", "grokbot://app/v1/plugin/add?id=1", "grokbot://mcp/oauth/callback", "grokbot://app/v1/prompt?text=a#b", "grokbot://app/v1/prompt?text=", link("prompt", "text", "two\nlines"), link("prompt", "text", "x".repeat(1001)), "grokbot://app/v1/settings?id=x&id=y"])
    expect(refused(no)).not.toBeNull()
  const g = grokBot()
  await expect(g.ask({ op: "open", url: "https://evil.example/x" })).rejects.toThrow(/not a Grok Bot link/)
  expect(await g.ask({ op: "open", url: "grokbot://app/v1/open" })).toEqual({ opened: false, url: "grokbot://app/v1/open" })
  expect(await g.ask({ op: "ask", text: "  Render the launch film with raea  " })).toEqual({ url: link("prompt", "text", "Render the launch film with raea") })
  await expect(g.ask({ op: "ask", text: "" })).rejects.toThrow(/wouldn't take/)
  expect(g.opened()).toEqual(["grokbot://app/v1/open"])
})

test.skipIf(process.env.RAEA_GROKBOT_LIVE !== "1")("the Grok Bot on this Mac is found, as it is", () => {
  const f = grokBot().find()
  console.log("grokbot find:", JSON.stringify(f))
  expect(f.installed).toBe(true)
  expect(f.version).toMatch(/^\d+\.\d+\.\d+$/)
})
