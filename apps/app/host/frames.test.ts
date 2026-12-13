import { describe, expect, it } from "vitest"
import { beside, once, pickPoster } from "./frames"

describe("a render's pictures", () => {
  it("go beside it, never over it, whatever its extension", () => {
    expect(beside("/m/renders/a.mp4", ".thumbs.jpg")).toBe("/m/renders/a.thumbs.jpg")
    // the filmstrip once replaced only .mp4: a .mov's sheet was written to the movie's own path
    expect(beside("/m/renders/a.mov", ".thumbs.jpg")).toBe("/m/renders/a.thumbs.jpg")
    expect(beside("/m/renders/a.b.webm", ".poster.jpg")).toBe("/m/renders/a.b.poster.jpg")
    expect(beside("/m/renders.v2/clip", ".cuts.json")).toBe("/m/renders.v2/clip.cuts.json")
  })

  it("take as poster the busiest look, not a black opening, a fade or a white flash (Shane 11-11)", () => {
    // black (luma 16), a dim fade, the film, a white flash with a big PNG
    const looks = [
      { bytes: 900, luma: 16 },
      { bytes: 40000, luma: 30 },
      { bytes: 30000, luma: 90 },
      { bytes: 90000, luma: 235 },
    ]
    expect(pickPoster(looks)).toBe(2)
    // a dark film still gets its busiest frame
    expect(pickPoster([{ bytes: 5000, luma: 20 }, { bytes: 20000, luma: 26 }])).toBe(1)
    // every look a flash: the busiest of them
    expect(pickPoster([{ bytes: 10, luma: 235 }, { bytes: 20, luma: 233 }])).toBe(1)
  })

  it("are made once and two at a time across the host", async () => {
    let now = 0
    let most = 0
    const made: string[] = []
    const make = (k: string) => () =>
      new Promise<string>((ok) => {
        now++
        most = Math.max(most, now)
        setTimeout(() => {
          now--
          made.push(k)
          ok(k)
        }, 5)
      })
    const all = await Promise.all([once("a", make("a")), once("a", make("a again")), once("b", make("b")), once("c", make("c")), once("d", make("d"))])
    expect(all).toEqual(["a", "a", "b", "c", "d"])
    expect(made).not.toContain("a again")
    expect(most).toBe(2)
  })
})
