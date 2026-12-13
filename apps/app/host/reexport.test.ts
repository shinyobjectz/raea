import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { exportsOf, nameOf, reexport, stageOf } from "./reexport.ts"

// raea is faked: each run writes its -o file and the probe answers the size the fake was told it made
function fake(made: Record<string, { w: number; h: number }>, src = { w: 1920, h: 1080 }) {
  const ran: string[][] = []
  const sizes = new Map<string, { w: number; h: number }>()
  return {
    ran,
    deps: {
      bringBack: async () => [],
      probe: async (f: string) => ({ duration: 12, video: { ...(sizes.get(f) ? { width: sizes.get(f)!.w, height: sizes.get(f)!.h } : { width: src.w, height: src.h }), fps: 30 } }),
      raea: async (args: string[]) => {
        ran.push(args)
        const out = args[args.indexOf("-o") + 1]
        writeFileSync(out, "x")
        sizes.set(out, made[args[0] === "render" ? "render" : "proxy"])
      },
    },
  }
}

function film() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "reexport-"))
  mkdirSync(path.join(dir, "renders"))
  const file = path.join(dir, "renders", "reel.mp4")
  writeFileSync(file, "film")
  const tsx = path.join(dir, "reel.tsx")
  writeFileSync(tsx, "export default 1")
  return { dir, file, tsx }
}

describe("re-export", () => {
  it("a shape is the film's short side at that shape", () => {
    expect(stageOf("9:16", 1920, 1080)).toEqual({ w: 1080, h: 1920 })
    expect(stageOf("4:5", 1920, 1080)).toEqual({ w: 1080, h: 1350 })
    expect(stageOf("16:9", 1080, 1920)).toEqual({ w: 1920, h: 1080 })
    expect(stageOf("1:1", 1080, 1920)).toEqual({ w: 1080, h: 1080 })
    expect(nameOf("/a/reel.mp4", 1080, 1920, "master")).toBe("reel 1080x1920 master.mp4")
  })

  it("renders the composition at the shape and quality, beside the film in NAME.exports, and lists it after", async () => {
    const { file, tsx } = film()
    const f = fake({ render: { w: 1080, h: 1920 }, proxy: { w: 0, h: 0 } })
    const made = await reexport(file, { media: "renders/reel.mp4", tsx, quality: "master", shape: "9:16" }, f.deps)
    expect(f.ran).toHaveLength(1)
    expect(f.ran[0].slice(0, 2)).toEqual(["render", tsx])
    expect(f.ran[0]).toEqual(expect.arrayContaining(["--quality", "master", "--stage", "1080x1920"]))
    expect(made).toMatchObject({ media: "renders/reel.exports/reel 1080x1920 master.mp4", w: 1080, h: 1920 })
    expect(made.said).toBeUndefined()
    // the part it rendered into is gone; only the named copy stays
    expect(readdirSync(path.join(path.dirname(file), "reel.exports"))).toEqual(["reel 1080x1920 master.mp4"])
    const listed = await exportsOf(file, "renders/reel.mp4", f.deps)
    expect(listed.film).toMatchObject({ w: 1920, h: 1080, duration: 12, bytes: 4 })
    expect(listed.exports.map((e) => [e.media, e.w, e.h])).toEqual([["renders/reel.exports/reel 1080x1920 master.mp4", 1080, 1920]])
  })

  it("says so when a fixed-size composition kept its size", async () => {
    const { file, tsx } = film()
    const f = fake({ render: { w: 1920, h: 1080 }, proxy: { w: 0, h: 0 } })
    const made = await reexport(file, { media: "renders/reel.mp4", tsx, shape: "9:16" }, f.deps)
    expect(made.said).toMatch(/fixed size, so this is 1920x1080, not 9:16/)
  })

  it("a film with no composition is only made smaller, by its height (a tall film's long side)", async () => {
    const { file } = film()
    const f = fake({ render: { w: 0, h: 0 }, proxy: { w: 720, h: 1280 } }, { w: 1080, h: 1920 })
    const made = await reexport(file, { media: "renders/reel.mp4", short: 720 }, f.deps)
    expect(f.ran).toEqual([["media", "proxy", file, "--height", "1280", "-o", expect.stringContaining(".part-")]])
    expect(made.name).toBe("reel 720x1280.mp4")
    await expect(reexport(file, { media: "renders/reel.mp4", short: 1080 }, f.deps)).rejects.toThrow(/1080p already/)
    await expect(reexport(file, { media: "renders/reel.mp4", quality: "high" }, f.deps)).rejects.toThrow(/made from a composition/)
  })

  it("a failed render leaves nothing to list", async () => {
    const { file, tsx } = film()
    const f = fake({ render: { w: 1080, h: 1920 }, proxy: { w: 0, h: 0 } })
    const bad = { ...f.deps, raea: async (args: string[]) => (await f.deps.raea(args), Promise.reject(new Error("raea render: REFUSED"))) }
    await expect(reexport(file, { media: "renders/reel.mp4", tsx, quality: "high" }, bad)).rejects.toThrow(/REFUSED/)
    expect(readdirSync(path.join(path.dirname(file), "reel.exports"))).toEqual([])
  })
})
