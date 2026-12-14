import { createHash } from "node:crypto"
import { createReadStream, openAsBlob, statSync } from "node:fs"

// Keeping a node's renders in the person's storage (raea-platform docs/nodes.feature ND3b): a file posted to the feed is uploaded to
// raea's storage by its SHA-256 (raea-api storage.ts: one presigned PUT, or 64 MB+ parts) and its media path is told
// to the node's relay (POST /v1/nodes/:id/media), so the web app plays it from R2 while this machine sleeps, and big
// media stops going through the relay. Listeners are added while the node is linked (reach.ts).

type Posted = (media: string, file: string) => void
const listeners = new Set<Posted>()

/** Called when a file becomes one of the feed's media (acp/hub.ts prepare). */
export const posted = (media: string, file: string) => listeners.forEach((l) => l(media, file))
export const onPosted = (l: Posted) => (listeners.add(l), () => void listeners.delete(l))

export const sha256 = (file: string) =>
  new Promise<string>((ok, no) => {
    const h = createHash("sha256")
    createReadStream(file).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", no)
  })

async function call<T>(api: string, token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${api}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

/** Uploads `file` to storage (unless it's there) and maps the node's `media` path to it. */
export async function keep(opts: { api: string; token: string; node: string }, media: string, file: string): Promise<string> {
  const sha = await store(opts.api, opts.token, file)
  await call(opts.api, opts.token, `/v1/nodes/${opts.node}/media`, { path: media, sha256: sha })
  return sha
}

/** How many of a big file's parts go up at once: R2 takes them in any order, and one at a time left a fast line idle. */
const PARTS_AT_ONCE = 3
/** Tries a part (or a whole small file) gets: a dropped connection or a 5xx no longer starts the whole file again. */
const TRIES = 4
/** The slowest line an upload is given time for (bytes a second), so a connection that hangs ends instead of waiting for good. */
const SLOWEST = 64 * 1024

/** One PUT of `body` to a presigned address, tried again after a dropped connection, a 408, a 429 or a 5xx (a pause
 *  that doubles each time). A refusal (another 4xx: the link ran out, the size is wrong) is said at once. */
async function put(url: string, body: Blob, what: string, pause = 500): Promise<Response> {
  let last = ""
  for (let n = 1; n <= TRIES; n++) {
    try {
      // the file is read from disk as it goes (a Blob over the file, its length known), never held whole in memory
      const res = await fetch(url, { method: "PUT", body, signal: AbortSignal.timeout(60_000 + Math.ceil(body.size / SLOWEST) * 1000) })
      if (res.ok) return res
      last = String(res.status)
      if (res.status < 500 && res.status !== 408 && res.status !== 429) break
    } catch (e) {
      last = (e as Error).message
    }
    if (n < TRIES) await new Promise((ok) => setTimeout(ok, pause * 2 ** (n - 1)))
  }
  throw new Error(`${what}: ${last}`)
}

/** Uploads `file` to the person's storage unless it's there already; its SHA-256 (publish.ts posts by it, with purpose
 *  "publish": a video only to be published, which any plan may upload and raea-api deletes once it's out). Nothing of
 *  the file is held in memory but what is on its way (it was read whole for one PUT, and 64 MB at a time for parts,
 *  sent one after another with no second try: 11-29). */
export async function store(api: string, token: string, file: string, purpose?: "publish", o: { pause?: number; sha?: string } = {}): Promise<string> {
  // (o.sha: the file's hash when its caller already took it, so a 2 GB file isn't read twice: local-cloud/backup.ts)
  const sha = o.sha ?? (await sha256(file))
  const size = statSync(file).size
  const ask = await call<{ exists?: boolean; url?: string; upload_id?: string; part_size?: number; parts?: { n: number; url: string }[] }>(api, token, "/v1/storage/uploads", { sha256: sha, size, purpose })
  if (ask.url) {
    await put(ask.url, await openAsBlob(file), "upload", o.pause)
    await call(api, token, "/v1/storage/uploads/complete", { sha256: sha })
  } else if (ask.parts) {
    const blob = await openAsBlob(file)
    const step = ask.part_size!
    const done: { n: number; etag: string }[] = []
    const left = [...ask.parts]
    const worker = async () => {
      for (let p = left.shift(); p; p = left.shift()) {
        const res = await put(p.url, blob.slice((p.n - 1) * step, Math.min(size, p.n * step)), `part ${p.n}`, o.pause)
        const etag = res.headers.get("etag")
        if (!etag) throw new Error(`part ${p.n}: the storage sent no ETag back`)
        done.push({ n: p.n, etag })
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(PARTS_AT_ONCE, left.length) }, worker))
    } catch (e) {
      left.length = 0 // the others stop after the part they are on
      throw e
    }
    await call(api, token, "/v1/storage/uploads/complete", { sha256: sha, upload_id: ask.upload_id, parts: done.sort((a, b) => a.n - b.n) })
  }
  return sha
}
