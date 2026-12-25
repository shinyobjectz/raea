// raea cloud's search words, on each workspace's server (../library.py keeps it up): every call but
// /healthz carries Authorization: Bearer RAEA_INGEST_TOKEN.
//   POST /v1/embed {texts}             search words as query vectors: {model, vectors} (f16 base64)
//   GET  /healthz
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { MODEL, queryVectors } from "./cloud.ts"

const TOKEN = process.env.RAEA_INGEST_TOKEN ?? ""

const send = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
const read = (req: IncomingMessage) =>
  new Promise<string>((ok, fail) => {
    let b = ""
    req.on("data", (c) => (b += c)).on("end", () => ok(b)).on("error", fail)
  })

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
    return send(res, 404, { error: `no route ${req.method} ${req.url}` })
  } catch (e) {
    const err = e as Error
    console.error("raea-cloud-index:", err.message)
    return send(res, 500, { error: err.message.slice(0, 400) })
  }
}).listen(Number(process.env.PORT ?? 8080), "0.0.0.0", () => console.log("raea cloud indexer ready"))
