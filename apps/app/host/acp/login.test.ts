import { chmodSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest"
import { Bridge } from "./bridge.ts"
import { kimiRegion, likelyRegion, saveRegion, type KimiRegion } from "./kimi.ts"
import { type Command, login, loginState, parse, stopLogin, stopLogins, takesRegion, withRegion } from "./login.ts"

// An agent that logs in only from a terminal (docs/app.feature AP4): opening it gives its login command, the host runs
// that and reads the link and code to show, and once the code is entered the agent opens. Offline: fixtures/login-agent.mjs.

const agent = path.join(import.meta.dirname, "fixtures/login-agent.mjs")
afterAll(stopLogins)

describe("an agent's terminal login", () => {
  it("reads Kimi's device-code output", () => {
    const p = parse("Opening browser for Kimi device login: https://www.kimi.com/code/authorize_device?user_code=1VWX-PTKU\nIf the browser did not open, paste the URL above and enter code: 1VWX-PTKU\nCode expires in 1800s.\n")
    expect(p.url).toBe("https://www.kimi.com/code/authorize_device?user_code=1VWX-PTKU")
    expect(p.code).toBe("1VWX-PTKU")
    expect(p.expires! - Date.now()).toBeGreaterThan(1799_000)
  })

  it("runs the login, shows its code, and the agent opens once it's entered", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "raea-login-"))
    const opts = { spawn: { command: process.execPath, args: [agent, dir] }, cwd: dir, tools: async () => ({}) }
    const refused = await Bridge.open(opts).then(() => undefined, (e: { login?: Command }) => e)
    expect(refused?.login?.args.slice(-1)).toEqual(["login"])

    const shown = await login("stand-in", refused!.login!)
    expect(shown).toMatchObject({ state: "waiting", url: "https://login.example/authorize_device?user_code=ABCD-1234", code: "ABCD-1234" })
    // asked again while it waits: the same login, not a second one
    expect(await login("stand-in", refused!.login!)).toBe(shown)

    writeFileSync(path.join(dir, "entered"), "")
    await expect.poll(() => loginState("stand-in")?.state).toBe("done")
    const b = await Bridge.open(opts)
    expect(b.session).toBe("s-1")
    b.close()
  })
})

// Kimi's two account systems (B2, 11-14): the stand-in Kimi Code (fixtures/kimi-code/bin/kimi) in a home of its own,
// and the person's pick kept in an app-prefs file of the test's, never ~/.kimi-code or ~/.raea.
describe("Kimi's login, at the account's system", () => {
  const KIMI = path.join(import.meta.dirname, "fixtures/kimi-code/bin/kimi")
  const prefs = process.env.RAEA_APP_PREFS
  const home = (files: Record<string, string> = {}) => {
    const h = mkdtempSync(path.join(os.tmpdir(), "raea-acp-kimi-home-"))
    for (const [f, text] of Object.entries(files)) writeFileSync(path.join(h, f), text)
    return h
  }
  const pin = (host: string) => `[providers."managed:kimi-code"]\ntype = "kimi"\nbase_url = "https://api.${host}/coding/v1"\n\n[providers."managed:kimi-code".oauth]\nstorage = "file"\nkey = "oauth/kimi-code"\noauth_host = "https://auth.${host}"\n`
  const cmd = (h: string, env: Record<string, string> = {}): Command => ({ command: KIMI, args: ["login"], env: { KIMI_CODE_HOME: h, ...env } })
  const args = async (h: string, asked?: KimiRegion, env?: Record<string, string>) => (await withRegion(cmd(h, env), asked)).cmd.args
  beforeEach(() => {
    process.env.RAEA_APP_PREFS = path.join(mkdtempSync(path.join(os.tmpdir(), "raea-prefs-")), "app-prefs.json")
    delete process.env.RAEA_KIMI_REGION
  })
  afterEach(() => {
    stopLogins()
    if (prefs === undefined) delete process.env.RAEA_APP_PREFS
    else process.env.RAEA_APP_PREFS = prefs
  })

  it("signs in where the person picked", async () => {
    expect(await args(home(), "mainland-cn")).toEqual(["login", "--region", "mainland-cn"])
    expect(await args(home({ "config.toml": pin("kimi.com") }), "global")).toEqual(["login", "--region", "global"])
  })

  it("keeps a Kimi that signed in before at its own system, whatever its region marker says", async () => {
    // this computer's case: the installer's marker says mainland-cn, the login is kimi.ai's
    expect(await args(home({ "config.toml": pin("kimi.ai"), region: "mainland-cn\n" }))).toEqual(["login", "--region", "global"])
    expect(await args(home({ "config.toml": pin("kimi.com"), region: "global\n" }))).toEqual(["login", "--region", "mainland-cn"])
    // a host raea doesn't know: no --region, so Kimi keeps the system it's pinned to
    expect(await args(home({ "config.toml": pin("example.org") }))).toEqual(["login"])
  })

  it("otherwise signs in at the person's earlier pick, then Kimi's marker, then RAEA_KIMI_REGION, then the device's guess", async () => {
    saveRegion("mainland-cn")
    expect(await args(home({ region: "global\n" }))).toEqual(["login", "--region", "mainland-cn"])
    writeFileSync(process.env.RAEA_APP_PREFS!, "{}")
    expect(await args(home({ region: "mainland-cn\n" }))).toEqual(["login", "--region", "mainland-cn"])
    expect(await args(home(), undefined, {}).then((a) => a.slice(0, 2))).toEqual(["login", "--region"])
    process.env.RAEA_KIMI_REGION = "mainland-cn"
    expect(kimiRegion(undefined, home())).toEqual({ region: "mainland-cn", why: "set" })
    expect(likelyRegion("Asia/Shanghai", "en-US")).toBe("mainland-cn")
    expect(likelyRegion("Europe/London", "zh_CN.UTF-8")).toBe("mainland-cn")
    expect(likelyRegion("America/Los_Angeles", "en_US.UTF-8")).toBe("global")
  })

  it("leaves the old Kimi CLI's login as it is: it has no --region", async () => {
    // a binary of its own: what a kimi's login takes is asked once per binary
    const old = path.join(mkdtempSync(path.join(os.tmpdir(), "raea-acp-kimi-old-")), "kimi")
    copyFileSync(KIMI, old)
    chmodSync(old, 0o755)
    const c: Command = { command: old, args: ["login"], env: { KIMI_CODE_HOME: home(), KIMI_FIXTURE_OLD: "1" } }
    expect((await withRegion(c, "global")).cmd.args).toEqual(["login"])
  })

  it("asks a Kimi whether its login takes --region once, without holding the host up", async () => {
    // a Kimi whose `login --help` is slow (the old CLI took 5 s) and counts each time it's asked
    const dir = mkdtempSync(path.join(os.tmpdir(), "raea-acp-kimi-slow-"))
    const bin = path.join(dir, "kimi")
    writeFileSync(bin, `#!/bin/sh\necho asked >> "${dir}/asked"\nsleep 0.4\necho "--region [global|mainland-cn]"\n`, { mode: 0o755 })
    const c: Command = { command: bin, args: ["login"], env: { KIMI_CODE_HOME: home() } }
    let ticks = 0
    const t = setInterval(() => ticks++, 20)
    const [a, b] = await Promise.all([takesRegion(c), takesRegion(c)])
    clearInterval(t)
    expect([a, b]).toEqual([true, true])
    // the host went on while it answered
    expect(ticks).toBeGreaterThan(5)
    expect(await takesRegion(c)).toBe(true)
    expect(readFileSync(path.join(dir, "asked"), "utf8").trim().split("\n")).toHaveLength(1)
  })

  it("switching system while a login waits stops it and starts one at the other; asked with no pick, the one waiting answers", async () => {
    const h = home()
    const first = await login("kimi", cmd(h), { region: "global" })
    expect(first).toMatchObject({ state: "waiting", region: "global", code: "INTL-2468", url: "https://www.kimi.ai/code/authorize_device?user_code=INTL-2468" })
    // a chat opening on Kimi meanwhile, which picks nothing: the same login, not a second
    expect(await login("kimi", cmd(h))).toBe(first)
    const second = await login("kimi", cmd(h), { region: "mainland-cn" })
    expect(second).toMatchObject({ state: "waiting", region: "mainland-cn", code: "CNCN-1357", url: "https://www.kimi.com/code/authorize_device?user_code=CNCN-1357" })
    expect(first.state).toBe("failed")
    const started = readFileSync(path.join(h, "logins.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { pid: number; region: string })
    expect(started.map((s) => s.region)).toEqual(["global", "mainland-cn"])
    // the first one's process is gone
    await expect.poll(() => alive(started[0].pid)).toBe(false)
    stopLogin("kimi")
    expect(loginState("kimi")).toBeUndefined()
    await expect.poll(() => alive(started[1].pid)).toBe(false)
  })
})

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("Claude's login", () => {
  it("reads its link out of an OSC 8 hyperlink, sees it opened the browser itself and asks for a pasted code", () => {
    const u = "https://claude.com/cai/oauth/authorize?code=true&client_id=x&state=y"
    const p = parse(`Opening browser to sign in…\nIf the browser didn't open, visit: \x1b]8;;${u}\x07${u}\x1b]8;;\x07\nPaste code here if prompted > `)
    expect(p).toMatchObject({ url: u, opened: true, paste: true })
    expect(p.code).toBeUndefined()
  })
})
