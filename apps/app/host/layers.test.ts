// host/layers.ts: a .layers file (docs/review.feature R2c) read back as the player asks for it.
import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { describe, expect, test } from "vitest"
import { layersFileOf, parseLayers, runsOf, type LayersHeader } from "./layers.ts"

/** A .layers file from a header and each frame's runs (null: the same as the frame before). */
function encode(header: LayersHeader, frames: (number[] | null)[]): Buffer {
  const json = Buffer.from(JSON.stringify(header), "utf8")
  const head = Buffer.alloc(12)
  head.write("RAEALAYR", 0, "latin1")
  head.writeUInt32LE(json.length, 8)
  const recs = frames.map((runs) => {
    const body = Buffer.alloc((runs?.length ?? 0) * 2)
    runs?.forEach((v, i) => body.writeUInt16LE(v, i * 2))
    // N is the frame's number of runs, not its bytes (the engine's writer, systems/layers file.rs)
    const n = Buffer.alloc(4)
    n.writeUInt32LE((runs?.length ?? 0) / 2)
    return Buffer.concat([n, body])
  })
  return gzipSync(Buffer.concat([head, json, ...recs]))
}

const header: LayersHeader = {
  version: 1,
  video: "film.mp4",
  fps: 30,
  frames: 3,
  width: 16,
  height: 8,
  mask: { w: 4, h: 2, scale: 4 },
  layers: [
    { key: "film.tsx:3:5", kind: "group", name: "Card", parent: null, loc: "film.tsx:3:5", use: [], index: null, frames: [0, 2] },
    { key: "film.tsx:4:7", kind: "text", name: "Title", parent: 0, loc: "film.tsx:4:7", use: [], index: null, frames: [0, 2] },
  ],
}

describe("layers", () => {
  test("a file's header and frames come back; a repeated frame is the one before it", () => {
    const r = parseLayers(encode(header, [[0, 4, 2, 4], null, [2, 8]]))
    expect(r.header.layers.map((l) => l.name)).toEqual(["Card", "Title"])
    // a parent written as its key reads as its index
    const keyed = parseLayers(encode({ ...header, layers: header.layers.map((l) => ({ ...l, parent: (l.parent === null ? null : header.layers[l.parent].key) as unknown as number })) }, [[2, 8], null, null]))
    expect(keyed.header.layers.map((l) => l.parent)).toEqual([null, 0])
    expect(runsOf(r, 0)).toEqual([0, 4, 2, 4])
    expect(runsOf(r, 1)).toEqual([0, 4, 2, 4])
    expect(runsOf(r, 2)).toEqual([2, 8])
    // past the end reads the last frame
    expect(runsOf(r, 9)).toEqual([2, 8])
  })

  test("a file that isn't one, or ends early, says so", () => {
    expect(() => parseLayers(gzipSync(Buffer.from("not layers at all")))).toThrow("not a raea layers file")
    expect(() => parseLayers(encode({ ...header, frames: 5 }, [[2, 8]]))).toThrow("ends at frame 1")
    expect(() => parseLayers(encode(header, [null, null, null]))).toThrow("frame 0 repeats nothing")
  })

  test("the layers beside a render, or the ones its render.json names", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "raea-layers-"))
    writeFileSync(path.join(dir, "a.mp4"), "")
    writeFileSync(path.join(dir, "a.layers"), encode(header, [[2, 8], null, null]))
    expect(layersFileOf(path.join(dir, "a.mp4"))).toBe(path.join(dir, "a.layers"))
    writeFileSync(path.join(dir, "b.mp4"), "")
    writeFileSync(path.join(dir, "b.render.json"), JSON.stringify({ layers: "a.layers" }))
    expect(layersFileOf(path.join(dir, "b.mp4"))).toBe(path.join(dir, "a.layers"))
    writeFileSync(path.join(dir, "c.mp4"), "")
    expect(layersFileOf(path.join(dir, "c.mp4"))).toBeNull()
    // a page path can't climb out of the media folder
    expect(layersFileOf("../../etc/passwd")).toBeNull()
  })
})
