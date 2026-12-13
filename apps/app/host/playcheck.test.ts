import { describe, expect, it } from "vitest"
import { bareColours, deadKeys, fieldOf, keysOf, onsets, otherKey, overlaps, sameMix, stageOf } from "./playcheck"

describe("a game's critique", () => {
  it("reads arrows written as glyphs, in backticks", () => {
    expect(keysOf([{ keys: "`← →`" }, { keys: "`A D`" }, { keys: "`any key or press`" }])).toEqual([["ArrowLeft"], ["ArrowRight"], ["a"], ["d"]])
    expect(keysOf([{ keys: "↑/↓" }])).toEqual([["ArrowUp"], ["ArrowDown"]])
    expect(keysOf([{ keys: "w W s S" }])).toEqual([["w"], ["s"]])
    // naming no key: the arrows the step reads
    expect(keysOf([{ keys: "the mouse" }], `keys.includes("ArrowLeft") || keys.includes("ArrowRight")`)).toEqual([["ArrowLeft"], ["ArrowRight"]])
  })

  it("presses the game's own keys, the words that aren't keys dropped", () => {
    const controls = [
      { keys: "ArrowLeft ArrowRight", does: "run" },
      { keys: "ArrowUp Space", does: "jump" },
      { keys: "any key", does: "restart" },
      { keys: "W Tab", does: "climb" },
    ]
    expect(keysOf(controls)).toEqual([["ArrowLeft"], ["ArrowRight"], ["ArrowUp"], [" "], ["w"]])
    expect(keysOf([])).toEqual([["ArrowUp"], ["ArrowDown"]])
  })

  it("reads the stage from the Composition, through the constants it names", () => {
    expect(stageOf(`const CW = 1280;\nconst CH = 720;\n<Composition id="p" width={CW} height={CH} fps={120} />`)).toEqual({ W: 1280, H: 720, FPS: 120 })
    expect(stageOf(`<Composition id="g" component={G} width={1920} height={1080} fps={60} durationInFrames={3600} />`)).toEqual({ W: 1920, H: 1080, FPS: 60 })
  })

  it("finds two lines on each other, not lines side by side or faded out", () => {
    const line = (text: string, x: number, opacity = 1) => ({ text, box: [x, 0, 100, 40] as [number, number, number, number], opacity })
    const hits = overlaps([
      { frame: 0, text: [line("score", 0), line("serve", 50)] },
      { frame: 1, text: [line("score", 0), line("serve", 150)] },
      { frame: 2, text: [line("score", 0), line("serve", 50, 0.1)] },
    ])
    expect([...hits]).toEqual([[`"score" and "serve"`, [0]]])
  })

  it("finds keys the step reads that no keyboard sends, not the Hint's labels", () => {
    expect(deadKeys(`const serve = held("Space") || input.keys.includes("KeyW") || k === "Digit1" || held("Tab");\n<Hint keys={[{ keys: "Space", does: "serve" }]} />`)).toEqual(["Space", "KeyW", "Digit1", "Tab"])
    expect(deadKeys(`const serve = held(" ") || held("Enter") || held("w") || held("W") || held("ArrowUp");\n<Hint keys={[{ keys: "Space", does: "serve" }]} />`)).toEqual([])
  })

  it("finds brand colours used bare that no file defines, not ones with a fallback or a brand", () => {
    const src = `<div style={{ background: "var(--brand-text)", color: "var(--brand-accent, #ff5a36)", border: "var( --brand-dim )" }} />`
    expect(bareColours(src, "")).toEqual(["--brand-text", "--brand-dim"])
    expect(bareColours(src, `export const css = ":root { --brand-text: #fff; --brand-dim:#888 }"`)).toEqual([])
  })

  it("counts a fallback that draws nothing as none, and a colour named in a comment as undefined", () => {
    expect(bareColours(`<div style={{ background: "var(--brand-ink, transparent)", color: "var(--brand-dim, rgba(0, 0, 0, 0))" }} />`, "")).toEqual(["--brand-ink", "--brand-dim"])
    expect(bareColours(`// :root { --brand-ink: #fff }\n/* --brand-ink: #fff */\n<div style={{ background: "var(--brand-ink)" }} />`, "")).toEqual(["--brand-ink"])
    expect(bareColours(`<style>{":root { --brand-ink: #fff }"}</style><div style={{ background: "var(--brand-ink)" }} />`, "")).toEqual([])
  })

  it("finds a dead key name kept in a constant", () => {
    expect(deadKeys(`const RIGHT = "KeyD";\nconst dx = held(RIGHT) ? 16 : 0;`)).toEqual(["KeyD"])
    expect(deadKeys(`const ok = k == "w" && x >= 3;`)).toEqual([])
  })

  it("finds an Arena's field on the stage, and the whole frame for a game without one", () => {
    const [x, y, w, h] = fieldOf(`const FW = 1600, FH = 900;\n<Arena width={FW} height={FH}>`, 1920, 1080)
    expect(x + w / 2).toBeCloseTo(0.5)
    expect(y).toBeGreaterThan(0.13)
    expect(y + h).toBeLessThan(0.92)
    expect(fieldOf(`<AbsoluteFill />`, 1920, 1080)).toEqual([0, 0, 1, 1])
  })

  it("hears a sound start out of the mix, not a bed fading in slowly or a click under it", () => {
    expect(onsets([-120, -120, -34, -44, -120, -33, -50])).toBe(2)
    expect(onsets([-120, -60, -52, -46, -40, -40, -40])).toBe(0)
    expect(onsets([-120, -120, -80, -120, -78])).toBe(0)
  })

  it("measures against a key the game never names, picked at random", () => {
    const src = `held("q") || held("w") || held("a") || keys.includes('s')`
    const picks = new Set(Array.from({ length: 40 }, (_, i) => otherKey(src, () => i / 40)))
    for (const k of ["q", "w", "a", "s"]) expect(picks.has(k)).toBe(false)
    expect(picks.size).toBeGreaterThan(10)
  })

  it("tells sounds on the clock from sounds that follow the game", () => {
    const tick = [-120, -30, -120, -120, -30, -120]
    expect(sameMix(tick, tick)).toBe(true)
    expect(sameMix(tick, [-120, -30, -120, -120, -120, -120])).toBe(false)
    // a hit under a loud bed: no onset of its own, but the mix is louder where it is
    const bed = [-30, -31, -30, -31, -30, -31]
    expect(sameMix(bed, [-30, -31, -22, -31, -30, -31])).toBe(false)
    expect(sameMix(bed, bed.map((v) => v + 1))).toBe(true)
  })
})
