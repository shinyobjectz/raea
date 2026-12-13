import { describe, expect, it } from "vitest"
import { clean, deal, frameTsx } from "./directions"

const d = { name: "Ink Poster", idea: "Heavy type on black.", palette: { ground: "#0b0b0d", ink: "#f4f1ea", accent: "#ff5a36" }, type: { display: "Archivo Black", text: "Inter" }, layout: "poster" as const, camera: "slow push", headline: "Render anything.", kicker: "Write one line." }

describe("directions", () => {
  it("deals the same three for a seed, and another three for the next", () => {
    expect(deal(6, "1")).toEqual(deal(6, "1"))
    expect(deal(6, "1")).toHaveLength(3)
    const seeds = ["1", "2", "3", "4"].map((s) => deal(6, s).join())
    expect(new Set(seeds).size).toBeGreaterThan(1)
    expect(deal(2, "1")).toEqual([0, 1])
    // dealing again shows the unseen first: of five, the two not yet shown plus one seen
    const again = deal(5, "2", 3, [0, 1, 3])
    expect(again).toEqual(expect.arrayContaining([2, 4]))
  })

  it("keeps a direction only when its palette and words are usable", () => {
    expect(clean(d)).toMatchObject({ name: "Ink Poster", layout: "poster" })
    expect(clean({ ...d, palette: { ...d.palette, ink: "white" } })).toBeUndefined()
    expect(clean({ ...d, layout: "spiral" as never })?.layout).toBe("poster")
    expect(clean({ ...d, type: { display: "Bad;Font", text: "Inter" } })?.type.display).toBe("Inter")
  })

  it("writes a frame whose words are strings, not code", () => {
    const tsx = frameTsx(clean({ ...d, headline: 'Say "hi" ${x} `y`' })!)
    expect(tsx).toContain(`{"Say \\"hi\\" \${x} \`y\`"}`)
    expect(tsx).toContain(`fontFamily: "'Archivo Black', sans-serif"`)
    expect(tsx).toContain("durationInFrames={1}")
  })
})
