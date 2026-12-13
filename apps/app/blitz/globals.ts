// What the Blitz window lacks that the feed uses: EventSource, and DOMParser below.
// EventSource in raea's Blitz window (docs/app.feature AP5/AP6), which has none, and whose fetch answers a response
// whole: the same events by long poll. The host's /host/acp/events?after=N (host/acp/hub.ts) answers the events from N
// on once there are any, and this asks again from where it got to. Only an EventSource's surface the feed uses:
// onopen (once), onmessage per event, onerror, readyState and close(). In Chrome the real one stays.

type Handler = ((e: { data?: string }) => void) | null

class PolledEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSED = 2
  readyState = 0
  onopen: Handler = null
  onmessage: Handler = null
  onerror: Handler = null
  private after = 0
  constructor(readonly url: string, _init?: { withCredentials?: boolean }) {
    void this.run()
  }
  private async run() {
    while (this.readyState !== 2) {
      let r: Response | undefined
      try {
        r = await fetch(`${this.url}${this.url.includes("?") ? "&" : "?"}after=${this.after}`)
        if (!r.ok) throw new Error(`${r.status}`)
        const { events, next } = (await r.json()) as { events: unknown[]; next: number }
        if (this.readyState === 0) ((this.readyState = 1), this.onopen?.({}))
        this.after = next
        for (const e of events) if (this.readyState !== 2) this.onmessage?.({ data: JSON.stringify(e) })
      } catch {
        // the connection is gone (404): closed, as a server closing the stream; otherwise ask again shortly
        if (r?.status === 404) this.readyState = 2
        this.onerror?.({})
        if (this.readyState !== 2) await new Promise((ok) => setTimeout(ok, 1000))
      }
    }
  }
  close() {
    this.readyState = 2
  }
}

const g = globalThis as { EventSource?: unknown }
if (typeof g.EventSource === "undefined") g.EventSource = PolledEventSource

// DOMParser, which the agent view's markdown pipeline makes at load (rehype-katex, through hast-util-from-dom) and uses
// only for math. The page's DOM has no HTML parser (@raea/ui: innerHTML takes text), so a parsed string is its text.
class TextDOMParser {
  parseFromString(s: string) {
    const body = document.createElement("body")
    body.textContent = s.replace(/<[^>]*>/g, "")
    return { body, documentElement: body, head: null, childNodes: [body] }
  }
}
const d = globalThis as { DOMParser?: unknown }
if (typeof d.DOMParser === "undefined") d.DOMParser = TextDOMParser

// ResizeObserver, which React Flow (the ask's canvas, src/detail/views/AskCanvas.tsx) makes without checking for one.
// Without it in the window: each observed element's size, read a few times a second, calls back when it changes.
class PolledResizeObserver {
  private seen = new Map<Element, { w: number; h: number }>()
  private timer: ReturnType<typeof setInterval> | undefined
  constructor(private readonly cb: (entries: { target: Element; contentRect: { width: number; height: number } }[], o: unknown) => void) {}
  observe(el: Element) {
    this.seen.set(el, { w: -1, h: -1 })
    this.timer ??= setInterval(() => this.check(), 200)
    this.check()
  }
  unobserve(el: Element) {
    this.seen.delete(el)
  }
  disconnect() {
    this.seen.clear()
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }
  private check() {
    const changed: { target: Element; contentRect: { width: number; height: number } }[] = []
    for (const [el, was] of this.seen) {
      const r = el.getBoundingClientRect()
      if (r.width !== was.w || r.height !== was.h) {
        this.seen.set(el, { w: r.width, h: r.height })
        changed.push({ target: el, contentRect: { width: r.width, height: r.height } })
      }
    }
    if (changed.length) this.cb(changed, this)
  }
}
const ro = globalThis as { ResizeObserver?: unknown }
if (typeof ro.ResizeObserver === "undefined") ro.ResizeObserver = PolledResizeObserver
