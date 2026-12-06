// The cloud indexer's job server, inside its container (Dockerfile): raea-api (through the LibraryIndexer Durable
// Object, src/index.ts) POSTs /run {api, job}, answered 202 at once; jobs run one at a time with the desktop's own
// runner (job.mjs), each reporting to raea-api itself. With nothing to do for IDLE_S the server exits, which stops the
// container, so an idle indexer costs nothing.
import { createServer } from "node:http"
import { runJob } from "./job.mjs"

const IDLE_S = Number(process.env.IDLE_S ?? 60)
const queue = []
let busy = false, idle

function later() {
  clearTimeout(idle)
  idle = setTimeout(() => !busy && !queue.length && process.exit(0), IDLE_S * 1000)
}

async function drain() {
  if (busy) return
  busy = true
  while (queue.length) {
    const { api, job } = queue.shift()
    await runJob(api, job, (s) => console.log(s)).catch((e) => console.error(job.id, e))
  }
  busy = false
  later()
}

createServer((req, res) => {
  if (req.method === "GET") return res.writeHead(200).end(JSON.stringify({ busy, queued: queue.length }))
  let body = ""
  req.on("data", (c) => (body += c)).on("end", () => {
    const b = JSON.parse(body || "{}")
    if (req.url !== "/run" || !b.api || !b.job?.id) return res.writeHead(400).end("POST /run {api, job}")
    queue.push(b)
    res.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ queued: queue.length }))
    void drain()
  })
}).listen(8080, "0.0.0.0", later)
