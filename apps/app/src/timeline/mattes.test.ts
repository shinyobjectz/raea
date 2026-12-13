import { describe, expect, it } from "vitest"
import type { Clip } from "./sdk"
import { matteFile, type Mattes, withMatte } from "./mattes"

const m: Mattes = { kind: "person", fps: 30, from: 90, every: 1, count: 90, dir: "media/matte/reel-person-0a1b2c3d4e" }
const clip = (over: Partial<Clip> = {}): Clip => ({ id: "scene-2", kind: "video", name: "Scene 2", start: 90, length: 90, in: 90, ...over })

describe("an auto cutout's mattes (TL7l)", () => {
  it("are found for the frame of its file the clip shows", () => {
    expect(matteFile(clip(), 0, 30, m)).toBe("media/matte/reel-person-0a1b2c3d4e/m00001.png")
    expect(matteFile(clip(), 10, 30, m)).toBe("media/matte/reel-person-0a1b2c3d4e/m00011.png")
    // past what was matted, the last
    expect(matteFile(clip(), 200, 30, m)).toBe("media/matte/reel-person-0a1b2c3d4e/m00090.png")
  })

  it("follow a clip that runs backwards, and are read every other frame when only those were matted", () => {
    expect(matteFile(clip({ reverse: true }), 0, 30, m)).toBe("media/matte/reel-person-0a1b2c3d4e/m00090.png")
    expect(matteFile(clip(), 10, 30, { ...m, every: 2, count: 45 })).toBe("media/matte/reel-person-0a1b2c3d4e/m00006.png")
  })

  it("go over a clip's own mask as a layer that keeps only what both keep", () => {
    // alone, it is the mask
    const on = withMatte({}, "/host/asset?path=m.png")
    expect(on.maskImage).toBe('url("/host/asset?path=m.png")')
    expect(on.maskSize).toBe("100% 100%")
    // over a shape: intersected with it
    const shaped = withMatte({ maskImage: "url(a.svg)", WebkitMaskImage: "url(a.svg)", maskSize: "100% 100%", maskRepeat: "no-repeat" }, "/m.png")
    expect(shaped.maskImage).toBe('url("/m.png"), url(a.svg)')
    expect(shaped.WebkitMaskImage).toBe('url("/m.png"), url(a.svg)')
    expect(shaped.maskComposite).toBe("intersect")
    expect(shaped.WebkitMaskComposite).toBe("source-in")
    // over an inverted shape (a solid layer with the shape taken out): intersected with that, the shape still taken out
    const inverted = withMatte({ maskImage: "linear-gradient(#000, #000), url(a.svg)", maskComposite: "exclude", WebkitMaskComposite: "xor" }, "/m.png")
    expect(inverted.maskComposite).toBe("intersect, exclude")
    expect(inverted.WebkitMaskComposite).toBe("source-in, xor")
    // none: the clip's own as it was
    const own = { maskImage: "url(a.svg)" }
    expect(withMatte(own, undefined)).toBe(own)
  })
})
