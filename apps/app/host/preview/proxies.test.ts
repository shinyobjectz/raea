// host/preview/proxies.ts: the proxy store (raea docs/preview.feature PV3a, PV3b), with makers that write a few bytes.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { ask, clear, drawInBackground, enforce, ensure, held, hold, keptDir, type KeptKind, keptSource, list, type Makers, newest, peaksOf, peek, slot, STORE, sweep } from "./proxies.ts"

let dir: string
let made: string[]
const makers: Makers = {
  thumb: async (s, out) => (made.push(`thumb ${path.basename(s)}`), writeFileSync(out, "x".repeat(100))),
  light: async (s, out) => (made.push(`light ${path.basename(s)}`), writeFileSync(out, "x".repeat(1000))),
  peaks: async (_s, out) => writeFileSync(out, "{}"),
  lod: async () => {
    throw new Error("no")
  },
  still: async (_s, out) => writeFileSync(out, "x"),
  glb: async (_s, out) => writeFileSync(out, "x"),
  film: async (s, out) => (made.push(`film ${path.basename(s)}`), writeFileSync(out, "x".repeat(5000))),
}

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "proxies-"))
  process.env.RAEA_PROXY_STORE = path.join(dir, "store")
  process.env.RAEA_APP_PREFS = path.join(dir, "prefs.json")
  made = []
  delete process.env.RAEA_PROXY_FREE
  // no copy counts as in use unless a test says so: each test's copies are made within the same moment
  process.env.RAEA_PROXY_IN_USE_MS = "0"
})

describe("the proxy store", () => {
  it("a poster for a scene edited since its still: the newest still of it as it was, and whether it is as it is now", async () => {
    const src = path.join(dir, "scene.tsx")
    writeFileSync(src, "v1")
    expect(newest(src, "thumb")).toBeNull()
    const a = await ensure(src, "thumb", { makers, frame: 10 })
    expect(newest(src, "thumb")).toMatchObject({ key: a.key, path: a.path })
    writeFileSync(src, "v2, edited")
    // no still of it as it is now, at any frame: the one of v1 is still the newest there is
    expect(peek(src, "thumb", JSON.stringify([10, "", 0]))).toBeNull()
    const old = newest(src, "thumb")!
    expect(old.path).toBe(a.path)
    expect(old.size).not.toBe(Buffer.byteLength("v2, edited"))
    const b = await ensure(src, "thumb", { makers, frame: 12 })
    expect(newest(src, "thumb")?.key).toBe(b.key)
    expect(newest(src, "light")).toBeNull()
  })

  it("makes a copy once, finds it again, and makes a new one when the source changes", async () => {
    const src = path.join(dir, "take.mp4")
    writeFileSync(src, "footage")
    const a = await ensure(src, "thumb", { makers, project: "p1" })
    const b = await ensure(src, "thumb", { makers })
    expect(b.path).toBe(a.path)
    expect(made).toEqual(["thumb take.mp4"])
    expect(peek(src, "light")).toBeNull()
    writeFileSync(src, "footage, cut again")
    const c = await ensure(src, "thumb", { makers })
    expect(c.path).not.toBe(a.path)
    expect(list().entries.find((e) => e.key === a.key)?.stale).toBe(true)
    expect(sweep()).toMatchObject({ removed: 1, bytes: 100 })
    expect(existsSync(a.path)).toBe(false)
    expect(existsSync(c.path)).toBe(true)
  })

  it("makes two at a time: the last moment's asks first, in the order they were asked", async () => {
    let now = 0
    let most = 0
    const order: number[] = []
    const job = (n: number, when: number) => slot(async () => {
      most = Math.max(most, ++now)
      order.push(n)
      await new Promise((r) => setTimeout(r, 5))
      now--
    }, when)
    // a list's six stills asked together, then another page's two a few seconds on
    await Promise.all([...[1, 2, 3, 4, 5, 6].map((n) => job(n, 1000)), job(7, 9000), job(8, 9000)])
    expect(most).toBe(2)
    expect(order).toEqual([1, 2, 7, 8, 3, 4, 5, 6])
  })
  it("holds while a stage opens, lets go when told, and lapses by itself", () => {
    hold(45_000)
    expect(held()).toBe(true)
    hold(0)
    expect(held()).toBe(false)
    // never longer than a minute, whatever is asked
    hold(10 * 60_000)
    const real = Date.now
    Date.now = () => real() + 61_000
    expect(held()).toBe(false)
    Date.now = real
    hold(0)
  })
  it("keeps how long each preview took to open, and takes nothing that isn't a time", () => {
    ask({ op: "opened", file: "/p/looks.tsx", ms: 3612.4, three: true })
    ask({ op: "opened", file: "/p/x.tsx", ms: Number.NaN })
    ask({ op: "opened", ms: 5 })
    const o = ask({ op: "opens" }).opens!
    expect(o.at(-1)).toMatchObject({ file: "/p/looks.tsx", ms: 3612, three: true })
    expect(o.filter((x) => x.file === "/p/x.tsx")).toEqual([])
  })
  it("asks for one making when two ask at once", async () => {
    const src = path.join(dir, "take.mp4")
    writeFileSync(src, "footage")
    const [a, b] = await Promise.all([ensure(src, "light", { makers }), ensure(src, "light", { makers })])
    expect(a.path).toBe(b.path)
    expect(made).toEqual(["light take.mp4"])
  })

  it("keeps under its limit by dropping what was used longest ago, and clears by project", async () => {
    const files = ["a.mp4", "b.mp4", "c.mp4"].map((n) => path.join(dir, n))
    for (const [i, f] of files.entries()) {
      writeFileSync(f, `footage ${i}`)
      const e = await ensure(f, "light", { makers, project: i === 2 ? "p2" : "p1" })
      // used a day apart, a oldest
      const t = new Date(Date.now() - (3 - i) * 86_400_000)
      utimesSync(e.path, t, t)
    }
    expect(list().bytes).toBe(3000)
    expect(sweep(2500)).toMatchObject({ removed: 1 })
    expect(peek(files[0], "light")).toBeNull()
    expect(peek(files[1], "light")).not.toBeNull()
    expect(clear({ project: "p2" })).toMatchObject({ removed: 1, bytes: 1000 })
    expect(list().entries.map((e) => path.basename(e.source))).toEqual(["b.mp4"])
  })

  it("keeps under its limit as copies are made, without Settings being opened", async () => {
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 2500 }))
    const files = ["a.mp4", "b.mp4", "c.mp4"].map((n) => path.join(dir, n))
    for (const [i, f] of files.entries()) {
      writeFileSync(f, `footage ${i}`)
      const e = await ensure(f, "light", { makers })
      // a and b used earlier than c is made
      if (i < 2) utimesSync(e.path, new Date(Date.now() - (3 - i) * 86_400_000), new Date(Date.now() - (3 - i) * 86_400_000))
    }
    expect(list().bytes).toBeLessThanOrEqual(2500)
    expect(peek(files[0], "light")).toBeNull()
    expect(peek(files[2], "light")).not.toBeNull()
  })

  it("never drops the copy it has just made, even one bigger than the limit", async () => {
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 500 }))
    const src = path.join(dir, "big.mp4")
    writeFileSync(src, "footage")
    const e = await ensure(src, "light", { makers })
    expect(existsSync(e.path)).toBe(true)
  })

  it("drops the one big copy that is over, not the small ones made before it", async () => {
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 600 }))
    const stills = ["a.png", "b.png", "c.png"].map((n) => path.join(dir, n))
    for (const f of stills) {
      writeFileSync(f, "picture")
      await ensure(f, "thumb", { makers })
    }
    const big = path.join(dir, "take.mp4")
    writeFileSync(big, "footage")
    await ensure(big, "light", { makers })
    // the next copy made finds the store over: the 1,000-byte copy goes, the three 100-byte stills stay
    const last = path.join(dir, "d.png")
    writeFileSync(last, "picture")
    await ensure(last, "thumb", { makers })
    expect(peek(big, "light")).toBeNull()
    expect(list().entries.map((e) => path.basename(e.source)).sort()).toEqual(["a.png", "b.png", "c.png", "d.png"])
  })

  it("leaves a copy in use alone, over the limit as it may be", async () => {
    process.env.RAEA_PROXY_IN_USE_MS = "60000"
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 1500 }))
    const files = ["a.mp4", "b.mp4", "c.mp4"].map((n) => path.join(dir, n))
    for (const [i, f] of files.entries()) {
      writeFileSync(f, `footage ${i}`)
      await ensure(f, "light", { makers })
    }
    // all three were made this minute: none is dropped, though they hold twice the limit
    expect(list().entries).toHaveLength(3)
  })

  it("holds a small budget when the disk is low, dropping what was used longest ago", async () => {
    // a low disk, and a budget of 2,500 bytes for the test (the limit, lower than the low-disk budget)
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 2500 }))
    process.env.RAEA_PROXY_FREE = String(500 * 1024 ** 2)
    const files = ["a.mp4", "b.mp4", "c.mp4", "d.mp4"].map((n) => path.join(dir, n))
    for (const [i, f] of files.entries()) {
      writeFileSync(f, `footage ${i}`)
      const e = await ensure(f, "light", { makers })
      // a and b were used days ago; c a moment ago (in use)
      if (i < 2) utimesSync(e.path, new Date(Date.now() - (4 - i) * 86_400_000), new Date(Date.now() - (4 - i) * 86_400_000))
    }
    const l = list()
    expect(l.low).toBe(true)
    expect(l.entries.map((e) => path.basename(e.source)).sort()).toEqual(["c.mp4", "d.mp4"])
  })

  it("clears everything, files it never listed too", async () => {
    const src = path.join(dir, "take.mp4")
    writeFileSync(src, "footage")
    await ensure(src, "thumb", { makers })
    mkdirSync(path.join(STORE(), "light"), { recursive: true })
    writeFileSync(path.join(STORE(), "light", ".dead.part.mp4"), "half a copy")
    expect(clear()).toMatchObject({ removed: 2 })
    expect(readdirSync(path.join(STORE(), "thumb"))).toEqual([])
    expect(readdirSync(path.join(STORE(), "light"))).toEqual([])
  })

  it("drops a copy whose source is gone", async () => {
    const src = path.join(dir, "gone.png")
    writeFileSync(src, "picture")
    const e = await ensure(src, "thumb", { makers })
    rmSync(src)
    expect(sweep().removed).toBe(1)
    expect(existsSync(e.path)).toBe(false)
  })
})

// raea docs/timeline.feature TL10e: the frames drawn for edits and scenes are kept in the store, under its one limit
describe("the frames kept for playing", () => {
  /** a kept file of `bytes`, last played `ago` ms back; a dotfile is one being drawn */
  const keep = (kind: KeptKind, name: string, bytes: number, ago = 0) => {
    mkdirSync(keptDir(kind), { recursive: true })
    const f = path.join(keptDir(kind), name)
    writeFileSync(f, Buffer.alloc(bytes))
    const t = new Date(Date.now() - ago)
    utimesSync(f, t, t)
    return f
  }
  const day = 86_400_000

  it("are listed with the copies, by kind, and counted in what the store holds", async () => {
    const src = path.join(dir, "take.mp4")
    writeFileSync(src, "footage")
    await ensure(src, "light", { makers })
    keep("drafts", "aaa-1.mp4", 300)
    keep("drafts", "aaa-2.mp4", 200)
    keep("frames", "bbb-1.mp4", 400)
    keep("frames", ".bbb-2.part.mp4", 999)
    const l = list()
    expect(l.kept).toEqual({ drafts: { bytes: 500, count: 2 }, frames: { bytes: 400, count: 1 }, notes: { bytes: 0, count: 0 } })
    expect(l.bytes).toBe(1000 + 500 + 400)
    expect(ask({ op: "list" }).kept.frames.count).toBe(1)
  })

  it("go with the copies at the limit, the longest unplayed first, whichever kind it is", async () => {
    const old = keep("drafts", "aaa-1.mp4", 1000, 3 * day)
    const src = path.join(dir, "a.png")
    writeFileSync(src, "picture")
    const still = await ensure(src, "thumb", { makers })
    utimesSync(still.path, new Date(Date.now() - 2 * day), new Date(Date.now() - 2 * day))
    const range = keep("frames", "bbb-1.mp4", 1000, day)
    // 2,100 bytes held, 1,200 allowed: the draft played three days ago goes; the still and the range stay
    expect(sweep(1200)).toMatchObject({ removed: 1, bytes: 1000 })
    expect(existsSync(old)).toBe(false)
    expect(existsSync(still.path)).toBe(true)
    expect(existsSync(range)).toBe(true)
    // with no room at all, the range and the still go too
    expect(sweep(0)).toMatchObject({ removed: 2, bytes: 1100 })
    expect(list().bytes).toBe(0)
  })

  it("are kept under the limit as they are drawn, the one just drawn staying", () => {
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 1500 }))
    const a = keep("frames", "bbb-1.mp4", 1000, 2 * day)
    const b = keep("drafts", "aaa-1.mp4", 1000, day)
    const c = keep("drafts", "aaa-2.mp4", 2000)
    // the draft just drawn is over the limit alone: it stays, and so does everything else until it is played out
    expect(enforce(c)).toMatchObject({ removed: 0 })
    expect([a, b, c].map(existsSync)).toEqual([true, true, true])
    writeFileSync(process.env.RAEA_APP_PREFS!, JSON.stringify({ proxyLimit: 2500 }))
    expect(enforce(c)).toMatchObject({ removed: 2 })
    expect([a, b, c].map(existsSync)).toEqual([false, false, true])
  })

  it("go at the next sweep once the file they were drawn from is gone, under the limit as they are", () => {
    const v4 = path.join(dir, "promo-v4.tsx")
    const scene = path.join(dir, "room.tsx")
    for (const f of [v4, scene]) writeFileSync(f, "export default () => null")
    keptSource("drafts", "aaaaaaaaaaaa", v4)
    keptSource("frames", "bbbbbbbbbbbb", scene)
    const draft = keep("drafts", "aaaaaaaaaaaa-1.mp4", 100)
    const range = keep("frames", "bbbbbbbbbbbb-1.mp4", 100)
    const unknown = keep("frames", "cccccccccccc-1.mp4", 100)
    expect(list().entries).toEqual([])
    expect(sweep()).toMatchObject({ removed: 0 })
    // the version discarded: its draft goes; the scene's range, and one whose file was never noted, stay
    rmSync(v4)
    expect(sweep()).toMatchObject({ removed: 1, bytes: 100 })
    expect([draft, range, unknown].map(existsSync)).toEqual([false, true, true])
  })

  it("are cleared with everything else, and only what Clear takes is made again: nothing else in the store goes", async () => {
    const src = path.join(dir, "take.mp4")
    writeFileSync(src, "footage")
    await ensure(src, "thumb", { makers })
    const d = keep("drafts", "aaa-1.mp4", 300)
    const f = keep("frames", "bbb-1.mp4", 400)
    const drawing = keep("frames", ".bbb-2.part.mp4", 50)
    // a project's clear leaves them: they belong to no project's list
    expect(clear({ project: "p1" }).removed).toBe(0)
    expect(clear()).toMatchObject({ removed: 3, bytes: 100 + 300 + 400 })
    expect([d, f].map(existsSync)).toEqual([false, false])
    // one being drawn now is left to finish
    expect(existsSync(drawing)).toBe(true)
    expect(list().kept).toEqual({ drafts: { bytes: 0, count: 0 }, frames: { bytes: 0, count: 0 }, notes: { bytes: 0, count: 0 } })
  })
})

describe("a sound's peaks", () => {
  it("is the loudest sample of each stretch", () => {
    expect(peaksOf(new Float32Array([0, 0.5, -0.9, 0.1, 0.2, -0.3, 0, 0]), 4)).toEqual([0.5, 0.9, 0.3, 0])
  })
})

describe("a still being drawn when a stage opens", () => {
  it("stops, and is drawn again once the hold lets go", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "raea-hold-"))
    const count = path.join(dir, "count")
    // a raea whose first run never ends by itself (it reads a pipe no one writes) and whose second is done at once
    const bin = path.join(dir, "raea")
    writeFileSync(bin, `#!/bin/sh\necho x >> "${count}"\n[ "$(wc -l < "${count}")" -gt 1 ] && exit 0\nmkfifo "${dir}/never" && exec cat "${dir}/never"\n`)
    chmodSync(bin, 0o755)
    const was = process.env.RAEA_BIN
    process.env.RAEA_BIN = bin
    try {
      const t0 = Date.now()
      const done = drawInBackground(["play", "x.tsx"])
      // the stage opens while it draws: the run starts first, then the hold
      await new Promise((r) => setTimeout(r, 300))
      hold(700)
      await done
      expect(readFileSync(count, "utf8").trim().split("\n")).toHaveLength(2)
      expect(Date.now() - t0).toBeLessThan(5000)
    } finally {
      hold(0)
      process.env.RAEA_BIN = was
      rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)
})

describe("a scene's film (variant film)", () => {
  it("takes its bitrate from the composition's frame: 0.1 bits a pixel a frame, 1080p30 when it doesn't say", async () => {
    const { filmKbps } = await import("./proxies.ts")
    const at = (src: string) => (writeFileSync(path.join(dir, "c.tsx"), src), filmKbps(path.join(dir, "c.tsx")))
    expect(at("export default () => null")).toBe(6221)
    expect(at('registerRoot(() => <Composition id="m" component={A} durationInFrames={90} fps={30} width={960} height={540} />)')).toBe(1555)
    expect(at("export const config = { width: 3840, height: 2160, fps: 60 }")).toBe(16000)
    expect(filmKbps(path.join(dir, "gone.tsx"))).toBe(6221)
  })

  it("is drawn as a draft, beside nothing it wrote, and counted, swept least recently used first, and cleared with the rest", async () => {
    // raea, as the film's maker runs it: its arguments kept, its picture written, a manifest beside it
    const bin = path.join(dir, "raea")
    writeFileSync(bin, `#!/bin/sh\necho "$@" >> "${dir}/args"\nout=""; prev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done\nprintf 'film' > "$out"\nprintf '{}' > "\${out%.mp4}.render.json"\n`)
    chmodSync(bin, 0o755)
    const was = process.env.RAEA_BIN
    process.env.RAEA_BIN = bin
    try {
      const scene = path.join(dir, "room.tsx")
      writeFileSync(scene, "v1")
      const a = await ensure(scene, "film")
      // an average bitrate from the frame, never constant quality: CQ has no ceiling on grain (351 Mbit/s at 1080p30)
      expect(readFileSync(path.join(dir, "args"), "utf8")).toMatch(/^render .*room\.tsx -o .*\.part\.mp4 --kbps 6221\n$/)
      // only the picture is kept
      expect(readdirSync(path.dirname(a.path))).toEqual([path.basename(a.path)])
      expect(list().entries.map((e) => [e.variant, e.bytes])).toEqual([["film", 4]])
      // an earlier state's film goes once the new one is in
      writeFileSync(scene, "v2, moved the lamp")
      const b = await ensure(scene, "film")
      const { dropEarlier } = await import("./proxies.ts")
      expect(dropEarlier(scene, "film", b.key)).toEqual({ removed: 1, bytes: 4 })
      expect(list().entries.map((e) => e.key)).toEqual([b.key])
      // under a limit: swept like any copy; and Clear takes it
      writeFileSync(path.join(dir, "a.png"), "png")
      await ensure(path.join(dir, "a.png"), "thumb", { makers })
      expect(sweep(100).removed).toBeGreaterThan(0)
      await ensure(scene, "film")
      expect(clear().removed).toBeGreaterThan(0)
      expect(list().entries).toEqual([])
    } finally {
      process.env.RAEA_BIN = was
    }
  })
})
