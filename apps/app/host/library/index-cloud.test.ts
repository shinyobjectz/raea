import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { askIndex, type FastIndex } from "./fast.ts"
import { IndexCloud } from "./index-cloud.ts"

const V = "A".repeat(2048)
type Call = { method: string; path: string; body?: Record<string, unknown> }

/** raea-api as the copy sees it: status says whether the plan keeps a cloud index; rows, search and forget are kept */
function api(o: { signedIn?: boolean; cloud?: boolean | "missing"; rows?: (b: Record<string, unknown>) => unknown; hits?: unknown[]; badThumb?: string } = {}) {
  const calls: Call[] = []
  const puts: string[] = []
  const client = {
    signedIn: async () => o.signedIn ?? true,
    put: async (file: string) => {
      puts.push(file)
      if (file === o.badThumb) throw new Error("upload: 500")
      return `sha-${path.basename(file)}`
    },
    call: async <T,>(method: string, p: string, body?: unknown): Promise<T> => {
      calls.push({ method, path: p, body: body as Record<string, unknown> })
      if (p === "/v1/fast/status") {
        if (o.cloud === "missing") throw Object.assign(new Error("not found"), { status: 404 })
        return { cloud: o.cloud ?? true, model: "siglip2-p16-224@768" } as T
      }
      if (p === "/v1/fast/rows") return (o.rows ? o.rows(body as Record<string, unknown>) : { kept: (body as { rows: unknown[] }).rows.length, skipped: [] }) as T
      if (p === "/v1/fast/search") return { hits: o.hits ?? [] } as T
      return { ok: true } as T
    },
  }
  return { client, calls, puts }
}

/** the indexer's rows op over a fixed list: a picture, a video's two moments (one thumbnail), another picture */
function indexer(rows = [
  { row: 0, item: 7, t: 0, source: "ixf-a", kind: "picture", name: "cat.jpg", taken: 1700000000, thumb: "/ix/thumbs/7/7.jpg", vector: V },
  { row: 1, item: 8, t: 0, source: "ixf-b", kind: "video", name: "dog.mov", taken: null, thumb: "/ix/thumbs/8/8.jpg", vector: V },
  { row: 2, item: 8, t: 4.25, source: "ixf-b", kind: "video", name: "dog.mov", taken: null, thumb: "/ix/thumbs/8/8.jpg", vector: V },
  { row: 3, item: 9, t: 0, source: "ixf-a", kind: "picture", name: "sea.jpg", taken: null, thumb: "/ix/thumbs/9/9.jpg", vector: V },
], o: { noRows?: boolean } = {}) {
  const asked: Record<string, unknown>[] = []
  return {
    asked,
    rows,
    async ask(b: Record<string, unknown>) {
      asked.push(b)
      if (b.op !== "rows" || o.noRows) throw new Error(`no op ${String(b.op)}`)
      const after = b.after as number
      const out = rows.filter((r) => r.row > after).slice(0, b.limit as number)
      return { rows: out, next: out.at(-1)?.row ?? after, model: "siglip2-p16-224@768" }
    },
  }
}

const home = () => mkdtempSync(path.join(tmpdir(), "raea-ixcloud-"))

describe("the Index's copy in raea's cloud (IX10)", () => {
  it("runs only for a signed-in account whose plan keeps one, and trusts the answer for a while", async () => {
    const out = api({ signedIn: false })
    expect(await new IndexCloud(out.client, indexer(), home).enabled()).toBe(false)
    expect(out.calls).toEqual([])
    const free = api({ cloud: false })
    const c = new IndexCloud(free.client, indexer(), home)
    expect(await c.enabled()).toBe(false)
    expect(await c.enabled()).toBe(false)
    expect(free.calls.length).toBe(1)
    // a raea-api from before the routes: as Free
    expect(await new IndexCloud(api({ cloud: "missing" }).client, indexer(), home).enabled()).toBe(false)
    expect(await new IndexCloud(api().client, indexer(), home).enabled()).toBe(true)
  })

  it("sends the indexer's rows with their thumbnails in storage, each file once, and remembers where it got to", async () => {
    const dir = home()
    const a = api()
    const ix = indexer()
    const c = new IndexCloud(a.client, ix, () => dir, "Studio Mac")
    expect(await c.sync()).toBe(4)
    // the video's two moments share one thumbnail
    expect(a.puts.sort()).toEqual(["/ix/thumbs/7/7.jpg", "/ix/thumbs/8/8.jpg", "/ix/thumbs/9/9.jpg"])
    const sent = a.calls.filter((x) => x.path === "/v1/fast/rows")
    expect(sent.length).toBe(1)
    expect(sent[0].body).toMatchObject({ model: "siglip2-p16-224@768", device_name: "Studio Mac" })
    expect((sent[0].body!.rows as { key: string }[]).map((r) => r.key)).toEqual(["7:0", "8:0", "8:4250", "9:0"])
    expect((sent[0].body!.rows as Record<string, unknown>[])[0]).toEqual({ key: "7:0", item: "7", t: 0, kind: "picture", name: "cat.jpg", source: "ixf-a", taken: 1700000000, vector: V, thumb: "sha-7.jpg" })
    expect(JSON.parse(readFileSync(path.join(dir, "cloud.json"), "utf8"))).toEqual({ after: 3, sent: 4 })
    expect(c.state()).toEqual({ after: 3, sent: 4 })
    // nothing new: nothing sent; a new row later goes alone, from where it left off (a new copy reads the file)
    expect(await c.sync()).toBe(0)
    ix.rows.push({ row: 4, item: 10, t: 0, source: "ixf-a", kind: "picture", name: "new.jpg", taken: null, thumb: "/ix/thumbs/10/10.jpg", vector: V })
    const again = new IndexCloud(a.client, ix, () => dir, "Studio Mac")
    expect(await again.sync()).toBe(1)
    expect((a.calls.filter((x) => x.path === "/v1/fast/rows").at(-1)!.body!.rows as { key: string }[]).map((r) => r.key)).toEqual(["10:0"])
    expect(again.state()).toEqual({ after: 4, sent: 5 })
  })

  it("goes a batch at a time, and one sync at a time", async () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({ row: i, item: i, t: 0, source: "s", kind: "picture", name: `${i}.jpg`, taken: null, thumb: `/t/${i}.jpg`, vector: V }))
    const a = api()
    const c = new IndexCloud(a.client, indexer(rows), home)
    const [x, y] = [c.sync(), c.sync()]
    expect(x).toBe(y)
    expect(await x).toBe(450)
    expect(a.calls.filter((k) => k.path === "/v1/fast/rows").map((k) => (k.body!.rows as unknown[]).length)).toEqual([200, 200, 50])
  })

  it("leaves out a row whose thumbnail didn't go up, and stops when the plan no longer keeps a copy", async () => {
    const a = api({ badThumb: "/ix/thumbs/9/9.jpg" })
    const c = new IndexCloud(a.client, indexer(), home)
    expect(await c.sync()).toBe(3)
    expect((a.calls.find((x) => x.path === "/v1/fast/rows")!.body!.rows as { key: string }[]).map((r) => r.key)).toEqual(["7:0", "8:0", "8:4250"])
    // downgraded to Free: raea-api refuses (402); nothing is marked sent and the copy stops asking
    const dir = home()
    const down = api({ rows: () => Promise.reject(Object.assign(new Error("On Free the Index stays on this Mac."), { status: 402 })) })
    const d = new IndexCloud(down.client, indexer(), () => dir)
    await expect(d.sync()).rejects.toThrow(/stays on this Mac/)
    expect(d.state()).toEqual({ after: -1, sent: 0 })
    expect(await d.enabled()).toBe(false)
  })

  it("does nothing with an indexer that has no rows op, or on Free", async () => {
    const a = api()
    expect(await new IndexCloud(a.client, indexer(undefined, { noRows: true }), home).sync()).toBe(0)
    const free = api({ cloud: false })
    const ix = indexer()
    expect(await new IndexCloud(free.client, ix, home).sync()).toBe(0)
    expect(ix.asked).toEqual([])
    expect(free.puts).toEqual([])
  })

  it("reads a saved place it can trust, else starts over", () => {
    const dir = home()
    const c = new IndexCloud(api().client, indexer(), () => dir)
    expect(c.state()).toEqual({ after: -1, sent: 0 })
    writeFileSync(path.join(dir, "cloud.json"), "{not json")
    expect(c.state()).toEqual({ after: -1, sent: 0 })
    writeFileSync(path.join(dir, "cloud.json"), JSON.stringify({ after: 2.5, sent: "x" }))
    expect(c.state()).toEqual({ after: -1, sent: 0 })
  })
})

describe("askIndex with the cloud copy", () => {
  // the indexer: a search answers this computer's hits, and its query's vector when asked; status, remove as the store does
  function ix() {
    const asked: Record<string, unknown>[] = []
    return {
      asked,
      running: true,
      async ask(b: Record<string, unknown>) {
        asked.push(b)
        if (b.op === "search") return { hits: [{ item: 2, score: 0.31, t: 0, source: "ixf-a", kind: "picture", name: "cat.jpg", locator: "/a/cat.jpg" }, { item: 3, score: 0.12, t: 0, source: "ixf-a", kind: "picture", name: "box.jpg", locator: "/a/box.jpg" }], rows: 2, ...(b.vector ? { vector: V } : {}) }
        if (b.op === "status") return { sources: [{ id: "ixf-a", kind: "folder", root: "/a" }], rows: 2, home: "/tmp/none" }
        if (b.op === "remove") return { ok: true }
        if (b.op === "rows") return { rows: [], next: b.after, model: "m" }
        throw new Error(`no op ${String(b.op)}`)
      },
    }
  }
  const cloudHits = [
    { device: "d-air", device_name: "Air", item: "41", t: 0, kind: "picture", name: "beach.jpg", score: 0.27, thumb_url: "https://r2.example/t/41", mine: false },
    { device: "d-air", device_name: "Air", item: "42", t: 2, kind: "video", name: "surf.mov", score: 0.05, thumb_url: null, mine: false },
  ]

  it("puts the account's other Macs' hits among this Mac's by score, each saying which Mac it's on", async () => {
    const i = ix()
    const a = api({ hits: cloudHits })
    const copy = new IndexCloud(a.client, i, home)
    const r = (await askIndex({ op: "search", q: "the sea", k: 10, cloud: true }, i as unknown as FastIndex, { home: home(), copy })) as { hits: Record<string, unknown>[]; cloudHits: number }
    expect(i.asked[0]).toEqual({ op: "search", q: "the sea", k: 10, vector: true })
    expect(a.calls.find((x) => x.path === "/v1/fast/search")!.body).toEqual({ vector: V, k: 10, others: true })
    expect(r.hits.map((h) => [h.name, h.mac ?? null])).toEqual([["cat.jpg", null], ["beach.jpg", "Air"], ["box.jpg", null], ["surf.mov", "Air"]])
    expect(r.hits[1]).toMatchObject({ item: -1, locator: "cloud:d-air:41", thumb: "https://r2.example/t/41", kind: "picture" })
    expect(r.hits[3]).toMatchObject({ item: -2, t: 2, thumb: null })
    expect(r.cloudHits).toBe(2)
    expect(r).not.toHaveProperty("vector")
  })

  it("shows a picture both Macs have (iCloud Photos on each) once, as this Mac's", async () => {
    const i = ix()
    // the Air has cat.jpg too: the same vector, so the same score to f16's precision; a same-named other picture stays
    const same = { device: "d-air", device_name: "Air", item: "50", t: 0, kind: "picture", name: "cat.jpg", score: 0.3108, thumb_url: "https://r2.example/t/50", mine: false }
    const other = { ...same, item: "51", score: 0.2 }
    const copy = new IndexCloud(api({ hits: [same, other, ...cloudHits] }).client, i, home)
    const r = (await askIndex({ op: "search", q: "a cat", k: 10, cloud: true }, i as unknown as FastIndex, { home: home(), copy })) as { hits: Record<string, unknown>[]; cloudHits: number; cloudSame: number }
    expect(r.hits.map((h) => [h.name, h.mac ?? null, h.score])).toEqual([["cat.jpg", null, 0.31], ["beach.jpg", "Air", 0.27], ["cat.jpg", "Air", 0.2], ["box.jpg", null, 0.12], ["surf.mov", "Air", 0.05]])
    expect([r.cloudHits, r.cloudSame]).toEqual([3, 1])
  })

  it("asks only this Mac without cloud (the Library's Search), on Free, or when the cloud doesn't answer", async () => {
    const i = ix()
    const a = api({ hits: cloudHits })
    const copy = new IndexCloud(a.client, i, home)
    const plain = (await askIndex({ op: "search", q: "x", k: 10 }, i as unknown as FastIndex, { home: home(), copy })) as { hits: unknown[] }
    expect(i.asked[0]).toEqual({ op: "search", q: "x", k: 10 })
    expect(plain.hits.length).toBe(2)
    const free = ix()
    await askIndex({ op: "search", q: "x", cloud: true }, free as unknown as FastIndex, { home: home(), copy: new IndexCloud(api({ cloud: false }).client, free, home) })
    expect(free.asked[0]).toEqual({ op: "search", q: "x" })
    const down = ix()
    const broken = api()
    broken.client.call = (async (m: string, p: string, b?: unknown) => {
      if (p === "/v1/fast/search") throw new Error("Can't reach api.raea.io: offline")
      return api().client.call(m, p, b)
    }) as typeof broken.client.call
    const r = (await askIndex({ op: "search", q: "x", cloud: true }, down as unknown as FastIndex, { home: home(), copy: new IndexCloud(broken.client, down, home) })) as { hits: unknown[]; cloudError: string }
    expect(r.hits.length).toBe(2)
    expect(r.cloudError).toMatch(/offline/)
  })

  it("says in status how much went to the cloud, and takes a removed source's rows out of it", async () => {
    const i = ix()
    const dir = home()
    const a = api()
    const copy = new IndexCloud(a.client, i, () => dir)
    writeFileSync(path.join(dir, "cloud.json"), JSON.stringify({ after: 9, sent: 10 }))
    const s = (await askIndex({ op: "status" }, i as unknown as FastIndex, { home: home(), copy })) as { cloud: { sent: number } | null }
    expect(s.cloud).toEqual({ sent: 10 })
    // and a status starts a copy of what's new
    await expect.poll(() => i.asked.some((b) => b.op === "rows")).toBe(true)
    await askIndex({ op: "remove", source: "ixf-a" }, i as unknown as FastIndex, { home: home(), copy })
    expect(a.calls.find((x) => x.path === "/v1/fast/forget")!.body).toEqual({ source: "ixf-a" })
    const off = ix()
    expect(((await askIndex({ op: "status" }, off as unknown as FastIndex, { home: home(), copy: new IndexCloud(api({ cloud: false }).client, off, home) })) as { cloud: unknown }).cloud).toBeNull()
  })
})
