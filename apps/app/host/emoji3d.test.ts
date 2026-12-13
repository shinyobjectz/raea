import { mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { emoji3d, SAFE } from "./emoji3d"

// a stand-in media.raea.io: two files, and a count of what was asked
const asked: string[] = []
const server = createServer((req, res) => {
  asked.push(req.url ?? "")
  if (req.url === "/emoji3d/v1/1f680.webp") return res.end("RIFFrocket")
  if (req.url === "/emoji3d/v1/index.json") return res.end(JSON.stringify({ "1f680": {} }))
  res.statusCode = 404
  res.end()
})

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  process.env.RAEA_EMOJI3D_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}/emoji3d/v1/`
  process.env.RAEA_EMOJI3D_CACHE = mkdtempSync(path.join(tmpdir(), "emoji3d-"))
})
afterAll(() => server.close())

test("only an index, an atlas, its parts map, a tinted atlas or a still may be asked", () => {
  for (const ok of ["index.json", "1f680.webp", "1f469_200d_1f4bb.webp", "tint/a3/2764.webp", "tint/x3a7bff/2764.webp", "1f600_parts.webp", "still/index.json", "still/1f44d_1f3fc.webp"]) expect(SAFE.test(ok)).toBe(true)
  for (const no of ["../secret.webp", "1f680.png", "tint/a9/1f680.webp", "tint/../../x.webp", "/etc/passwd", "1f680.webp?x", "tint/xZZZZZZ/1f680.webp", "tint/x3a7bf/1f680.webp", "still/pack.tar", "still/../index.json", "still/tint/a1/1f600.webp"]) expect(SAFE.test(no)).toBe(false)
})

test("an atlas comes from the network once, then from this Mac; one that isn't there isn't asked again at once", async () => {
  expect((await emoji3d("1f680.webp"))?.toString()).toBe("RIFFrocket")
  expect((await emoji3d("1f680.webp"))?.toString()).toBe("RIFFrocket")
  expect(asked.filter((u) => u.endsWith("1f680.webp"))).toHaveLength(1)
  expect(await emoji3d("1f99d.webp")).toBeNull()
  expect(await emoji3d("1f99d.webp")).toBeNull()
  expect(asked.filter((u) => u.endsWith("1f99d.webp"))).toHaveLength(1)
})

test("the index is kept, and served from this Mac when the network can't be had", async () => {
  expect(JSON.parse((await emoji3d("index.json"))!.toString())).toEqual({ "1f680": {} })
  // an index over an hour old, with the network gone: the copy kept
  const old = path.join(process.env.RAEA_EMOJI3D_CACHE!, "index.json")
  writeFileSync(old, JSON.stringify({ kept: {} }))
  const { utimesSync } = await import("node:fs")
  utimesSync(old, new Date(Date.now() - 2 * 3_600_000), new Date(Date.now() - 2 * 3_600_000))
  process.env.RAEA_EMOJI3D_BASE = "http://127.0.0.1:9/emoji3d/v1/"
  expect(JSON.parse((await emoji3d("index.json"))!.toString())).toEqual({ kept: {} })
})
