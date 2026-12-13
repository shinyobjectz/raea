import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { store } from "./keep.ts"

// raea's storage stood in for: /v1/storage/uploads answers one address or parts, the PUTs land here, and a part can be
// made to fail a number of times first (a dropped line, a 503)
function stand(o: { part?: number; fail?: Record<string, number[]> } = {}) {
  const got = new Map<string, Buffer>()
  const tries: Record<string, number> = {}
  let completed: unknown
  let busy = 0
  let most = 0
  const held: (() => void)[] = []
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    if (req.method === "PUT" && (most = Math.max(most, ++busy)) > 1) held.splice(0).forEach((answer) => answer())
    req.on("data", (c: Buffer) => chunks.push(c)).on("end", () => {
      const body = Buffer.concat(chunks)
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      if (req.url === "/v1/storage/uploads") {
        const { size } = JSON.parse(body.toString()) as { size: number }
        const part = o.part
        res.setHeader("content-type", "application/json")
        return res.end(JSON.stringify(part && size > part ? { upload_id: "up1", part_size: part, parts: Array.from({ length: Math.ceil(size / part) }, (_, i) => ({ n: i + 1, url: `${base}/put/${i + 1}` })) } : { url: `${base}/put/whole` }))
      }
      if (req.url === "/v1/storage/uploads/complete") {
        completed = JSON.parse(body.toString())
        res.setHeader("content-type", "application/json")
        return res.end("{}")
      }
      const key = req.url!.split("/").pop()!
      const answer = () => {
        busy--
        const n = (tries[key] = (tries[key] ?? 0) + 1)
        const status = o.fail?.[key]?.[n - 1]
        if (status === 0) return req.socket.destroy()
        if (status) return res.writeHead(status).end()
        expect(Number(req.headers["content-length"])).toBe(body.length)
        got.set(key, body)
        res.setHeader("etag", `"${createHash("md5").update(body).digest("hex")}"`)
        res.end()
      }
      // until two PUTs were in flight, a part waits for the next: a busy runner can't answer each before the next comes
      if (most > 1 || key === "whole") answer(); else held.push(answer)
    })
  })
  return new Promise<{ api: string; got: typeof got; tries: typeof tries; completed: () => unknown; most: () => number; server: Server }>((ok) =>
    server.listen(0, "127.0.0.1", () => ok({ api: `http://127.0.0.1:${(server.address() as { port: number }).port}`, got, tries, completed: () => completed, most: () => most, server })))
}

const file = (bytes: number) => {
  const f = path.join(mkdtempSync(path.join(tmpdir(), "raea-keep-")), "clip.mp4")
  const b = randomBytes(bytes)
  writeFileSync(f, b)
  return { f, b, sha: createHash("sha256").update(b).digest("hex") }
}

let open: Server | undefined
afterEach(() => void open?.close())

describe("a file kept in raea's storage", () => {
  it("goes up in one PUT with its length said, byte for byte", async () => {
    const s = await stand()
    open = s.server
    const { f, b, sha } = file(300_000)
    expect(await store(s.api, "t", f)).toBe(sha)
    expect(s.got.get("whole")!.equals(b)).toBe(true)
    expect(s.completed()).toEqual({ sha256: sha })
  })

  it("goes up in parts, several at once, each part its own bytes, completed in order", async () => {
    const s = await stand({ part: 100_000 })
    open = s.server
    const { f, b, sha } = file(650_000)
    await store(s.api, "t", f)
    expect(Buffer.concat([1, 2, 3, 4, 5, 6, 7].map((n) => s.got.get(String(n))!)).equals(b)).toBe(true)
    expect(s.got.get("7")!.length).toBe(50_000)
    const done = s.completed() as { sha256: string; upload_id: string; parts: { n: number; etag: string }[] }
    expect(done.upload_id).toBe("up1")
    expect(done.parts.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(done.sha256).toBe(sha)
    expect(s.most()).toBeGreaterThan(1)
  })

  it("sends a part again after a 503 or a dropped line, and only that part", async () => {
    const s = await stand({ part: 100_000, fail: { "2": [503, 0] } })
    open = s.server
    const { f, b } = file(250_000)
    await store(s.api, "t", f, undefined, { pause: 1 })
    expect(s.tries).toEqual({ "1": 1, "2": 3, "3": 1 })
    expect(Buffer.concat([1, 2, 3].map((n) => s.got.get(String(n))!)).equals(b)).toBe(true)
  })

  it("says a refusal at once, and gives up after its tries on a server that stays down", async () => {
    const s = await stand({ fail: { whole: [403] } })
    open = s.server
    await expect(store(s.api, "t", file(1000).f, undefined, { pause: 1 })).rejects.toThrow("upload: 403")
    expect(s.tries.whole).toBe(1)
    s.server.close()
    const d = await stand({ fail: { whole: [500, 500, 500, 500] } })
    open = d.server
    await expect(store(d.api, "t", file(1000).f, undefined, { pause: 1 })).rejects.toThrow("upload: 500")
    expect(d.tries.whole).toBe(4)
  })
})
