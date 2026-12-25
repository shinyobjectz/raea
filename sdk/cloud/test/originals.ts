// Light copies on the agent VM, originals on the farm (server/originals.ts, docs/cloud.feature CL17-CL20): node
// test/originals.ts from sdk/cloud.
// Checked: a light copy the render reads goes as its original by its link (the light copy's own bytes never go); one
// the render doesn't read goes nowhere; a link that has ended, or an entry with no hash, falls back to the original's
// file under footage/originals/; with neither, the light copy is rendered as itself and named for the manifest; the
// original's file is sent by its own hash under the light copy's path; footage/originals/ and the kept light copies
// never go in the tar.

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { excluded, farmBlobs, farmInputs } from "../server/media.ts"
import { lightCopies, originalFile, originalsRecord, recordOriginals, resolveOriginals, settle, withOriginals } from "../server/originals.ts"

const ok = (m: string) => console.log(`ok ${m}`)
const assert = (c: unknown, m: string) => {
  if (!c) throw new Error(`not ok: ${m}`)
}
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex")

const root = mkdtempSync(path.join(tmpdir(), "originals-"))
const put = (rel: string, body: Buffer | string) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), body)
}
// four light copies; a's and b's originals have links, c's link has ended and its original is here, d has nothing
const light = (n: string) => Buffer.alloc(300_000, n)
for (const n of ["a", "b", "c", "d"]) put(`footage/${n}.mp4`, light(n))
put("footage/e.mp4", light("e")) // not a light copy: the agent's own file
put(".raea-cloud/light.txt", "a.mp4\nb.mp4\nfootage/c.mp4\nd.mp4\nmissing.mp4\n")
const A = "a".repeat(64)
const now = 1_000_000_000
put(
  ".raea-cloud/originals.json",
  JSON.stringify({
    "footage/a.mp4": { sha256: A, bytes: 693_000_000, url: "https://r2.example/a?sig=1", expires: now + 86_400_000 },
    "b.mp4": { sha256: "b".repeat(64), url: "https://drive.example/b" },
    "footage/c.mp4": { sha256: "c".repeat(64), bytes: 9, url: "https://r2.example/c", expires: now + 60_000 },
    "footage/d.mp4": { url: "https://r2.example/d" },
  }),
)
const cOrig = Buffer.alloc(5_000_000, "C")
put("footage/originals/c.MOV", cOrig)
put("footage/originals/STATUS", "done")
put("footage/originals/d.mp4.part", "half")

assert(lightCopies(root).join() === "footage/a.mp4,footage/b.mp4,footage/c.mp4,footage/d.mp4", "light.txt read as paths, a name with no file left out")
assert(originalFile(root, "footage/c.mp4")?.endsWith("footage/originals/c.MOV"), "an original's file found by its name, any extension")
assert(originalFile(root, "footage/d.mp4") === null, "a part-fetched original isn't one")
ok("light copies and originals' files found")

const reads = new Set(["footage/a.mp4", "footage/b.mp4", "footage/c.mp4", "footage/d.mp4"])
const r = resolveOriginals(root, (p) => reads.has(p), now)
assert(r.byLink.length === 2, `two by their links (${r.byLink.map((m) => m.path)})`)
const a = r.byLink.find((m) => m.path === "footage/a.mp4")!
assert(a.oid === A && a.size === 693_000_000 && a.href === "https://r2.example/a?sig=1", "a's original: its hash, size and link, under the light copy's path")
const b = r.byLink.find((m) => m.path === "footage/b.mp4")!
assert(b.size === 0 && !("expires" in b), "a size raea cloud doesn't know goes as 0; a link with no end is used")
assert(r.byFile.get("footage/c.mp4")?.endsWith("footage/originals/c.MOV"), "an ended link falls back to the original's file")
assert(r.light.join() === "footage/d.mp4", "no hash and no file: the light copy as itself")
assert(r.why.some((w) => w.startsWith("footage/c.mp4: its link has ended")) && r.why.some((w) => w.startsWith("footage/d.mp4: no hash")), `why each link wasn't used (${r.why})`)
ok("each light copy resolved to its original's link, its file, or itself")

const some = resolveOriginals(root, (p) => p === "footage/a.mp4", now)
assert(some.byLink.length === 1 && !some.byFile.size && !some.light.length, "a light copy the render doesn't read goes nowhere, its original included")
ok("only what the render reads")

const rec = originalsRecord(r)
assert(rec.read.join() === "footage/a.mp4,footage/b.mp4,footage/c.mp4" && rec.light.join() === "footage/d.mp4", "the manifest's record")
ok("the record: read as originals, and as themselves")

writeFileSync(path.join(root, ".raea-cloud/originals.json"), "{not json")
assert(resolveOriginals(root, () => true, now).byLink.length === 0, "a broken map is no map")
writeFileSync(path.join(root, ".raea-cloud/originals.json"), JSON.stringify([1, 2]))
assert(resolveOriginals(root, () => true, now).byLink.length === 0, "an array is no map")
ok("a broken map renders from files or light copies, never crashes")

// the original's file goes to the farm by its own hash, under the light copy's path; the tar's excludes keep
// footage/originals/ and the kept light copies out
put(".raea-cloud/proxies/x.mp4", light("x"))
const held = new Map<string, number>()
const farm = createServer((req, res) => {
  const u = new URL(req.url!, "http://x")
  if (req.method === "POST" && u.pathname === "/v1/blobs/have") {
    let s = ""
    req.on("data", (c) => (s += c)).on("end", () => {
      const objects = (JSON.parse(s).objects ?? []) as { oid: string }[]
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ have: objects.filter((o) => held.has(o.oid)).map((o) => o.oid), links: 1 }))
    })
    return
  }
  const m = /^\/v1\/blobs\/([0-9a-f]{64})$/.exec(u.pathname)
  if (req.method === "PUT" && m) {
    const h = createHash("sha256")
    let n = 0
    req.on("data", (c: Buffer) => (h.update(c), (n += c.length))).on("end", () => {
      if (h.digest("hex") !== m[1]) return void res.writeHead(400).end("wrong hash")
      held.set(m[1], n)
      res.writeHead(200).end()
    })
    return
  }
  res.writeHead(404).end()
})
await new Promise<void>((ok) => farm.listen(0, "127.0.0.1", ok))
const url = `http://127.0.0.1:${(farm.address() as AddressInfo).port}`
const tar = excluded(["./.git", "./out/*", "./.raea-cloud/proxies", "./footage/originals"])
const linked = new Set(r.byLink.map((m) => m.path))
const store = path.join(root, ".hashes.json")
const got = await farmInputs(root, farmBlobs(url, "t"), (p) => tar(p) || linked.has(p), () => {}, store, r.byFile)
farm.close()
assert(got, "the farm has a cache")
const paths = got!.media.map((m) => m.path).sort()
assert(!paths.includes("footage/a.mp4") && !paths.includes("footage/b.mp4"), `light copies with links aren't sent (${paths})`)
assert(!paths.some((p) => p.startsWith("footage/originals/") || p.startsWith(".raea-cloud/proxies/")), `footage/originals/ and the kept light copies stay out (${paths})`)
const c = got!.media.find((m) => m.path === "footage/c.mp4")!
assert(c.oid === sha(cOrig) && c.size === cOrig.length && held.get(c.oid) === cOrig.length, "c goes as its original's bytes, by their hash, under its own path")
const d = got!.media.find((m) => m.path === "footage/d.mp4")!
assert(d.oid === sha(readFileSync(path.join(root, "footage/d.mp4"))), "d, with no original, goes as itself")
ok("an original's file sent in its light copy's place; footage/originals/ and kept light copies never sent")
// the one list the farm gets: what went, with each original by its link in its light copy's place (12-05 review: the
// farm-cache path kept only what went, and the links were dropped while the manifest said they were read)
const went = [{ path: "footage/c.mp4", oid: "c".repeat(64), size: 5 }, { path: "media/logo.png", oid: "d".repeat(64), size: 9 }, { path: "footage/a.mp4", oid: "e".repeat(64), size: 7 }]
const all = withOriginals(went, r)
assert(all.length === 4 && all.filter((m) => m.path === "footage/a.mp4").length === 1, `each path once (${all.map((m) => m.path)})`)
assert((all.find((m) => m.path === "footage/a.mp4") as { href?: string }).href === "https://r2.example/a?sig=1", "the light copy's path carries its original's link")
assert(all.some((m) => m.path === "footage/b.mp4") && all.some((m) => m.path === "media/logo.png"), "the links and the rest, together")
ok("the farm's list holds every original by its link, and what went")

// what a farm can take: one that fetches by link takes them all; an older cache farm, no unknown size; no cache, no file
assert(settle(r, { links: true }) === r, "a farm that fetches by link takes them all")
const older = settle(r, { links: false })
assert(older.byLink.map((m) => m.path).join() === "footage/a.mp4" && older.byFile.size === 1, `an older cache farm: known sizes and files (${older.byLink.map((m) => m.path)})`)
assert(older.light.join() === "footage/d.mp4,footage/b.mp4", `the unknown size light (${older.light})`)
const old = settle(r, null)
assert(old.byLink.map((m) => m.path).join() === "footage/a.mp4", `only a known size by link (${old.byLink.map((m) => m.path)})`)
assert(old.byFile.size === 0 && old.light.join() === "footage/d.mp4,footage/b.mp4,footage/c.mp4", `the rest light (${old.light})`)
assert(old.why.filter((w) => w.includes("no media cache")).length === 1 && old.why.some((w) => w.includes("unknown size")), "and said")
ok("a farm gets only what it says it can take; the rest is recorded light")

// the record: into the manifest and beside the output, only what the render read, cleared when clean
const rec2 = originalsRecord(old)
const man = path.join(root, "out/m.json")
put("out/cut.mp4", "v")
put("out/m.json", JSON.stringify({ frames: [1], sounds: { clips: [{ src: "/farm/cache/named/x/footage/b.mp4" }, { src: "footage/a.mp4" }] } }))
const rc = recordOriginals(path.join(root, "out/cut.mp4"), man, rec2)
assert(rc.failed.length === 0 && rc.files.length === 2, `into both (${rc.files})`)
const mj = JSON.parse(readFileSync(man, "utf8"))
assert(mj.frames[0] === 1 && mj.originals.light.join() === "footage/b.mp4" && mj.originals.read.join() === "footage/a.mp4", `only what it read (${JSON.stringify(mj.originals)})`)
assert(JSON.parse(readFileSync(path.join(root, "out/cut.render.json"), "utf8")).originals.light.join() === "footage/b.mp4", "beside it too")
put("out/still.png", "p")
recordOriginals(path.join(root, "out/still.png"), null, rec2)
const side = path.join(root, "out/still.render.json")
assert(JSON.parse(readFileSync(side, "utf8")).originals.read.join() === "footage/a.mp4", "beside a still, which names no sources: all of it")
recordOriginals(path.join(root, "out/still.png"), null, { read: [], light: [] })
assert(!("originals" in JSON.parse(readFileSync(side, "utf8"))), "a clean render again clears the old record")
assert(recordOriginals(path.join(root, "out/x.png"), null, { read: [], light: [] }).files.length === 0 && !existsSync(path.join(root, "out/x.render.json")), "nothing to record, nothing made")
put("out/bad.json", "[1]")
assert(recordOriginals(path.join(root, "out/cut.mp4"), path.join(root, "out/bad.json"), rec2).failed.join().endsWith("out/bad.json"), "a manifest that isn't an object is said")
ok("every render keeps its record of what it read, a still beside it, and a clean one clears it")

put("footage/day1/take.mp4", light("t"))
put("footage/originals/take.mov", "T")
assert(originalFile(root, "footage/day1/take.mp4") === null, "a light copy in a folder of its own isn't matched by name")
ok("an original's file is matched only for a light copy straight in footage/")
console.log("originals: all ok")
