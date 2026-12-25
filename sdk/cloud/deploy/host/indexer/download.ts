import { createWriteStream, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

const MiB = 1024 ** 2

/** A second connection can recover a trickling response while the original is still usable.
 * Only race small files with a strong validator. Leave large transfers and slow origins alone
 * after one attempt. Both streams stay inside the job's temporary directory. */
export async function download(url: string, dir: string, name: string, limit = Infinity, windowMs = 30_000): Promise<string> {
  const file = path.join(dir, path.basename(name).replace(/[^\w.-]+/g, "_").slice(-120) || "file")
  const headers = { "user-agent": "raea-ingest/1" }
  const first = new AbortController()
  const second = new AbortController()
  const r = await fetch(url, { headers, signal: first.signal })
  const size = Number(r.headers.get("content-length"))
  if (!r.ok || !r.body) {
    first.abort()
    throw Object.assign(new Error(`couldn't fetch the file: ${r.status}`), { status: 424, fetched: r.status })
  }
  if (size > limit) {
    first.abort()
    throw Object.assign(new Error("the file is over 2 GB"), { status: 413 })
  }
  const out = createWriteStream(file)
  const original = pipeline(Readable.fromWeb(r.body as never), out, { signal: first.signal })
  const tag = r.headers.get("etag")
  if (!tag?.startsWith('"') || r.status !== 200 || !(size > 0 && size <= 64 * MiB) || r.headers.has("content-encoding")) {
    await original
    return file
  }
  const other = file + ".retry"
  const retry = async () => {
    const copy = await fetch(url, { headers: { ...headers, "if-match": tag }, signal: second.signal })
    if (copy.status !== 200 || !copy.body || copy.headers.get("etag") !== tag ||
        Number(copy.headers.get("content-length")) !== size || copy.headers.has("content-encoding")) {
      second.abort()
      throw second.signal.reason
    }
    await pipeline(Readable.fromWeb(copy.body as never), createWriteStream(other), { signal: second.signal })
    return other
  }

  // Check bytes reaching disk so occasional small packets cannot reset an inactivity timeout forever.
  let last = 0
  const primary = original.then(() => file)
  const slow = Promise.withResolvers<null>()
  const timer = setInterval(() => {
    const delta = out.bytesWritten - last
    last = out.bytesWritten
    if (delta < MiB) slow.resolve(null)
  }, windowMs)
  const result = await Promise.race([primary, slow.promise]).finally(() => clearInterval(timer))
  if (result) return result

  const backup = retry()
  try {
    const winner = await Promise.any([primary, backup]).catch((e: AggregateError) => { throw e.errors[0] })
    if (winner === other) {
      first.abort()
      await Promise.allSettled([original])
      renameSync(other, file)
    }
    return file
  } finally {
    second.abort()
    await Promise.allSettled([backup])
    rmSync(other, { force: true })
  }
}
