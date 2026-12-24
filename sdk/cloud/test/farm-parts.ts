// A file larger than a request may be (server/media.ts farmBlobs) goes in parts to a farm that takes them, whole to one that doesn't
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { farmBlobs } from "../server/media.ts"

let parts = 1
const puts: [string | null, string][] = []
const farm = createServer(async (req, res) => {
  const pieces: Buffer[] = []
  for await (const p of req) pieces.push(p as Buffer)
  const u = new URL(req.url!, "http://x")
  if (req.method === "PUT") puts.push([u.searchParams.get("at"), Buffer.concat(pieces).toString()])
  res.end(JSON.stringify({ have: [], links: 1, ...(parts ? { parts } : {}) }))
})
await new Promise<void>((r) => farm.listen(0, "127.0.0.1", r))
const url = `http://127.0.0.1:${(farm.address() as AddressInfo).port}`
const file = path.join(mkdtempSync(path.join(tmpdir(), "parts-")), "take")
const oid = "a".repeat(64)
const send = async (text: string) => {
  puts.length = 0
  writeFileSync(file, text)
  const f = farmBlobs(url, "t", 4)
  await f.have([{ oid, size: text.length }])
  await f.put(file, oid, text.length)
  return [...puts]
}
assert.deepEqual(await send("abcdefghij"), [["0", "abcd"], ["4", "efgh"], ["8", "ij"]])
assert.deepEqual(await send("abcdefgh"), [["0", "abcd"], ["4", "efgh"]])
assert.deepEqual(await send("abcd"), [[null, "abcd"]])
parts = 0
assert.deepEqual(await send("abcdefghij"), [[null, "abcdefghij"]])
farm.close()
console.log("farm-parts: ok")
