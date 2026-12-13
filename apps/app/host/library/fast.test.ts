import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { askIndex, cloudDrives, FastIndex, hasRows, indexHome, serveCommand, storedBytes } from "./fast.ts"

// a stand-in for `raea index serve`: ready, then each ask answered by id, an add followed by progress
const fake = `
const rl = require("node:readline").createInterface({ input: process.stdin })
console.log(JSON.stringify({ ev: "ready", home: "/tmp/ixhome", model: "siglip2-p16-224@768" }))
rl.on("line", (l) => {
  const a = JSON.parse(l)
  if (a.op === "add") {
    console.log(JSON.stringify({ id: a.id, ok: true, root: a.path }))
    console.log(JSON.stringify({ ev: "progress", source: "ixf-1", found: 3, done: 3, failed: 0, per_sec: 170, seconds: 0.02, newest: [1, 2, 3], stage: "done" }))
  } else if (a.op === "status") console.log(JSON.stringify({ id: a.id, sources: [{ id: "ixf-1", kind: "folder", root: process.env.FAKE_ROOT }, { id: "ixf-2", kind: "photos", root: "photos:" }], home: "/tmp/ixhome" }))
  else if (a.op === "search") console.log(JSON.stringify({ id: a.id, hits: [{ item: 2, score: 0.2, locator: "/a/cat.jpg" }], rows: 3 }))
  else if (a.op === "quit") process.exit(3)
  else console.log(JSON.stringify({ id: a.id, error: "no op " + a.op }))
})`

describe("the fast index for the page", () => {
  it("asks raea index serve by id, keeps each source's latest progress, and finds thumbnails where the store writes them", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-fast-"))
    const script = path.join(dir, "fake.cjs")
    writeFileSync(script, fake)
    const ix = new FastIndex(() => ({ cmd: process.execPath, args: [script] }))
    const seen: Record<string, unknown>[] = []
    const off = ix.follow((ev) => seen.push(ev))
    expect(await ix.ask({ op: "add", path: "/a" })).toMatchObject({ ok: true, root: "/a" })
    await expect.poll(() => ix.latest.get("ixf-1")?.done).toBe(3)
    expect(seen.map((e) => e.ev)).toEqual(["ready", "progress"])
    expect((await ix.ask({ op: "search", q: "a cat" })).hits).toEqual([{ item: 2, score: 0.2, locator: "/a/cat.jpg" }])
    await expect(ix.ask({ op: "nope" })).rejects.toThrow("no op nope")
    expect(ix.thumbOf(258)).toBe("/tmp/ixhome/thumbs/2/258.jpg")
    // it stopping fails what's waiting, and the next ask starts it again
    await expect(ix.ask({ op: "quit" })).rejects.toThrow(/the indexer stopped \(3\)/)
    expect((await ix.ask({ op: "search", q: "again" })).rows).toBe(3)
    off()
    ix.stop()
  })

  it("runs raea index serve, or a bare build of the crate's example for development", () => {
    expect(serveCommand({})).toEqual({ cmd: "raea", args: ["index", "serve"] })
    expect(serveCommand({ RAEA_BIN: "/x/raea" })).toEqual({ cmd: "/x/raea", args: ["index", "serve"] })
    expect(serveCommand({ RAEA_INDEX_BIN: "/x/fast" })).toEqual({ cmd: "/x/fast", args: ["serve"] })
  })
})

describe("askIndex from the Library's Search", () => {
  it("answers none without starting the indexer while nothing was ever indexed, and asks it once there are rows", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-fast-"))
    const script = path.join(dir, "fake.cjs")
    writeFileSync(script, fake)
    const home = path.join(dir, "home")
    let started = 0
    const ix = new FastIndex(() => (started++, { cmd: process.execPath, args: [script] }))
    expect(hasRows(home)).toBe(false)
    expect(await askIndex({ op: "search", q: "a cat", ifAny: true }, ix, { home })).toEqual({ hits: [], rows: 0 })
    expect(started).toBe(0)
    // a model's vectors file with rows: the indexer is asked, without the flag
    mkdirSync(home, { recursive: true })
    writeFileSync(path.join(home, "siglip2-p16-224-768.f16"), "")
    expect(hasRows(home)).toBe(false)
    writeFileSync(path.join(home, "siglip2-p16-224-768.f16"), Buffer.alloc(1536))
    expect(hasRows(home)).toBe(true)
    expect((await askIndex({ op: "search", q: "a cat", ifAny: true }, ix, { home })).hits).toEqual([{ item: 2, score: 0.2, locator: "/a/cat.jpg" }])
    expect(started).toBe(1)
    ix.stop()
  })

  it("shows an indexed file in Finder only when it is inside one of the index's folders", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-fast-"))
    const script = path.join(dir, "fake.cjs")
    writeFileSync(script, fake)
    const root = path.join(dir, "Pictures")
    mkdirSync(path.join(root, "trip"), { recursive: true })
    writeFileSync(path.join(root, "trip", "car.jpg"), "x")
    writeFileSync(path.join(dir, "elsewhere.jpg"), "x")
    process.env.FAKE_ROOT = root
    const ran: { bin: string; args: string[] }[] = []
    const o = { run: async (c: { bin: string; args: string[] }) => void ran.push(c), platform: "darwin" as const }
    const ix = new FastIndex(() => ({ cmd: process.execPath, args: [script] }))
    const saved = process.env.RAEA_NO_OPEN
    delete process.env.RAEA_NO_OPEN
    try {
      expect(await askIndex({ op: "reveal", locator: path.join(root, "trip", "car.jpg") }, ix, o)).toEqual({ opened: true, file: path.join(root, "trip", "car.jpg") })
      expect(ran).toEqual([{ bin: "/usr/bin/open", args: ["-R", path.join(root, "trip", "car.jpg")] }])
      // outside every folder, through .., missing, a sibling folder that only starts with the root's name, or a Photos asset
      for (const bad of [path.join(dir, "elsewhere.jpg"), `${root}/../elsewhere.jpg`, path.join(root, "gone.jpg"), `${root}2/x.jpg`, "photos:ABC/L0/001", "car.jpg"])
        await expect(askIndex({ op: "reveal", locator: bad }, ix, o)).rejects.toThrow("that file isn't in the Index on this Mac")
      expect(ran).toHaveLength(1)
    } finally {
      if (saved !== undefined) process.env.RAEA_NO_OPEN = saved
      ix.stop()
    }
  })

  it("says how many bytes the index keeps: its database, vectors and thumbnails", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "raea-fast-"))
    mkdirSync(path.join(home, "thumbs", "7"), { recursive: true })
    writeFileSync(path.join(home, "index.db"), Buffer.alloc(4096))
    writeFileSync(path.join(home, "siglip2-p16-224-768.f16"), Buffer.alloc(1536 * 3))
    writeFileSync(path.join(home, "thumbs", "7", "7.jpg"), Buffer.alloc(900))
    expect(await storedBytes(home)).toBe(4096 + 1536 * 3 + 900)
    expect(await storedBytes(path.join(home, "none"))).toBe(0)
  })

  it("finds the index where the store opens it", () => {
    expect(indexHome({ RAEA_INDEX_HOME: "/x/ix" })).toBe("/x/ix")
    expect(indexHome({})).toMatch(/\.raea\/library\/fast$/)
  })
})

describe("cloudDrives", () => {
  it("names the cloud drives mounted under ~/Library/CloudStorage, and none when there are none", () => {
    const home = mkdtempSync(path.join(tmpdir(), "ix-clouds-"))
    expect(cloudDrives(home)).toEqual([])
    const dir = path.join(home, "Library", "CloudStorage")
    for (const n of ["GoogleDrive-someone@example.com", "Dropbox", "OneDrive-Personal", ".hidden", "Other"]) mkdirSync(path.join(dir, n), { recursive: true })
    writeFileSync(path.join(dir, "note.txt"), "")
    expect(cloudDrives(home).sort((a, b) => a.label.localeCompare(b.label))).toEqual([
      { label: "Dropbox", path: path.join(dir, "Dropbox") },
      { label: "Google Drive", path: path.join(dir, "GoogleDrive-someone@example.com") },
      { label: "OneDrive", path: path.join(dir, "OneDrive-Personal") },
      { label: "Other", path: path.join(dir, "Other") },
    ])
  })
})
