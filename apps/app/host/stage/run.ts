// The live stage for a page in a webview (docs/app-tauri.md, "The live stage"). raea's own window drew a composition,
// a game or a model's preview natively inside its page; a webview's picture is its own, so here the engine draws the
// stage in a program of its own and the page is sent its frames:
//
//   POST /host/stage/call    { name: "stage.show" | "stage.seek" | ..., args }   the engine's stage.* call, answered as
//                            the engine answers it ({ value } or { error })
//   GET  /host/stage/frames  the stage as it is drawn, a picture after a picture (multipart/x-mixed-replace: what an
//                            <img> shows as a moving picture in every webview), for as long as the request is open
//
// The program is the engine's raea-page-host with no window, on a page that is one <img data-raea-stage> filling it
// (host/stage/page.ts): every release already ships it, so nothing of the engine changes. It is started by the first
// stage.show, at that show's size (started again when a show asks for another size), driven through its MCP (the
// page's `stage` action for calls, frame_png for frames), and stopped a minute after the last show ended with nobody
// reading frames. One stage, as raea's window had.
import { type ChildProcess, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { createServer } from "node:net"
import path from "node:path"
import { say } from "../../../../zoo/prompts.ts"

export const STAGE_PREFIX = "/host/stage"

/** Where the stage's program and its page are: beside raea (RAEA_BIN), and beside the host (the app's feed/, or this
 *  checkout's host/stage/out); RAEA_STAGE_BIN and RAEA_STAGE_PAGE name others. */
export function stageCommand(env: Record<string, string | undefined> = process.env): { command: string; page: string } | { error: string } {
  const exe = process.platform === "win32" ? "raea-page-host.exe" : "raea-page-host"
  const command = env.RAEA_STAGE_BIN ?? (env.RAEA_BIN ? path.join(path.dirname(env.RAEA_BIN), exe) : "")
  if (!command || !existsSync(command)) return { error: say("err.stage.run.no_program", { program: command || say("err.stage.run.no_bin") }) }
  const page = env.RAEA_STAGE_PAGE ?? [path.join(env.RAEA_FEED_APP ?? "", "stage-page.js"), path.join(import.meta.dirname, "out/page.js")].find((f) => existsSync(f))
  if (!page || !existsSync(page)) return { error: say("err.stage.run.page_not_built") }
  return { command, page }
}

type Answer = { value?: unknown; error?: string }
export interface Stage {
  call(name: string, args: unknown): Promise<Answer>
  /** the next frame as a PNG, or null when nothing is shown */
  frame(): Promise<Buffer | null>
  close(): void
  /** for a check: is the program running */
  running(): boolean
  /** someone started (+1) or stopped (-1) reading frames */
  reading(n: number): void
}

const freePort = () => new Promise<number>((ok, no) => { const s = createServer().once("error", no).listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)) }) })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function liveStage(o: { command?: () => ReturnType<typeof stageCommand>; log?: (line: string) => void; idleMs?: number } = {}): Stage {
  const log = o.log ?? (() => {})
  let run: { child: ChildProcess; port: number; size: string; up: Promise<void> } | null = null
  let showing = false
  let readers = 0
  let idle: ReturnType<typeof setTimeout> | null = null

  async function mcp(port: number, name: string, args: unknown, ms = 30_000): Promise<{ content?: { type: string; text?: string; data?: string }[]; isError?: boolean }> {
    const r = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: AbortSignal.timeout(ms),
    })
    return ((await r.json()) as { result: never }).result
  }

  function stop() {
    if (idle) clearTimeout(idle)
    idle = null
    const r = run
    run = null
    showing = false
    if (r && r.child.exitCode === null) r.child.kill()
  }
  // nothing shown for a minute: the program (its GPU memory, its thread) goes. Whether a page still holds the stream
  // open doesn't keep it: a webview may never close the stream of an image it took off the page (WebKitGTK kept one
  // through a whole soak, 11-25, and the program's 855 MB with it), and a stage showing nothing has no frames to send
  const idleMs = o.idleMs ?? (Number(process.env.RAEA_STAGE_IDLE_MS) || 60_000)
  function rest() {
    if (idle) clearTimeout(idle)
    idle = null
    if (run && !showing) idle = setTimeout(stop, idleMs)
  }

  async function start(size: string): Promise<NonNullable<typeof run>> {
    if (run && run.size === size && run.child.exitCode === null) return run
    stop()
    const c = (o.command ?? stageCommand)()
    if ("error" in c) throw new Error(c.error)
    const port = await freePort()
    // (RAEA_PAGE_HOST unset: this page asks the feed's host for nothing)
    const env = { ...process.env, RAEA_PAGE_MCP_PORT: String(port), RAEA_PAGE_HOST: "" }
    const child = spawn(c.command, [c.page, "--size", size], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true })
    let said = 0
    child.stderr?.on("data", (d: Buffer) => { if (said++ < 40) log(String(d).trimEnd().slice(0, 300)) })
    const mine = { child, port, size, up: Promise.resolve() }
    child.once("exit", (code) => { log(`the stage's program ended (${code})`); if (run === mine) { run = null; showing = false } })
    mine.up = (async () => {
      for (let i = 0; i < 240; i++) {
        if (child.exitCode !== null) throw new Error(say("err.stage.run.ended_at_start", { exit_code: String(child.exitCode) }))
        try { if (await mcp(port, "actions", {}, 2_000)) return } catch { await sleep(250) }
      }
      throw new Error(say("err.stage.run.never_answered"))
    })()
    run = mine
    log(`the stage's program started (${size})`)
    return mine
  }

  return {
    running: () => !!run && run.child.exitCode === null,
    async call(name, args) {
      if (!/^stage\.[a-z]+$/.test(name)) return { error: say("err.stage.run.not_a_call", { name }) }
      const a = (args ?? {}) as { src?: string | null; w?: number; h?: number }
      try {
        if (name === "stage.show" && a.src) {
          const w = Math.max(16, Math.min(4096, Math.round(Number(a.w) || 1280))), h = Math.max(16, Math.min(4096, Math.round(Number(a.h) || 720)))
          const r = await start(`${w}x${h}`)
          await r.up
          showing = true
          rest()
        } else if (!run) {
          // nothing was ever shown: a status says so, the rest have nothing to act on
          if (name === "stage.show") return { value: null }
          if (name === "stage.status") return { value: { showing: null, frame: 0, playing: false, painted: 0, size: [0, 0], error: null } }
          return { error: say("err.stage.run.nothing_on_stage", { name }) }
        }
        const r = run!
        await r.up
        const out = await mcp(r.port, "action", { name: "stage", args: { name, args: a } })
        const text = out?.content?.find((c) => c.type === "text")?.text ?? ""
        if (name === "stage.show" && !a.src) { showing = false; rest() }
        let j: Answer
        try { j = JSON.parse(text) as Answer } catch { return { error: text.slice(0, 300) || `${name}: no answer` } }
        return out.isError ? { error: String(j.error ?? text).slice(0, 300) } : j
      } catch (e) {
        return { error: String((e as Error).message ?? e).slice(0, 300) }
      }
    },
    async frame() {
      const r = run
      if (!r || !showing || r.child.exitCode !== null) return null
      try {
        await r.up
        const out = await mcp(r.port, "frame_png", {}, 10_000)
        const png = out?.content?.find((c) => c.type === "image")?.data
        return png ? Buffer.from(png, "base64") : null
      } catch {
        return null
      }
    },
    close: stop,
    reading(n) {
      readers += n
      rest()
    },
  }
}

async function read(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let n = 0
  for await (const c of req) { n += (c as Buffer).length; if (n > 4 << 20) throw new Error("too large"); chunks.push(c as Buffer) }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown> } catch { return {} }
}

/** The routes above; false when the request isn't one of them. */
export function stageRoute(s: Stage, req: IncomingMessage, res: ServerResponse, ownPage: boolean): boolean {
  const url = new URL(req.url ?? "/", "http://x")
  if (!url.pathname.startsWith(`${STAGE_PREFIX}/`)) return false
  const reply = (status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader("content-type", "application/json")
    res.setHeader("cache-control", "no-store")
    res.end(JSON.stringify(body))
  }
  // the stage runs the person's own compositions, with their files: only raea.app's own page may drive it
  if (!ownPage) return reply(403, { error: "not raea.app's page" }), true
  const op = url.pathname.slice(STAGE_PREFIX.length + 1)
  if (op === "call" && req.method === "POST") {
    void read(req).then((b) => s.call(String(b.name ?? ""), b.args)).then((a) => reply(200, a), (e: Error) => reply(400, { error: e.message }))
    return true
  }
  if (op === "frames" && req.method === "GET") {
    const mark = "raeastage"
    res.statusCode = 200
    res.setHeader("content-type", `multipart/x-mixed-replace; boundary=${mark}`)
    res.setHeader("cache-control", "no-store")
    s.reading(1)
    let open = true
    const done = () => { if (open) { open = false; s.reading(-1) } }
    req.once("close", done)
    res.once("close", done)
    void (async () => {
      let last: Buffer | null = null
      while (open) {
        const png = await s.frame()
        // nothing shown yet (or the program is between shows): the picture already there stays
        if (!png) { await sleep(120); continue }
        if (last && png.equals(last)) { await sleep(15); continue }
        last = png
        const ok = res.write(Buffer.concat([Buffer.from(`--${mark}\r\ncontent-type: image/png\r\ncontent-length: ${png.length}\r\n\r\n`), png, Buffer.from("\r\n")]))
        // a page that reads slower than the stage draws gets the newest frame next, never a queue of old ones
        if (!ok) await new Promise<void>((r) => { const f = () => { res.off("drain", f); res.off("close", f); r() }; res.once("drain", f); res.once("close", f) })
      }
    })()
    return true
  }
  return reply(404, { error: `no stage op ${op}` }), true
}
