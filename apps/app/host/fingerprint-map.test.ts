import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { fingerprintMap, simhash } from "./fingerprint-map"

// A fingerprint folder written the way raea writes one (words.json + words.f16, heads.safetensors), small enough to
// reason about: three picture axes and one sound axis whose word vectors share a large common part, as SigLIP's do.

function f16(x: number): number {
  // exact for the values used here (0, ±1, ±0.5, 0.25)
  if (x === 0) return 0
  const s = x < 0 ? 0x8000 : 0
  const e = Math.floor(Math.log2(Math.abs(x)))
  return s | ((e + 15) << 10) | Math.round((Math.abs(x) / 2 ** e - 1) * 1024)
}

function folder(head?: { axis: string; w: number[] }): string {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-fp-map-"))
  const SIG = 768
  const CLAP = 512
  // every text vector: a common part on dimension 0, and what it says on a dimension of its own
  const vec = (dim: number, own: number) => Array.from({ length: dim }, (_, i) => (i === 0 ? 1 : i === own ? 0.5 : 0))
  const axes: [string, string][] = [
    ["blur", "Picture"],
    ["dark", "Picture"],
    ["fake", "Picture"],
    ["noise", "Sound"],
  ]
  const values = [
    ...vec(SIG, 1), // blur
    ...vec(SIG, 2), // dark
    ...vec(SIG, 3).map((x, i) => (i === 4 ? 0.5 : x)), // fake: its own words and the first scene's
    ...vec(CLAP, 1), // noise
    ...vec(CLAP, 5), // the one sound word
    ...vec(SIG, 4), // the one scene: "a 3D animated character"
  ]
  writeFileSync(path.join(dir, "words.json"), JSON.stringify({ axes, sound_vocab: 1, picture_vocab: 1, made_from: [], sound_words: ["a piano"], picture_words: ["a 3D animated character"] }))
  const b = Buffer.alloc(values.length * 2)
  values.forEach((x, i) => b.writeUInt16LE(f16(x), i * 2))
  writeFileSync(path.join(dir, "words.f16"), b)
  if (head) {
    const w = Float32Array.from({ length: 771 }, (_, i) => head.w[i] ?? 0)
    const std = Float32Array.from({ length: 771 }, () => 1)
    const json = JSON.stringify({ [`${head.axis}/w`]: { dtype: "F32", shape: [771], data_offsets: [0, 771 * 4] }, [`${head.axis}/std`]: { dtype: "F32", shape: [771], data_offsets: [771 * 4, 771 * 8] } })
    const n = Buffer.alloc(8)
    n.writeBigUInt64LE(BigInt(json.length))
    writeFileSync(path.join(dir, "heads.safetensors"), Buffer.concat([n, Buffer.from(json), Buffer.from(w.buffer), Buffer.from(std.buffer)]))
  }
  return dir
}

const modalities = { blur: "picture", dark: "picture", fake: "picture", noise: "sound", flash: "change" }

describe("the fingerprint's map", () => {
  it("reads each axis's words back once their common part is taken out", () => {
    const m = fingerprintMap(folder(), modalities)
    const blur = m.nodes.find((n) => n.axis === "blur")!
    expect(blur.learned).toBe(false)
    expect(blur.words[0]).toMatchObject({ word: "blur", own: true })
    // blur and dark say different things: centred, they don't link, though their raw vectors sit at 0.8
    expect(m.links.find((l) => l.a === "blur" && l.b === "dark")).toBeUndefined()
    expect(m.nodes.find((n) => n.axis === "flash")).toMatchObject({ encoder: "measures", words: [] })
  })

  it("says when an axis's words sit near a scene", () => {
    const m = fingerprintMap(folder(), modalities)
    expect(m.nodes.find((n) => n.axis === "fake")?.confound).toBe("a 3D animated character")
    expect(m.nodes.find((n) => n.axis === "blur")?.confound).toBeNull()
  })

  it("reads a learned head in the encoder's own space, and says when it learned the scene", () => {
    // a dark head that learned the scene's direction (dimension 4) more than dark's own (dimension 2)
    const m = fingerprintMap(folder({ axis: "dark", w: [0, 0, 0.2, 0, 1] }), modalities)
    const dark = m.nodes.find((n) => n.axis === "dark")!
    expect(dark.learned).toBe(true)
    expect(dark.words[0].word).toBe("a 3D animated character")
    expect(dark.confound).toBe("a 3D animated character")
  })

  it("is empty for a folder with no words yet", () => {
    expect(fingerprintMap(mkdtempSync(path.join(tmpdir(), "raea-fp-none-")), modalities)).toEqual({ nodes: [], links: [] })
  })
})

describe("simhash", () => {
  const rand = (seed: number, n: number) => Array.from({ length: n }, (_, i) => Math.sin(seed * 9301 + i * 49297) * 233280 % 1)
  it("the same direction, the same bits, whatever its length", () => {
    const v = rand(1, 768)
    expect(simhash(v)).toBe(simhash(v.map((x) => x * 3)))
    expect(simhash(v)).toMatch(/^[01]{16}$/)
  })
  it("near directions share more bits than unrelated ones", () => {
    const v = rand(2, 768)
    const near = v.map((x, i) => x + rand(3, 768)[i] * 0.1)
    const far = rand(4, 768)
    const same = (a: string, b: string) => [...a].filter((c, i) => c === b[i]).length
    expect(same(simhash(v), simhash(near))).toBeGreaterThan(same(simhash(v), simhash(far)))
  })
})
