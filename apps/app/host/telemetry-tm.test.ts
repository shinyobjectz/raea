import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { agentKind, commandOf, errorClass, routeOf, setupResult } from "./telemetry.ts"

// docs/telemetry.feature TM1-TM4 in the app's host (telemetry.ts): kinds and routes, never names; why a turn or a setup
// failed, as a class; crashes before sign-in to /v1/usage/anon with the install id; milestones once an install; an
// update seen at the next start; a render's outcome and an engine crash; the page's events as words only.

type Sent = { url: string; body: { app: Record<string, unknown>; install?: string; session?: string; events: { name: string; data?: Record<string, unknown> }[] } }

async function host(o: { signedIn: boolean; version?: string; home?: string }) {
  vi.resetModules()
  vi.stubEnv("RAEA_TELEMETRY", "1")
  vi.stubEnv("RAEA_APP_VERSION", o.version ?? "")
  const home = o.home ?? mkdtempSync(path.join(tmpdir(), "raea-tm-"))
  vi.stubEnv("HOME", home)
  const sent: Sent[] = []
  vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
    if (u.endsWith("/v1/onboarding")) return new Response(JSON.stringify({ state: { answers: { share_usage: true } } }))
    sent.push({ url: u, body: JSON.parse(String(init?.body)) })
    return new Response(JSON.stringify({ kept: 1, shared: { usage: true, crashes: true } }))
  })
  const t = await import("./telemetry.ts")
  t.start({ token: async () => (o.signedIn ? "tok" : null) })
  if (o.signedIn) await vi.waitFor(() => expect((t as unknown as { flush: unknown }).flush).toBeTruthy())
  return { t, sent, home, names: () => sent.flatMap((s) => s.body.events.map((e) => e.name)), events: () => sent.flatMap((s) => s.body.events) }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("kinds, routes and classes (TM1, TM2)", () => {
  it("names an AI by its kind, never its session id", () => {
    expect(agentKind("c-p-kimi-w-mwiv4m06-tiktok-hq-mwx")).toBe("kimi")
    expect(agentKind("claude-acp")).toBe("claude")
    expect(agentKind("/usr/local/bin/codex-acp")).toBe("codex")
    expect(agentKind("c-a-guru-mwium64r")).toBe("other")
  })
  it("keeps a route up to its second slash", () => {
    expect(routeOf("/host/look/059-project-made.jpg")).toBe("/host/look")
    expect(routeOf("/host/asset/EBCON_MOTION.render.json")).toBe("/host/asset")
    expect(routeOf("/host/shown")).toBe("/host/shown")
    expect(routeOf("/host/emoji3d/tint/a1/1f3ae.webp")).toBe("/host/emoji3d")
  })
  it("says why as a class, and which program wouldn't start by its name", () => {
    const npx = new Error("raea couldn't start npx: spawn C:\\Program Files\\nodejs\\npx.cmd ENOENT")
    expect(errorClass(npx)).toBe("spawn_enoent")
    expect(commandOf(new Error("spawn npx ENOENT"))).toBe("npx")
    expect(commandOf(npx)).toBe("npx")
    expect(setupResult(new Error("spawn npx ENOENT"))).toEqual({ result: "no_node", error: "spawn_enoent", command: "npx" })
    expect(setupResult(new Error("spawn claude-code-acp ENOENT"))).toEqual({ result: "missing_cli", error: "spawn_enoent", command: "claude-code-acp" })
    expect(setupResult(new Error("Authentication required: run claude /login"))).toEqual({ result: "auth_failed", error: "auth" })
    expect(errorClass(new Error("raea render: killed (SIGKILL): out of memory or stopped"))).toBe("killed")
    expect(errorClass(new Error("thread 'main' panicked at src/x.rs:1"))).toBe("panic")
    expect(errorClass(new Error("429 rate limit"))).toBe("rate_limit")
    expect(errorClass(new Error("fetch failed"))).toBe("network")
    // an install or a start a computer refused has its own class (each was "other" before 11-29)
    expect(errorClass(new Error("npm couldn't install @zed-industries/codex-acp (1, EPERM): npm error syscall rename"))).toBe("permission")
    expect(errorClass(new Error("EPERM: operation not permitted, mkdir '~\\.raea'"))).toBe("permission")
    expect(errorClass(new Error("npm couldn't install x (1, SELF_SIGNED_CERT_IN_CHAIN): npm error request failed"))).toBe("certificate")
    expect(errorClass(new Error("npm couldn't install x (1, EBUSY): npm error resource busy or locked"))).toBe("file_locked")
    expect(errorClass(new Error("npm couldn't install x (1, ENOSPC)"))).toBe("no_space")
    expect(errorClass(new Error("npm couldn't install x (1, EINTEGRITY)"))).toBe("integrity")
    expect(errorClass(new Error("npm couldn't install x (1, EBADENGINE): Unsupported engine"))).toBe("node_version")
    expect(errorClass(new Error("npm couldn't install x (1, E404): 404 Not Found"))).toBe("no_package")
    expect(errorClass(new Error("its download stopped: nothing more came in 3 minutes. Check this computer is online and start again"))).toBe("stalled")
    expect(errorClass(new Error("listen EADDRINUSE: address already in use 127.0.0.1:50982"))).toBe("port_in_use")
    expect(setupResult(new Error("'npx' is not recognized as an internal or external command, operable program or batch file."))).toMatchObject({ error: "spawn_enoent" })
    // the wider words still read as they did
    expect(errorClass(new Error("Authentication required: run claude /login"))).toBe("auth")
    expect(errorClass(new Error("something nobody has seen"))).toBe("other")
  })
})

describe("sending (TM1, TM3)", () => {
  it("sends with the install's id and the start's session, routes as routes", async () => {
    const { t, sent } = await host({ signedIn: true })
    await vi.waitFor(async () => (await t.flush(), expect(sent.length).toBeGreaterThan(0)))
    t.tally("/host/look/a.jpg", 10, false)
    t.tally("/host/look/b.jpg", 5, true)
    await t.flush()
    const s = sent.at(-1)!
    expect(s.url).toMatch(/\/v1\/usage$/)
    expect(s.body.install).toMatch(/^[a-f0-9-]{36}$/)
    expect(s.body.session).toBe(t.SESSION)
    expect(s.body.app.internal).toBe(true)
    expect(s.body.events.find((e) => e.name === "features")?.data).toEqual({ routes: { "/host/look": { n: 2, ms: 15, errors: 1 } } })
  })
  it("signed out, sends crash reports alone to /v1/usage/anon, the same install id each start", async () => {
    const { t, sent, home } = await host({ signedIn: false })
    t.setShared({ usage: true, crashes: true })
    t.track("agent_turn", { agent: "claude", ms: 1 })
    t.crash("crash", { message: "raea couldn't start npx: spawn npx ENOENT", where: "host" })
    await t.flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toMatch(/\/v1\/usage\/anon$/)
    expect(sent[0].body.events.map((e) => e.name)).toEqual(["crash"])
    const id = sent[0].body.install
    expect(JSON.parse(readFileSync(path.join(home, ".raea", "install.json"), "utf8")).id).toBe(id)
    const again = await host({ signedIn: false, home })
    again.t.crash("crash", { message: "again" })
    await again.t.flush()
    expect(again.sent[0].body.install).toBe(id)
  })
  it("reports a promise nobody caught as a crash", async () => {
    const { t, sent } = await host({ signedIn: false })
    process.emit("unhandledRejection", new Error("nobody caught me"), Promise.resolve())
    await t.flush()
    expect(sent[0].body.events[0]).toMatchObject({ name: "crash", data: { message: "nobody caught me", where: "rejection" } })
  })
})

describe("what people did (TM4)", () => {
  it("tells a milestone once an install, with the time since raea first ran here", async () => {
    const { t, events, home } = await host({ signedIn: true })
    t.setShared({ usage: true, crashes: true })
    t.milestone("first_project")
    t.milestone("first_project")
    t.milestone("not_a_milestone")
    await t.flush()
    const ms = events().filter((e) => e.name === "milestone")
    expect(ms).toHaveLength(1)
    expect(ms[0].data).toMatchObject({ name: "first_project" })
    expect(typeof ms[0].data!.ms_since_install).toBe("number")
    const later = await host({ signedIn: true, home })
    later.t.setShared({ usage: true, crashes: true })
    later.t.milestone("first_project")
    await later.t.flush()
    expect(later.events().filter((e) => e.name === "milestone")).toHaveLength(0)
  })
  it("sees an update at the next start", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "raea-tm-"))
    mkdirSync(path.join(home, ".raea"), { recursive: true })
    writeFileSync(path.join(home, ".raea", "usage-version.json"), JSON.stringify({ version: "0.1.8" }))
    const { t, events } = await host({ signedIn: true, version: "0.1.9", home })
    await vi.waitFor(async () => (await t.flush(), expect(events().some((e) => e.name === "update")).toBe(true)))
    expect(events().find((e) => e.name === "update")?.data).toEqual({ from: "0.1.8", to: "0.1.9", ok: true })
    t.updateFailed("0.2.0", new Error("downloading 0.2.0: curl: (6) Could not resolve host"))
    await t.flush()
    expect(events().filter((e) => e.name === "update").at(-1)?.data).toEqual({ from: "0.1.9", to: "0.2.0", ok: false, error: "other" })
  })
  it("reports a render's outcome, and a panic as an engine crash", async () => {
    const { t, events } = await host({ signedIn: true })
    t.setShared({ usage: true, crashes: true })
    t.rendered("video", Date.now() - 1000)
    t.rendered("export", Date.now() - 10, new Error("raea render: thread 'main' panicked at engine/render/src/x.rs:12:5\nnote: run with RUST_BACKTRACE"))
    await t.flush()
    const r = events().filter((e) => e.name === "render")
    expect(r.map((e) => [e.data!.kind, e.data!.ok, e.data!.error])).toEqual([["video", true, undefined], ["export", false, "panic"]])
    expect(events().find((e) => e.name === "engine_crash")?.data).toMatchObject({ message: "panicked at engine/render/src/x.rs:12:5", where: "export" })
    expect(events().filter((e) => e.name === "milestone").map((e) => e.data!.name)).toEqual(["first_render_ok"])
  })
  it("takes the page's events as words only", async () => {
    const { t, events } = await host({ signedIn: true })
    t.setShared({ usage: true, crashes: true })
    await t.ask({ op: "event", name: "item_opened", data: { type: "watch", template: "film" } })
    await t.ask({ op: "event", name: "action", data: { name: "tool:trim" } })
    await expect(t.ask({ op: "event", name: "item_opened", data: { type: "/Users/you/Acme/cut.tsx" } })).rejects.toThrow(/one word/)
    await expect(t.ask({ op: "event", name: "app_open", data: {} })).rejects.toThrow(/not a page event/)
    await t.flush()
    expect(events().filter((e) => e.name === "item_opened" || e.name === "action").map((e) => e.data)).toEqual([{ type: "watch", template: "film" }, { name: "tool:trim" }])
  })
})
