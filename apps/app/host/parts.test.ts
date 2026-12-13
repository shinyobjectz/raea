import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { partsOf, readParts, withParts } from "./parts"

// a made-up talking take: one word every 10 frames
const said = "pick a stone grow some moss then name your rock and keep it close follow along"
const words = said.split(" ").map((text, n) => ({ text, from: n * 10, to: n * 10 + 8 }))

const voice = `import { take, bed, SEGMENTS, FACE, FRAMES } from "./take.gen";
import { Composition, Mix, registerRoot } from "raea";
import { Ad, Bed, Callout, Follow, Hook, Take } from "./components/reel";

function Piece() {
  return (
    <Ad>
      <Take src={take} segments={SEGMENTS} face={FACE} />
      <Hook say="pick a stone" until="some moss" text="pick a / *stone*" />
      <Callout say="name your rock" label="1/2" title="Name it" />
      <Follow say="follow along" text="+ follow" />
      {bed ? <Bed src={bed} /> : null}
      <Mix lufs={-14} />
    </Ad>
  );
}

registerRoot(() => <Composition id="piece" component={Piece} width={1080} height={1920} fps={30} durationInFrames={FRAMES} />);
`

const screen = `import { Composition, Mix, registerRoot } from "raea";
import { Ad, Callout, EndCard, Hook, Take } from "./components/reel";
import { take, SHOTS, SEGMENTS, BEATS, FRAMES } from "./take.gen";

const AT = 3;
function Piece() {
  return (
    <Ad beats={BEATS}>
      <Take src={take} segments={SEGMENTS} shots={SHOTS} />
      <Hook beat={0} untilBeat={3} text="your new / *rock*" />
      <Callout beat={4} untilBeat={7} label="1/2" title="Pick its stone" />
      <EndCard beat={8} name="rocks" line="Find yours." />
      <Callout beat={AT} label="2/2" title="Locked" />
    </Ad>
  );
}

registerRoot(() => <Composition id="promo" component={Piece} width={1080} height={1920} fps={30} durationInFrames={FRAMES} />);
`

function project(src: string, gen: string, w = words) {
  const dir = mkdtempSync(path.join(tmpdir(), "parts-"))
  writeFileSync(path.join(dir, "words.json"), JSON.stringify(w))
  writeFileSync(path.join(dir, "take.gen.ts"), gen)
  const tsx = path.join(dir, "piece.tsx")
  writeFileSync(tsx, src)
  return tsx
}
const beats = Array.from({ length: 12 }, (_, n) => n * 15)

describe("a composition's parts", () => {
  it("reads <Ad>'s children in React's order, a conditional bed among them", () => {
    const ps = readParts(voice)
    expect(ps.map((p) => p.name)).toEqual(["Take", "Hook", "Callout", "Follow", "Bed", "Mix"])
    expect(ps[1]).toMatchObject({ i: 1, cue: { say: "pick a stone", until: "some moss" }, label: "pick a" })
    expect(ps[2].label).toBe("Name it")
  })

  it("locks a part whose cue isn't a literal", () => {
    expect(readParts(screen)[4].locked).toBe("beat={AT}")
  })

  it("lays a talking take's parts out on its words, the ask holding to the end", () => {
    const tsx = project(voice, "export const FRAMES = 200;\n")
    const { parts, fps, total, snaps, ends } = partsOf(tsx)
    expect([fps, total]).toEqual([30, 200])
    expect(parts.map((p) => [p.name, p.from, p.to, p.by])).toEqual([
      ["Hook", 0, 58, "word"],
      // no until: its three seconds, cut where the next part starts
      ["Callout", 70, 140, "word"],
      ["Follow", 140, 200, "word"],
    ])
    expect(snaps.slice(0, 3)).toEqual([0, 10, 20])
    expect(ends.slice(0, 3)).toEqual([8, 18, 28])
  })

  it("holds a run of Phrases until the next part in the band", () => {
    const phrases = voice.replace("Callout, Follow", "Follow, Phrases").replace(`<Callout say="name your rock" label="1/2" title="Name it" />`, `<Phrases say="then name" text="then *name* / your rock / and keep it" />`)
    const { parts } = partsOf(project(phrases, "export const FRAMES = 200;\n"))
    // its eight seconds, cut where the ask starts: no frame between them for a caption
    expect(parts.map((p) => [p.name, p.from, p.to])).toEqual([
      ["Hook", 0, 58],
      ["Phrases", 60, 140],
      ["Follow", 140, 200],
    ])
  })

  it("starts a Phrases with no cue where its first line is said, on the words", () => {
    const phrases = voice.replace("Callout, Follow", "Follow, Phrases").replace(`<Callout say="name your rock" label="1/2" title="Name it" />`, `<Phrases text="then *name* / your rock / and keep it" />`)
    const tsx = project(phrases, "export const FRAMES = 200;\n")
    // as say="then name" starts it (the render's layout), not at frame 0 under the Hook
    expect(partsOf(tsx).parts.map((p) => [p.name, p.from, p.to, p.by])).toEqual([
      ["Hook", 0, 58, "word"],
      ["Phrases", 60, 140, "word"],
      ["Follow", 140, 200, "word"],
    ])
    // moved on the strip, it's written back on the words, its text left as it is
    expect(withParts(tsx, phrases, [{ i: 2, from: 71, to: 118 }])).toContain(`<Phrases say="name" until="keep" text="then *name* / your rock / and keep it" />`)
  })

  it("lays a screen piece's parts out on the beats", () => {
    const tsx = project(screen, `export const BEATS = ${JSON.stringify(beats)};\nexport const FRAMES = 180;\n`)
    const { parts, snaps, floor, locked } = partsOf(tsx)
    expect(parts.map((p) => [p.name, p.from, p.to])).toEqual([
      ["Hook", 0, 60],
      ["Callout", 60, 120],
      // the ask holds to the end
      ["EndCard", 120, 180],
    ])
    expect(locked.map((p) => p.label)).toEqual(["Locked"])
    expect(snaps).toEqual(beats)
    expect(floor).toBe(45)
  })

  it("says why a layout can't be made", () => {
    const tsx = project(screen.replace("untilBeat={7}", "untilBeat={4}"), `export const BEATS = ${JSON.stringify(beats)};\nexport const FRAMES = 180;\n`)
    expect(partsOf(tsx).error).toMatch(/<Callout beat=\{4\}> is on screen 0.5 s/)
  })
})

describe("a part moved on the strip", () => {
  it("is written back on the beats", () => {
    const tsx = project(screen, `export const BEATS = ${JSON.stringify(beats)};\nexport const FRAMES = 180;\n`)
    const out = withParts(tsx, screen, [{ i: 2, from: 47, to: 133 }])
    expect(out).toContain(`<Callout beat={3} untilBeat={8} label="1/2" title="Pick its stone" />`)
    expect(out).toContain(`<Hook beat={0} untilBeat={3}`)
  })

  it("is written back on the words, with until added and the phrase that says it", () => {
    const tsx = project(voice, "export const FRAMES = 200;\n")
    const out = withParts(tsx, voice, [{ i: 2, from: 41, to: 118 }])
    // "some" starts at 40 (one word, said once); "keep" ends at 118
    expect(out).toContain(`<Callout say="some" until="keep" label="1/2" title="Name it" />`)
  })

  it("picks which time a phrase is said when it's said before", () => {
    const again = "the rock and the rock".split(" ").map((text, n) => ({ text, from: n * 10, to: n * 10 + 8 }))
    const src = voice.replace(`<Hook say="pick a stone" until="some moss"`, `<Hook say="the rock" until="and"`)
    const tsx = project(src, "export const FRAMES = 200;\n", again)
    const out = withParts(tsx, src, [{ i: 1, from: 30, to: 48 }])
    expect(out).toContain(`<Hook say="the rock" occurrence={2} until="rock" text=`)
  })

  it("keeps frames when it was cued in frames", () => {
    const src = voice.replace(`<Callout say="name your rock"`, `<Callout from={70} seconds={2}`)
    const tsx = project(src, "export const FRAMES = 200;\n")
    expect(withParts(tsx, src, [{ i: 2, from: 90, to: 135 }])).toContain(`<Callout from={90} seconds={1.5} label="1/2"`)
  })

  it("refuses a locked part", () => {
    const tsx = project(screen, `export const BEATS = ${JSON.stringify(beats)};\nexport const FRAMES = 180;\n`)
    expect(() => withParts(tsx, screen, [{ i: 4, from: 0, to: 60 }])).toThrow(/beat=\{AT\}/)
  })
})
