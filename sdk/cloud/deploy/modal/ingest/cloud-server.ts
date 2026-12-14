// raea cloud's indexer server on Modal (sdk/cloud/deploy/modal/ingest.py runs it as a web server): every call but
// /healthz carries Authorization: Bearer RAEA_INGEST_TOKEN.
//   POST /v1/index {url, name, kind}   a file at an address anyone can fetch (a Composio download's s3url), indexed
//                                      (cloud.ts fragmentOf): {fragment, posters, seconds}. One at a time a container
//   POST /v1/embed {texts}             search words as query vectors: {model, vectors} (f16 base64)
//   GET  /healthz
import { createWriteStream, mkdtempSync, rmSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { type FragmentKind, fragmentOf, MODEL, queryVectors } from "./cloud.ts"

const TOKEN = process.env.RAEA_INGEST_TOKEN ?? ""
const MAX_BYTES = 2 * 1024 ** 3
const KINDS: FragmentKind[] = ["video", "image", "audio", "doc"]

const send = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
const read = (req: IncomingMessage) =>
  new Promise<string>((ok, fail) => {
    let b = ""
    req.on("data", (c) => (b += c)).on("end", () => ok(b)).on("error", fail)
  })

// indexing is CPU-bound: one file at a time a container (Modal adds containers for more)
let chain: Promise<unknown> = Promise.resolve()
const oneAtATime = <T>(f: () => Promise<T>): Promise<T> => {
  const p = chain.then(f, f)
  chain = p.catch(() => {})
  return p
}

async function download(url: string, dir: string, name: string): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": "raea-ingest/1" } })
  if (!r.ok || !r.body) throw Object.assign(new Error(`couldn't fetch the file: ${r.status}`), { status: 424, fetched: r.status })
  if (Number(r.headers.get("content-length") ?? 0) > MAX_BYTES) throw Object.assign(new Error("the file is over 2 GB"), { status: 413 })
  const file = path.join(dir, path.basename(name).replace(/[^\w.-]+/g, "_").slice(-120) || "file")
  await pipeline(Readable.fromWeb(r.body as never), createWriteStream(file))
  return file
}

createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/healthz") return res.writeHead(200).end("ok")
    if ((req.headers.authorization ?? "").replace(/^Bearer /, "") !== TOKEN || !TOKEN) return send(res, 401, { error: "a raea ingest token is needed" })
    const b = JSON.parse((await read(req)) || "{}")
    if (req.method === "POST" && req.url === "/v1/embed") {
      const words = Array.isArray(b.texts) ? b.texts.filter((t: unknown) => typeof t === "string").slice(0, 16) : []
      if (!words.length) return send(res, 400, { error: "texts is a list of words to search" })
      return send(res, 200, { model: MODEL, vectors: await queryVectors(words) })
    }
    if (req.method === "POST" && req.url === "/v1/index") {
      if (typeof b.url !== "string" || !b.url.startsWith("https://")) return send(res, 400, { error: "url is the file's https address" })
      if (!KINDS.includes(b.kind)) return send(res, 400, { error: `kind is one of ${KINDS.join(", ")}` })
      const name = typeof b.name === "string" && b.name ? b.name : "file"
      const started = Date.now()
      const out = await oneAtATime(async () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), "raea-cloud-index-"))
        try {
          return await fragmentOf(await download(b.url, dir, name), name, b.kind)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      })
      return send(res, 200, { ...out, seconds: (Date.now() - started) / 1000 })
    }
    return send(res, 404, { error: `no route ${req.method} ${req.url}` })
  } catch (e) {
    const err = e as Error & { status?: number; fetched?: number }
    console.error("raea-cloud-index:", err.message)
    return send(res, err.status ?? 500, { error: err.message.slice(0, 400), ...(err.fetched ? { fetched: err.fetched } : {}) })
  }
}).listen(Number(process.env.PORT ?? 8080), "0.0.0.0", () => console.log("raea cloud indexer ready"))
