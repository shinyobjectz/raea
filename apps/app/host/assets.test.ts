// A project's assets (assets.ts): what Source's Assets tab lists, and the one file it serves, from inside the
// project's folder and nowhere else.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { assetLength, assetPeaks, assets, inside, kindOf, listIn } from "./assets.ts"

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "raea-assets-"))
  const put = (rel: string, t: number) => {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    writeFileSync(path.join(dir, rel), "x")
    utimesSync(path.join(dir, rel), t, t)
  }
  put("media/hosts/shane.png", 1000)
  put("brand/logo.svg", 2000)
  put("out/intro.mp4", 3000)
  put("refs/.DS_Store", 4000)
  put("src/scene.tsx", 5000)
  put("brief.ts", 6000)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe("a project's assets", () => {
  it("are the files in its asset folders, newest first, by kind; dot files and its source aren't", () => {
    expect(listIn(dir).map((a) => [a.path, a.folder, a.kind])).toEqual([
      ["out/intro.mp4", "out", "video"],
      ["brand/logo.svg", "brand", "image"],
      ["media/hosts/shane.png", "media", "image"],
    ])
    expect(kindOf("a.glb")).toBe("model")
    expect(kindOf("a.fountain")).toBe("doc")
  })

  it("are none for a project this Mac hasn't", async () => {
    expect(await assets({ workspace: "w", project: "p" }, async () => null)).toEqual({ assets: [] })
    expect((await assets({ workspace: "w", project: "p" }, async () => dir)).assets).toHaveLength(3)
  })

  it("serve only a file inside an asset folder", () => {
    expect(inside(dir, "media/hosts/shane.png")).toBe(path.join(dir, "media/hosts/shane.png"))
    for (const bad of ["../etc/passwd", "media/../brief.ts", "brief.ts", "src/scene.tsx", "refs/.DS_Store", "media/nope.png", ""]) expect(inside(dir, bad)).toBeNull()
  })

  it("say where a file the timeline adds is and how long it runs; a still none, a file outside them refused (TL3j)", async () => {
    const probed: string[] = []
    const probe = async (file: string) => (probed.push(file), { duration: 4.5 })
    expect(await assetLength({ workspace: "w", project: "p", path: "out/intro.mp4" }, async () => dir, probe)).toEqual({ file: path.join(dir, "out/intro.mp4"), seconds: 4.5 })
    expect(await assetLength({ workspace: "w", project: "p", path: "media/hosts/shane.png" }, async () => dir, probe)).toEqual({ file: path.join(dir, "media/hosts/shane.png"), seconds: 0 })
    expect(probed).toEqual([path.join(dir, "out/intro.mp4")])
    await expect(assetLength({ workspace: "w", project: "p", path: "brief.ts" }, async () => dir, probe)).rejects.toThrow("brief.ts isn't one of the project's files")
    await expect(assetLength({ workspace: "w", project: "p", path: "out/intro.mp4" }, async () => null, probe)).rejects.toThrow("this Mac hasn't the project's folder")
  })
  it("a sound's or footage's loudness for its clips (TL1c): asked by its path in the project or its whole path inside it, read once while it is the same file", async () => {
    mkdirSync(path.join(dir, "assets"), { recursive: true })
    writeFileSync(path.join(dir, "assets/bed.wav"), "x")
    const read: [string, number][] = []
    const peaksOf = async (file: string, fps: number) => (read.push([path.relative(dir, file), fps]), [0.2, 0.9])
    const ask = (p: string, fps?: number) => assetPeaks({ workspace: "w", project: "p", path: p, fps }, async () => dir, peaksOf)
    expect(await ask("assets/bed.wav")).toEqual([0.2, 0.9])
    // a sound track's file, as /host/sounds lists it: the same file, kept
    expect(await ask(path.join(dir, "assets/bed.wav"))).toEqual([0.2, 0.9])
    expect(await ask("out/intro.mp4", 50)).toEqual([0.2, 0.9])
    expect(read).toEqual([["assets/bed.wav", 10], ["out/intro.mp4", 30]])
    // changed on disk, it is read again
    writeFileSync(path.join(dir, "assets/bed.wav"), "xy")
    await ask("assets/bed.wav")
    expect(read).toHaveLength(3)
    await expect(ask("media/hosts/shane.png")).rejects.toThrow("shane.png has no sound to draw")
    await expect(ask("/etc/hosts")).rejects.toThrow("/etc/hosts isn't one of the project's files")
    await expect(ask(path.join(dir, "brief.ts"))).rejects.toThrow("isn't one of the project's files")
  })
})
