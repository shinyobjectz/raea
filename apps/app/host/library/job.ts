// One cloud index job (raea docs/libraries.feature LB6), run by one of the person's own computers that claimed it
// (service.ts claimJobs, LB6b), or for raea's admins by the cloud indexer (tools/library-index on Cloudflare Containers,
// or apps/site/api test/fake-indexer.mts on this computer): the file a cloud or drive source holds, fetched with the job's own
// token, indexed by the same indexFile the desktop runs, its thumbnails and fragment handed to raea-api with that token,
// and the job reported done or failed with the seconds it took.
//   node host/library/job.ts '{"api": "https://api.raea.io", "job": {"id", "token", "sha256", "kind", "name", "media"}}'

import { createWriteStream, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { client } from "./api.ts"
import { indexFile, type Kind } from "./index-file.ts"

export interface Job { id: string; token: string; sha256: string; kind: Kind; name: string; media: string }

/** The job's file into `dir`: its media URL with the job's token; a redirect (a cloud blob's presigned URL) without it. */
async function fetchMedia(job: Job, dir: string): Promise<string> {
  let r = await fetch(job.media, { headers: { authorization: `Bearer ${job.token}` }, redirect: "manual" })
  if (r.status >= 300 && r.status < 400 && r.headers.get("location")) r = await fetch(r.headers.get("location")!)
  if (!r.ok || !r.body) throw new Error(`media: ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`)
  const file = path.join(dir, `media${path.extname(job.name).slice(0, 8)}`)
  await pipeline(Readable.fromWeb(r.body as import("node:stream/web").ReadableStream), createWriteStream(file))
  return file
}

export async function runJob(api: string, job: Job, log: (s: string) => void = () => {}): Promise<{ ok: boolean; seconds: number; error?: string }> {
  process.env.RAEA_API = api
  const t0 = performance.now()
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-job-${job.sha256.slice(0, 8)}-`))
  const lib = client(async () => job.token)
  let out: { ok: boolean; seconds: number; error?: string }
  try {
    const file = await fetchMedia(job, dir)
    const r = await indexFile(lib, file, job.name, job.sha256, job.kind, (s) => log(`${job.id} ${s}`))
    out = { ok: true, seconds: (performance.now() - t0) / 1000 }
    log(`${job.id} indexed: ${r.segments} segments`)
  } catch (e) {
    out = { ok: false, seconds: (performance.now() - t0) / 1000, error: (e as Error).message }
    log(`${job.id} failed: ${out.error}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  await lib.call("POST", `/v1/libraries/jobs/${job.id}/done`, out).catch((e: Error) => log(`${job.id} report: ${e.message}`))
  return out
}

// only when this file is what was run (node host/library/job.ts, or tools/library-index's job.mjs bundle of it): bundled
// into the desktop's host.mjs since LB6b, import.meta.main is the host's own and argv[2] its --port, and parsing that
// as the job threw at start, so the packaged app ran with no host
if (import.meta.main && /job\.(ts|mjs)$/.test(process.argv[1] ?? "")) {
  const { api, job } = JSON.parse(process.argv[2] ?? "{}") as { api: string; job: Job }
  const r = await runJob(api, job, (s) => console.log(s))
  process.exit(r.ok ? 0 : 1)
}
