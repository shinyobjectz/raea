import { createHash } from "node:crypto"
import { createReadStream, statSync } from "node:fs"
import { open } from "node:fs/promises"
import { API } from "../auth.ts"

// raea-api for libraries (apps/site/api src/library/), asked with this machine's device token, and storage for the
// thumbnails and fragments the indexer makes (src/storage.ts: by sha256, one presigned PUT or 64 MB+ parts).

export type Token = () => Promise<string | null>

export function client(token: Token) {
  /** `ms`: how long to wait for raea-api (a minute unless said; the Library's listing waits less, so this computer's
   *  libraries aren't held behind it) */
  async function call<T>(method: string, path: string, body?: unknown, ms = 60_000): Promise<T> {
    const t = await token()
    if (!t) throw new Error("Sign in to raea first (Settings → Account).")
    const r = await fetch(`${API()}${path}`, {
      method,
      headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    }).catch((e: Error) => {
      throw new Error(`Can't reach ${new URL(API()).host}: ${e.message}`)
    })
    const j = (await r.json().catch(() => ({}))) as T & { message?: string; error?: string }
    if (!r.ok) throw Object.assign(new Error(j.message ?? j.error ?? `${path}: ${r.status}`), { status: r.status, code: j.error })
    return j
  }

  /** A file into the person's storage (unless it's there); its sha256. */
  async function put(file: string): Promise<string> {
    const sha = await sha256(file)
    const size = statSync(file).size
    const ask = await call<{ exists?: boolean; url?: string; upload_id?: string; part_size?: number; parts?: { n: number; url: string }[] }>("POST", "/v1/storage/uploads", { sha256: sha, size })
    if (ask.exists) return sha
    const f = await open(file)
    try {
      if (ask.url) {
        const res = await fetch(ask.url, { method: "PUT", body: await f.readFile() })
        if (!res.ok) throw new Error(`upload: ${res.status}`)
        await call("POST", "/v1/storage/uploads/complete", { sha256: sha })
      } else if (ask.parts) {
        const done: { n: number; etag: string }[] = []
        for (const p of ask.parts) {
          const buf = Buffer.alloc(Math.min(ask.part_size!, size - (p.n - 1) * ask.part_size!))
          await f.read(buf, 0, buf.length, (p.n - 1) * ask.part_size!)
          const res = await fetch(p.url, { method: "PUT", body: buf })
          if (!res.ok) throw new Error(`part ${p.n}: ${res.status}`)
          done.push({ n: p.n, etag: res.headers.get("etag")! })
        }
        await call("POST", "/v1/storage/uploads/complete", { sha256: sha, upload_id: ask.upload_id, parts: done })
      }
    } finally {
      await f.close()
    }
    return sha
  }

  return { call, put, signedIn: async () => !!(await token()) }
}

export type Client = ReturnType<typeof client>

export const sha256 = (file: string) =>
  new Promise<string>((ok, no) => {
    const h = createHash("sha256")
    createReadStream(file).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", no)
  })
