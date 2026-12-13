import { describe, expect, it } from "vitest"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { compose, compositionSize, cutWords, discardSitting, draftScale, segmentsOf, stampedElement, tunables, withDraftScale, withNudges, withSegments, withTune, withTuneFrom, writeSitting } from "./edit"

const cues = `import { AbsoluteFill, Composition, Sequence, registerRoot } from "raea";
function Cap({ text }: { text: string }) {
  return <AbsoluteFill><span style={{ color: "#fff" }}>{text}</span></AbsoluteFill>;
}
function Piece() {
  return (
    <AbsoluteFill>
      <Sequence from={15} durationInFrames={30}><Cap text="Open the brief" /></Sequence>
      <Sequence from={63} durationInFrames={27}><h1>Shape it</h1></Sequence>
    </AbsoluteFill>
  );
}
registerRoot(() => <Composition id="cues" component={Piece} width={1920} height={1080} fps={30} durationInFrames={90} />);
`

describe("hand edits written back", () => {
  it("puts the segments on the Composition, and replaces them the next time", () => {
    const once = withSegments(cues, [[0, 40], [63, 90]])
    expect(once).toContain("durationInFrames={90} edit={{ segments: [[0,40],[63,90]] }} />")
    const twice = withSegments(once, [[0, 90]])
    expect(twice).toContain("edit={{ segments: [[0,90]] }}")
    expect(twice.match(/edit=/g)).toHaveLength(1)
  })
  it("draws a draft smaller: its long side at 960 px, written on the Composition's edit beside any segments", () => {
    expect(compositionSize(cues)).toEqual([1920, 1080])
    expect(draftScale(cues)).toBe(0.5)
    expect(draftScale(cues.replace("width={1920} height={1080}", "width={1280} height={720}"))).toBe(0.75)
    // never larger than it is, never under a quarter, half where the size is a name
    expect(draftScale(cues.replace("width={1920} height={1080}", "width={640} height={360}"))).toBe(1)
    expect(draftScale(cues.replace("width={1920} height={1080}", "width={7680} height={4320}"))).toBe(0.25)
    expect(draftScale(cues.replace("width={1920}", "width={W}"))).toBe(0.5)
    expect(withDraftScale(cues)).toContain("durationInFrames={90} edit={{ scale: 0.5 }} />")
    const cut = withDraftScale(withSegments(cues, [[0, 40]]))
    expect(cut).toContain("edit={{ scale: 0.5, segments: [[0,40]] }}")
    expect(withDraftScale(cut, 0.25)).toContain("edit={{ scale: 0.25, segments: [[0,40]] }}")
    // a scale of 1 leaves it as it is
    expect(withDraftScale(cues, 1)).toBe(cues)
  })
  it("draws drafts at the scale RAEA_DRAFT_SCALE says", () => {
    const was = process.env.RAEA_DRAFT_SCALE
    try {
      process.env.RAEA_DRAFT_SCALE = "1"
      expect(withDraftScale(cues)).toBe(cues)
      process.env.RAEA_DRAFT_SCALE = "0.3"
      expect(draftScale(cues)).toBe(0.3)
    } finally {
      if (was === undefined) delete process.env.RAEA_DRAFT_SCALE
      else process.env.RAEA_DRAFT_SCALE = was
    }
  })
  it("wraps a caption written as an attribute or as text in a Nudge, imports it, and moves it again", () => {
    const a = withNudges(cues, [{ text: "Open the brief", x: 0, y: -40 }])
    expect(a).toContain(`<Nudge x={0} y={-40}><Cap text="Open the brief" /></Nudge>`)
    expect(a).toContain(`import { AbsoluteFill, Composition, Sequence, registerRoot, Nudge } from "raea"`)
    const b = withNudges(a, [{ text: "Open the brief", x: 10, y: -20 }, { text: "Shape it", x: 5, y: 5 }])
    expect(b).toContain(`<Nudge x={10} y={-60}><Cap text="Open the brief" /></Nudge>`)
    expect(b).toContain(`<Nudge x={5} y={5}><h1>Shape it</h1></Nudge>`)
    expect(b.match(/Nudge }|, Nudge/g)).toHaveLength(1)
  })
  it("writes scale and opacity on the same Nudge, times what's written, and leaves out what's as it was", () => {
    const a = withNudges(cues, [{ text: "Shape it", x: 0, y: 0, scale: 1.2, opacity: 0.5 }])
    expect(a).toContain(`<Nudge x={0} y={0} scale={1.2} opacity={0.5}><h1>Shape it</h1></Nudge>`)
    const b = withNudges(a, [{ text: "Shape it", x: 4, y: 0, scale: 1.5 }])
    expect(b).toContain(`<Nudge x={4} y={0} scale={1.8} opacity={0.5}><h1>Shape it</h1></Nudge>`)
    const c = withNudges(b, [{ text: "Shape it", x: 0, y: 0, opacity: 2 }])
    expect(c).toContain(`<Nudge x={4} y={0} scale={1.8}><h1>Shape it</h1></Nudge>`)
  })
  it("refuses a caption the source doesn't spell out", () => {
    expect(() => withNudges(cues, [{ text: "Not here", x: 1, y: 1 }])).toThrow(/isn't written out/)
  })
  it("retunes a game's top-level numbers", () => {
    const game = "export const VMAX = 84;\nexport const P_SPEED = 50;\nconst label = 'x';\n"
    expect(tunables(game)).toEqual([{ name: "VMAX", value: 84 }, { name: "P_SPEED", value: 50 }])
    expect(withTune(game, { VMAX: 60 })).toContain("export const VMAX = 60;")
    expect(() => withTune(game, { NOPE: 1 })).toThrow(/NOPE/)
  })
  it("composes a cut made on a cut, and moves the transcript into the cut's time", () => {
    expect(segmentsOf(withSegments(cues, [[0, 40], [63, 90]]))).toEqual([[0, 40], [63, 90]])
    expect(segmentsOf(cues)).toBeUndefined()
    // the old cut is 67 frames; keeping its frames 30-50 spans both old segments
    expect(compose([[0, 40], [63, 90]], [[30, 50]])).toEqual([[30, 40], [63, 73]])
    expect(compose([[0, 40], [63, 90]], [[0, 67]])).toEqual([[0, 40], [63, 90]])
    const words = [{ text: "Open", start: 0.5, end: 0.9 }, { text: "gone", start: 1.5, end: 1.8 }, { text: "Shape", start: 2.2, end: 2.6 }]
    expect(cutWords(words, [[0, 40], [63, 90]], 30)).toEqual([{ text: "Open", start: 0.5, end: 0.9 }, { text: "Shape", start: 1.433, end: 1.833 }])
  })
  it("retunes a game from a frame: the step keeps the old value before it", () => {
    const g = `export const VMAX = 84;\nexport function step(s: { v: number }, keys: string[], frame: number) {\n  return { v: Math.min(s.v + 1, VMAX) };\n}\nconst view = VMAX * 2;\n`
    const out = withTuneFrom(g, { VMAX: 60 }, 360)
    expect(out).toContain("export const VMAX = 60;")
    expect(out).toContain("Math.min(s.v + 1, (frame < 360 ? 84 : 60))")
    expect(out).toContain("const view = VMAX * 2;")
  })
})

describe("a sitting's version", () => {
  const dir = () => {
    const d = mkdtempSync(path.join(tmpdir(), "raea-sitting-"))
    writeFileSync(path.join(d, "cues-v3.tsx"), cues)
    return d
  }
  it("starts the next version on the first change and re-writes it on the next", () => {
    const d = dir()
    const base = path.join(d, "cues-v3.tsx")
    const first = writeSitting(base, { nudges: [{ text: "Shape it", x: 5, y: 0 }] })
    expect(path.basename(first)).toBe("cues-v4.tsx")
    const again = writeSitting(base, { nudges: [{ text: "Shape it", x: 9, y: 0 }], into: first })
    expect(again).toBe(first)
    expect(readFileSync(first, "utf8")).toContain("<Nudge x={9} y={0}><h1>Shape it</h1></Nudge>")
    expect(readFileSync(base, "utf8")).toBe(cues)
    expect(existsSync(path.join(d, "cues-v5.tsx"))).toBe(false)
  })
  it("writes only into a version of its base, and discards one that hasn't been rendered", () => {
    const d = dir()
    const base = path.join(d, "cues-v3.tsx")
    writeFileSync(path.join(d, "other.tsx"), "x")
    expect(() => writeSitting(base, { into: path.join(d, "other.tsx") })).toThrow(/isn't a version/)
    expect(() => discardSitting(base, base)).toThrow(/isn't a version/)
    const f = writeSitting(base, { nudges: [{ text: "Shape it", x: 1, y: 1 }] })
    discardSitting(base, f)
    expect(existsSync(f)).toBe(false)
    expect(existsSync(base)).toBe(true)
  })
})

describe("moves found by source stamps (E2)", () => {
  const promo = [
    'import { Card } from "./card"',
    "export default function P() {",
    "  return (",
    "    <div>",
    "      <h1>Hi</h1>",
    "      <h1>Hi</h1>",
    '      <Card title="A" />',
    '      <Card title="B" />',
    "    </div>",
    "  )",
    "}",
    "",
  ].join("\n")

  it("moves the second of the same words, not the first", () => {
    const at = stampedElement(promo, "promo.tsx", ["promo.tsx:6:7"])
    const out = withNudges(promo, [{ text: "Hi", src: ["promo.tsx:6:7"], x: 10, y: 0 }], "promo.tsx", [at])
    expect(out).toContain("      <h1>Hi</h1>\n      <Nudge x={10} y={0}><h1>Hi</h1></Nudge>")
  })

  it("moves the use of the component that drew it, at that use's line", () => {
    const src = ["card.tsx:2:10", "promo.tsx:8:7"]
    const out = withNudges(promo, [{ text: "B", src, x: 0, y: 20 }], "promo.tsx", [stampedElement(promo, "promo.tsx", src)])
    expect(out).toContain('<Card title="A" />\n      <Nudge x={0} y={20}><Card title="B" /></Nudge>')
  })

  it("a second move in the sitting finds the element through the first one's Nudge", () => {
    const first = withNudges(promo, [{ text: "Hi", src: ["promo.tsx:5:7"], x: 5, y: 0 }], "promo.tsx", [stampedElement(promo, "promo.tsx", ["promo.tsx:5:7"])])
    const at = stampedElement(promo, "promo.tsx", ["promo.tsx:6:7"])
    const out = withNudges(first, [{ text: "Hi", src: ["promo.tsx:6:7"], x: 0, y: 3 }], "promo.tsx", [at])
    expect(out).toContain("<Nudge x={5} y={0}><h1>Hi</h1></Nudge>\n      <Nudge x={0} y={3}><h1>Hi</h1></Nudge>")
  })

  it("says so when only a component file drew it", () => {
    expect(() => withNudges(promo, [{ text: "Z", src: ["card.tsx:2:10"], x: 1, y: 1 }], "promo.tsx", [undefined])).toThrow(/component file \(card.tsx\)/)
  })
})
