import { useEffect, useRef } from "react"
import type { BuildError, FrameMessage, PageMessage } from "./protocol"

// The page's side of sandboxed code: the frame (artifact.html, src/artifacts/frame.ts), its build asked of the host
// (host/artifact.ts: an artifact's file by `src`, a plugin's contribution by `plugin` and `id`) and handed to the
// frame, a long poll for the next version while it's shown (hot reload), and each call the frame makes answered by
// `answer`. The frame fetches no code itself, and reaches only the network its build names.

export type Target = { src: string } | { plugin: string; id: string }
type Built = { version: number; code?: string; css?: string; error?: BuildError; network?: string[] }
export type Answer = { ok: true; value: unknown } | { ok: false; error: string }

async function hostCall<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/host/artifact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(await res.text())
  return (await res.json()) as T
}

export function SandboxFrame({ target, follow = true, answer, className, title, testid, inbox }: { target: Target; follow?: boolean; answer: (call: string, args: unknown[]) => Answer; className?: string; title: string; testid: string; /** set to how the page sends the frame a message (a stage tool's events), while it runs */ inbox?: { current: ((m: PageMessage) => void) | null } }) {
  const frame = useRef<HTMLIFrameElement>(null)
  // the latest answerer, so the listener below is installed once a frame
  const now = useRef(answer)
  now.current = answer
  const key = JSON.stringify(target)

  useEffect(() => {
    const t = JSON.parse(key) as Target
    const has = "src" in t ? !!t.src : !!t.plugin
    let stopped = false
    let version = -1
    const post = (m: PageMessage) => frame.current?.contentWindow?.postMessage(m, "*")
    const send = (b: Built, first: boolean) => {
      version = b.version
      if (b.error) post({ type: "raea:error", version: b.version, error: b.error })
      else if (b.code !== undefined) post({ type: first ? "raea:load" : "raea:hmr", version: b.version, code: b.code, css: b.css ?? "", network: b.network ?? [] })
    }
    const fail = (e: Error) => post({ type: "raea:error", version: Math.max(version, 0), error: { message: e.message } })
    const loop = async () => {
      while (!stopped && follow && has) {
        try {
          const n = await hostCall<{ version: number }>({ op: "next", ...t, version })
          if (stopped) return
          if (n.version !== version) send(await hostCall<Built>({ op: "bundle", ...t }), false)
        } catch (e) {
          if (stopped) return
          fail(e as Error)
          await new Promise((ok) => setTimeout(ok, 2000))
        }
      }
    }
    const onMessage = (e: MessageEvent<FrameMessage>) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const d = e.data
      if (d?.type === "raea:ready") {
        if (!has) return post({ type: "raea:error", version: 0, error: { message: "nothing to run: no source file" } })
        hostCall<Built>({ op: "bundle", ...t }).then((b) => (send(b, true), void loop()), fail)
      } else if (d?.type === "raea:call") {
        let r: Answer
        try {
          r = now.current(d.call, Array.isArray(d.args) ? d.args : [])
        } catch (err) {
          r = { ok: false, error: (err as Error).message }
        }
        post(r.ok ? { type: "raea:answer", id: d.id, ok: true, value: r.value } : { type: "raea:answer", id: d.id, ok: false, error: r.error })
      }
    }
    window.addEventListener("message", onMessage)
    if (inbox) inbox.current = post
    return () => {
      stopped = true
      window.removeEventListener("message", onMessage)
      if (inbox?.current === post) inbox.current = null
    }
  }, [key, follow])

  return <iframe ref={frame} title={title} data-testid={testid} src="/artifact.html" sandbox="allow-scripts" tabIndex={follow ? undefined : -1} className={className} />
}
