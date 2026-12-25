// One file indexed as a job of its own (../library.py): node cloud-cli.mjs IN OUT reads {file, name, kind} from IN and
// writes {fragment, posters, seconds} or {error} to OUT. A file of any length: a job has no HTTP request to time out.
import { readFileSync, writeFileSync } from "node:fs"
import { type FragmentKind, fragmentOf } from "./cloud.ts"

const [input, output] = process.argv.slice(2)
const job = JSON.parse(readFileSync(input, "utf8")) as { file: string; name: string; kind: FragmentKind }
const started = Date.now()
try {
  const out = await fragmentOf(job.file, job.name || "file", job.kind, (s) => console.error(`raea-cloud-job: ${s}`))
  writeFileSync(output, JSON.stringify({ ...out, seconds: (Date.now() - started) / 1000 }))
} catch (e) {
  writeFileSync(output, JSON.stringify({ error: (e as Error).message.slice(0, 400) }))
}
