// One file indexed as a Modal job (sdk/cloud/deploy/modal/ingest.py index_job): node cloud-cli.mjs IN OUT reads
// {url, name, kind} from IN and writes {fragment, posters, seconds} or {error, fetched?} to OUT. A file of any length:
// a job has no HTTP request to time out, unlike cloud-server.ts's /v1/index.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { download } from "./download.ts"
import { type FragmentKind, fragmentOf } from "./cloud.ts"

const [input, output] = process.argv.slice(2)
const job = JSON.parse(readFileSync(input, "utf8")) as { url: string; name: string; kind: FragmentKind }
const dir = mkdtempSync(path.join(os.tmpdir(), "raea-cloud-job-"))
const started = Date.now()
try {
  const file = await download(job.url, dir, job.name || "file")
  const out = await fragmentOf(file, job.name || "file", job.kind, (s) => console.error(`raea-cloud-job: ${s}`))
  writeFileSync(output, JSON.stringify({ ...out, seconds: (Date.now() - started) / 1000 }))
} catch (e) {
  const err = e as Error & { fetched?: number }
  writeFileSync(output, JSON.stringify({ error: err.message.slice(0, 400), fetched: err.fetched }))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
