// One file indexed as a Modal job (sdk/cloud/deploy/modal/ingest.py index_job): node cloud-cli.mjs IN OUT reads
// {url, name, kind} from IN and writes {fragment, posters, seconds} or {error, fetched?} to OUT. A file of any length:
// a job has no HTTP request to time out, unlike cloud-server.ts's /v1/index.
import { createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { type FragmentKind, fragmentOf } from "./cloud.ts"

const [input, output] = process.argv.slice(2)
const job = JSON.parse(readFileSync(input, "utf8")) as { url: string; name: string; kind: FragmentKind }
const dir = mkdtempSync(path.join(os.tmpdir(), "raea-cloud-job-"))
const started = Date.now()
try {
  const r = await fetch(job.url, { headers: { "user-agent": "raea-ingest/1" } })
  if (!r.ok || !r.body) {
    writeFileSync(output, JSON.stringify({ error: `couldn't fetch the file: ${r.status}`, fetched: r.status }))
  } else {
    const file = path.join(dir, path.basename(job.name || "file").replace(/[^\w.-]+/g, "_").slice(-120) || "file")
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(file))
    const out = await fragmentOf(file, job.name || "file", job.kind, (s) => console.error(`raea-cloud-job: ${s}`))
    writeFileSync(output, JSON.stringify({ ...out, seconds: (Date.now() - started) / 1000 }))
  }
} catch (e) {
  writeFileSync(output, JSON.stringify({ error: (e as Error).message.slice(0, 400) }))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
