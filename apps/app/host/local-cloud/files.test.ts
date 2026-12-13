// A local workspace's file links answered from disk (files.ts): what a link asks for, the file it names, the small
// copy handed back, and the bytes sent in ranges.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import type { IncomingMessage, ServerResponse } from "node:http"
import { describe, expect, it } from "vitest"
import { asked, found, serveFile, small } from "./files.ts"

const ID = "file-0123456789abcdef01234567"
function bucket(type: string, bytes: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-files-"))
  const at = path.join(dir, "files", "bots", "raea_library")
  mkdirSync(at, { recursive: true })
  writeFileSync(path.join(at, ID), Buffer.alloc(bytes, 7))
  writeFileSync(path.join(at, `${ID}.r2meta.json`), JSON.stringify({ size: bytes, httpMetadata: { contentType: type } }))
  return dir
}
function answer(method = "GET", range?: string) {
  const body = new PassThrough()
  const chunks: Buffer[] = []
  body.on("data", (c) => chunks.push(c))
  const head: Record<string, unknown> = {}
  const res = Object.assign(body, {
    statusCode: 200,
    setHeader: (k: string, v: unknown) => void (head[k] = v),
    writeHead(code: number, h: Record<string, unknown>) { res.statusCode = code; Object.assign(head, h) },
  }) as unknown as ServerResponse & { statusCode: number }
  const done = new Promise<Buffer>((ok) => body.on("end", () => ok(Buffer.concat(chunks))))
  return { req: { method, headers: range ? { range } : {} } as unknown as IncomingMessage, res, head, done }
}

describe("a local workspace's file link", () => {
  it("is read as its bot, its file and what the Worker signed, without what the host adds", () => {
    expect(asked(`/f/raea_library/${ID}?exp=9&sig=ab&thumb=1`)).toEqual({ bot: "raea_library", id: ID, signed: `/f/raea_library/${ID}?exp=9&sig=ab`, want: "thumb" })
    expect(asked(`/f/raea_library/${ID}?exp=9&sig=ab&light=1`)?.want).toBe("light")
    expect(asked(`/f/raea_library/${ID}?exp=9&sig=ab`)?.want).toBeNull()
    expect(asked("/f/../etc/passwd")).toBeNull()
    expect(asked("/v1/run-tools/x/y")).toBeNull()
  })

  it("hands a video's thumbnail and light copy to the makers under a name that says its kind", async () => {
    const dir = bucket("video/mp4", 9 * 1024 * 1024)
    const a = asked(`/f/raea_library/${ID}?exp=9&sig=ab&thumb=1`)!
    const f = found(dir, a)!
    const seen: string[] = []
    const make = (async (src: string, variant: string) => (seen.push(`${variant} ${path.extname(src)}`), { path: path.join(dir, `made-${variant}.jpg`) })) as never
    expect(await small(dir, a, f, make)).toEqual({ file: path.join(dir, "made-thumb.jpg"), type: "image/jpeg" })
    expect((await small(dir, { ...a, want: "light" }, f, make))?.type).toBe("video/mp4")
    expect(seen).toEqual(["thumb .mp4", "light .mp4"])
  })

  it("sends the original when it's small already, isn't a picture or a video, or the copy can't be made", async () => {
    const never = (async () => { throw new Error("asked to make one") }) as never
    const pic = bucket("image/png", 50 * 1024)
    expect(await small(pic, asked(`/f/raea_library/${ID}?thumb=1`)!, found(pic, { bot: "raea_library", id: ID })!, never)).toBeNull()
    const sound = bucket("audio/wav", 5 * 1024 * 1024)
    expect(await small(sound, asked(`/f/raea_library/${ID}?thumb=1`)!, found(sound, { bot: "raea_library", id: ID })!, never)).toBeNull()
    const clip = bucket("video/mp4", 1024 * 1024)
    expect(await small(clip, asked(`/f/raea_library/${ID}?light=1`)!, found(clip, { bot: "raea_library", id: ID })!, never)).toBeNull()
    const big = bucket("video/mp4", 9 * 1024 * 1024)
    expect(await small(big, asked(`/f/raea_library/${ID}?thumb=1`)!, found(big, { bot: "raea_library", id: ID })!, never)).toBeNull()
  })

  it("is sent from disk in the range asked, and only when the Worker says the link is good", async () => {
    const dir = bucket("video/mp4", 4096)
    const asks: string[] = []
    const o = { dir, allowed: async (s: string) => (asks.push(s), s.includes("sig=ok")) }
    const part = answer("GET", "bytes=10-19")
    expect(await serveFile(o, part.req, part.res, `/f/raea_library/${ID}?exp=9&sig=ok`)).toBe(true)
    expect((await part.done).length).toBe(10)
    expect(part.res.statusCode).toBe(206)
    expect(part.head["content-range"]).toBe("bytes 10-19/4096")
    expect(part.head["content-type"]).toBe("video/mp4")
    const bad = answer()
    expect(await serveFile(o, bad.req, bad.res, `/f/raea_library/${ID}?exp=9&sig=no`)).toBe(false)
    expect(asks).toEqual([`/f/raea_library/${ID}?exp=9&sig=ok`, `/f/raea_library/${ID}?exp=9&sig=no`])
    const gone = answer()
    expect(await serveFile(o, gone.req, gone.res, "/f/raea_library/file-ffffffffffffffffffffffff?sig=ok")).toBe(false)
  })
})
