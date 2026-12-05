// Light copies on the box, originals on the farm (server/originals.ts, docs/cloud.feature CL17-CL20): node
// test/originals.ts from sdk/cloud.
// Checked: a light copy the render reads goes as its original by its link (the light copy's own bytes never go); one
// the render doesn't read goes nowhere; a link that has ended, or an entry with no hash, falls back to the original's
// file under footage/originals/; with neither, the light copy is rendered as itself and named for the manifest; the
// original's file is sent by its own hash under the light copy's path; footage/originals/ and the kept light copies
// never go in the tar.

import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { excluded, farmBlobs, farmInputs } from "../server/media.ts"
import { lightCopies, originalFile, originalsRecord, resolveOriginals } from "../server/originals.ts"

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
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ have: objects.filter((o) => held.has(o.oid)).map((o) => o.oid) }))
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
console.log("originals: all ok")
