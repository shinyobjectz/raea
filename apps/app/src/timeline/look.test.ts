import { describe, expect, it } from "vitest"
import { filtersAt, lookOf, PLAIN, styleOf, withAnim } from "./look"
import type { Clip } from "./sdk"

// A film's clip as the player shows it while it is edited (raea docs/timeline.feature TL3h, TL5a).
const clip = (more: Partial<Clip>): Clip => ({ id: "scene-1", kind: "video", start: 0, length: 60, in: 0, ...more })

describe("a clip's look on the picture", () => {
  it("is plain with nothing set, and leaves the picture's style empty", () => {
    expect(lookOf(clip({}), 10)).toEqual(PLAIN)
    expect(styleOf(PLAIN, { w: 1920, h: 1080 })).toEqual({ transform: "", opacity: "", clipPath: "" })
  })

  it("takes its still props, and its keys where the playhead is", () => {
    const c = clip({ props: { scale: 1.2, x: 96, rotate: 90 }, keys: { opacity: [{ at: 0, value: 0 }, { at: 30, value: 1 }] } })
    expect(lookOf(c, 15)).toMatchObject({ scale: 1.2, x: 96, rotate: 90, opacity: 0.5 })
    expect(styleOf(lookOf(c, 15), { w: 1920, h: 1080 })).toEqual({ transform: "translate(5%, 0%) rotate(90deg) scale(1.2, 1.2)", opacity: "0.5", clipPath: "" })
  })

  it("is mirrored left to right and cropped by its sides", () => {
    const c = clip({ props: { mirror: true, cropLeft: 0.1, cropBottom: 0.25, cropTop: 2 } })
    expect(lookOf(c, 0)).toMatchObject({ mirror: true, crop: [0.1, 0.9, 0, 0.25] })
    expect(styleOf(lookOf(c, 0), { w: 1920, h: 1080 })).toEqual({ transform: "scale(-1, 1)", opacity: "", clipPath: "inset(90% 0% 25% 10%)" })
  })
})

describe("the effects over the picture at a frame", () => {
  it("are raea's by kind and a plugin's by its parts, each at its amount, where they are on", () => {
    const t = {
      fps: 30,
      tracks: [
        { id: "fx", kind: "effect", clips: [{ id: "e1", kind: "effect", start: 0, length: 30, props: { effect: "mono", amount: 0.5 } }, { id: "e2", kind: "effect", start: 20, length: 30, props: { effect: "dream", amount: 1, parts: JSON.stringify([["blur", 0, 6, "px"], ["saturate", 1, 1.6]]) } }] },
        { id: "main", kind: "main", clips: [clip({ length: 90 })] },
      ],
      transitions: [],
      markers: [],
      magnet: true,
      snapping: true,
      linkage: true,
    } as unknown as Parameters<typeof filtersAt>[0]
    expect(filtersAt(t, 10)).toBe("grayscale(0.5)")
    expect(filtersAt(t, 25)).toBe("grayscale(0.5) blur(6px) saturate(1.6)")
    expect(filtersAt(t, 60)).toBe("")
  })
})

describe("a clip's In and Out on the picture (TL7d)", () => {
  it("is around its placement, its fade times the look's, its cover over the crop while it plays", () => {
    const placed = { transform: "scale(-1, 1)", opacity: "0.5", clipPath: "inset(10% 0% 0% 0%)" }
    expect(withAnim(placed, {})).toEqual(placed)
    expect(withAnim(placed, { transform: "translateX(50%)", opacity: 0.5 })).toEqual({ transform: "translateX(50%) scale(-1, 1)", opacity: "0.25", clipPath: "inset(10% 0% 0% 0%)" })
    expect(withAnim({ transform: "", opacity: "", clipPath: "" }, { clipPath: "inset(0 40% 0 0)" })).toEqual({ transform: "", opacity: "", clipPath: "inset(0 40% 0 0)" })
  })
})
