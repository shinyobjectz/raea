import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir, hostname } from "node:os"
import path from "node:path"

// A node's link to raea's relay (raea-platform docs/nodes.feature ND2; the Worker's side is raea-api's relay.ts): one outbound
// WebSocket, so the node needs no open port and works behind any router. Each request the relay sends down is made
// against this node's own server (host/node.ts), unchanged, and its answer streamed back up as it comes, so the host's
// event streams reach the page live. The link reconnects by itself when it drops.
//
// Frames, JSON text: down {t: "req", id, method, path, headers, body?} and {t: "cancel", id}; up {t: "head", id,
// status, headers}, {t: "chunk", id, data}, {t: "end", id}, {t: "error", id, message}. body and data are base64.

const CHUNK = 256 * 1024
// hop-by-hop and the relay's own: never passed to the node's server
const DROP = new Set(["host", "connection", "upgrade", "content-length", "transfer-encoding", "keep-alive", "cf-connecting-ip", "cf-ray", "cf-ipcountry", "cf-visitor", "x-forwarded-proto", "x-real-ip"])

interface Down {
  t: "req" | "cancel"
  id: string
  method?: string
  path?: string
  headers?: Record<string, string>
  body?: string
}

export interface Link {
  close(): void
  /** resolves when the link is up (the first time) */
  ready: Promise<void>
}

/** Keeps a link from this node (`node`, registered on `api`) to its relay, answering from `local`. */
export function link(opts: { api: string; token: string; node: string; local: string; log?: (s: string) => void }): Link {
  const log = opts.log ?? ((s) => console.log(s))
  const url = `${opts.api.replace(/^http/, "ws")}/v1/nodes/${opts.node}/link`
  const inflight = new Map<string, AbortController>()
  let ws: WebSocket | undefined
  let closed = false
  let wait = 1000
  let up!: () => void
  const ready = new Promise<void>((ok) => (up = ok))

  const send = (f: object) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(f))

  async function answer(f: Down) {
    const ac = new AbortController()
    inflight.set(f.id, ac)
    try {
      const headers = Object.fromEntries(Object.entries(f.headers ?? {}).filter(([k]) => !DROP.has(k.toLowerCase())))
      const res = await fetch(opts.local + f.path, { method: f.method, headers, body: f.body ? Buffer.from(f.body, "base64") : undefined, signal: ac.signal })
      const h: Record<string, string> = {}
      res.headers.forEach((v, k) => !DROP.has(k) && (h[k] = v))
      send({ t: "head", id: f.id, status: res.status, headers: h })
      if (res.body)
        for await (const c of res.body as unknown as AsyncIterable<Uint8Array>)
          for (let i = 0; i < c.length; i += CHUNK) send({ t: "chunk", id: f.id, data: Buffer.from(c.subarray(i, i + CHUNK)).toString("base64") })
      send({ t: "end", id: f.id })
    } catch (e) {
      if (!ac.signal.aborted) send({ t: "error", id: f.id, message: (e as Error).message })
    } finally {
      inflight.delete(f.id)
    }
  }

  function connect() {
    if (closed) return
    // Node's WebSocket takes headers, so the device token goes as it does everywhere else, never in the URL
    const s = new WebSocket(url, { headers: { authorization: `Bearer ${opts.token}` } } as unknown as string[])
    ws = s
    s.onopen = () => ((wait = 1000), log(`node linked: ${url}`), up())
    s.onmessage = (m) => {
      const f = JSON.parse(String(m.data)) as Down
      if (f.t === "req") void answer(f)
      else if (f.t === "cancel") inflight.get(f.id)?.abort()
    }
    s.onclose = (e) => {
      for (const ac of inflight.values()) ac.abort()
      inflight.clear()
      if (closed) return
      // revoked: stop, rather than knock forever
      if (e.code === 4001) return void log("node revoked; the link stops")
      log(`node link closed (${e.code}${e.reason ? ` ${e.reason}` : ""}); again in ${wait / 1000} s`)
      setTimeout(connect, wait)
      wait = Math.min(wait * 2, 30_000)
    }
    s.onerror = () => {}
  }
  connect()
  return {
    ready,
    close() {
      closed = true
      ws?.close(1000, "node stopping")
    },
  }
}

/** This machine's node id, registering it on `api` the first time (~/.raea/node.json, RAEA_NODE_FILE overrides). A
 *  node kept for another device (an older sign-in, merged in Settings › Computers since) is registered again for this
 *  one: raea-api answers a device that has a node with that node, so asking again never makes a second. */
export async function nodeId(api: string, token: string, name = hostname().replace(/\.local$/, ""), device?: string): Promise<string> {
  const file = process.env.RAEA_NODE_FILE ?? path.join(homedir(), ".raea/node.json")
  const saved = await readFile(file, "utf8").then((s) => JSON.parse(s) as { id: string; api: string; device?: string; on?: boolean }, () => null)
  if (saved?.id && saved.api === api && (!device || !saved.device || saved.device === device)) return saved.id
  const res = await fetch(`${api}/v1/nodes`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    // the desktop app on any system (its launcher sets RAEA_APP_VERSION) is a desktop; a host started on its own off
    // the Mac is a server
    body: JSON.stringify({ name, kind: process.platform === "darwin" || process.env.RAEA_APP_VERSION ? "desktop" : "server" }),
  })
  if (!res.ok) throw new Error(`registering this node: ${res.status} ${await res.text()}`)
  const { id } = (await res.json()) as { id: string }
  await mkdir(path.dirname(file), { recursive: true })
  // the switch's choice (reach.ts) stays as it was
  await writeFile(file, JSON.stringify({ ...saved, id, api, name, ...(device ? { device } : {}) }, null, 2) + "\n")
  return id
}
