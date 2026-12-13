// raea cloud's videos played in raea's window (docs/app-v3.md). The window's player opens files on this computer, not
// https links (runtime/js media_html.rs file_of), so the page asks the host for a cloud file and gets a path back: the
// file downloaded once into a cache (~/.raea/cache/cloud-media, RAEA_CLOUD_MEDIA overrides), named by its address
// without the query, so a link signed again later is the same file. Only raea cloud's own storage is fetched (its file
// links, R2), over https, up to 4 GB a file, three at a time; a download goes to a .part file and is moved in whole.

import { createHash } from "node:crypto"
import { createWriteStream, existsSync } from "node:fs"
import { mkdir, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

const HOSTS = /(^|\.)(raea\.cloud|raea\.io|r2\.dev|r2\.cloudflarestorage\.com)$/
const MAX = 4 * 1024 ** 3
const AT_ONCE = 3

export function cloudMedia(o: { dir?: string; fetcher?: typeof fetch } = {}) {
  const dir = o.dir ?? process.env.RAEA_CLOUD_MEDIA ?? path.join(homedir(), ".raea", "cache", "cloud-media")
  const get = o.fetcher ?? ((i, init) => fetch(i, init))
  const inflight = new Map<string, Promise<string>>()
  let running = 0
  const waiting: (() => void)[] = []
  const slot = async () => {
    if (running >= AT_ONCE) await new Promise<void>((ok) => waiting.push(ok))
    running++
  }
  const free = () => {
    running--
    waiting.shift()?.()
  }

  /** the file on this computer for a cloud file's address (downloaded the first time) */
  return function media(url: string): Promise<string> {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return Promise.reject(Object.assign(new Error("that isn't an address"), { status: 400 }))
    }
    if (u.protocol !== "https:" || !HOSTS.test(u.hostname)) return Promise.reject(Object.assign(new Error(`raea.app plays raea cloud's files, not ${u.hostname}'s`), { status: 400 }))
    const key = `${u.hostname}${u.pathname}`
    const ext = (/\.(mp4|mov|m4v|webm|mp3|m4a|wav|aac|ogg|flac)$/i.exec(u.pathname)?.[1] ?? "mp4").toLowerCase()
    const file = path.join(dir, `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.${ext}`)
    if (existsSync(file)) return Promise.resolve(file)
    const was = inflight.get(file)
    if (was) return was
    const job = (async () => {
      await slot()
      const part = `${file}.${process.pid}.part`
      try {
        await mkdir(dir, { recursive: true })
        u.hash = ""
        const r = await get(u.toString())
        if (!r.ok || !r.body) throw Object.assign(new Error(`raea cloud answered ${r.status} for that file`), { status: 502 })
        if (Number(r.headers.get("content-length") ?? 0) > MAX) throw Object.assign(new Error("that file is over 4 GB"), { status: 413 })
        let n = 0
        const body = Readable.fromWeb(r.body as never)
        body.on("data", (c: Buffer) => {
          n += c.length
          if (n > MAX) body.destroy(new Error("that file is over 4 GB"))
        })
        await pipeline(body, createWriteStream(part))
        await rename(part, file)
        return file
      } catch (e) {
        await rm(part, { force: true })
        throw e
      } finally {
        free()
        inflight.delete(file)
      }
    })()
    inflight.set(file, job)
    return job
  }
}
