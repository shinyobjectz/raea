import { describe, expect, it } from "vitest"
import { curveCut, sequencesOf, withSequences } from "./sequences"

const src = [
  'import { AbsoluteFill, Composition, Sequence, Video, registerRoot } from "raea"',
  "function Promo() {",
  "  return (",
  "    <AbsoluteFill>",
  "      <Sequence from={0} durationInFrames={45}>",
  "        <h1>Hello</h1>",
  "      </Sequence>",
  "      <Sequence from={45} durationInFrames={45} name=\"Take\">",
  '        <Video src="take.mp4" startFrom={30} />',
  "        <Sequence from={10} durationInFrames={20}>",
  "          <p>Inner</p>",
  "        </Sequence>",
  "      </Sequence>",
  "    </AbsoluteFill>",
  "  )",
  "}",
  "registerRoot(() => <Composition id=\"promo\" width={1920} height={1080} fps={30} durationInFrames={90} component={Promo} />)",
  "",
].join("\n")

describe("the timeline is the composition (E3)", () => {
  it("reads each Sequence as a clip at its span, nested ones in their parent's time and below it", () => {
    const { clips, fps, total } = sequencesOf(src)
    expect([fps, total]).toEqual([30, 90])
    expect(clips.map((c) => [c.label, c.from, c.to, c.lane])).toEqual([
      ["Hello", 0, 45, 0],
      ["Take", 45, 90, 0],
      ["Inner", 55, 75, 1],
    ])
  })

  it("moves a clip by rewriting its from, in its parent's time", () => {
    const i = sequencesOf(src).clips.find((c) => c.label === "Inner")!.i
    const out = withSequences(src, [{ op: "move", i, from: 65, to: 85 }])
    expect(out).toContain("<Sequence from={20} durationInFrames={20}>")
  })

  it("carries a clip cut where the composition ends without cutting what its code says it lasts", () => {
    // Take carried 30 later runs past the end (90): shown cut at 90, written 45 long all the same
    const take = () => sequencesOf(src).clips.find((c) => c.label === "Take")!
    const late = withSequences(src, [{ op: "move", i: take().i, from: 75, to: 120 }])
    const cut = sequencesOf(late).clips.find((c) => c.label === "Take")!
    expect([cut.from, cut.to, cut.written]).toEqual([75, 90, 45])
    // carried back as it is shown (15 long), it comes back 45 long; trimmed, it is as long as the trim
    expect(withSequences(late, [{ op: "move", i: cut.i, from: 45, to: 60 }])).toContain('<Sequence from={45} durationInFrames={45} name="Take">')
    expect(withSequences(late, [{ op: "move", i: cut.i, from: 75, to: 85 }])).toContain('<Sequence from={75} durationInFrames={10} name="Take">')
    expect(take().written).toBeUndefined()
  })

  it("splits a clip into two that meet at the playhead, its media keeping their place", () => {
    const i = sequencesOf(src).clips.find((c) => c.label === "Take")!.i
    const out = withSequences(src, [{ op: "split", i, at: 60 }])
    expect(out).toContain('<Sequence from={45} durationInFrames={15} name="Take">')
    expect(out).toContain('<Sequence from={60} durationInFrames={30} name="Take">\n        <Video src="take.mp4" startFrom={45} />')
    // the split made a clip: the next operation sees four
    expect(sequencesOf(out).clips).toHaveLength(5)
  })

  it("deletes a clip with its line, and the next operation counts without it", () => {
    const first = sequencesOf(src).clips[0].i
    const out = withSequences(src, [{ op: "delete", i: first }])
    expect(out).not.toContain("Hello")
    expect(out.split("\n").length).toBe(src.split("\n").length - 3)
    const take = sequencesOf(out).clips.find((c) => c.label === "Take")!
    expect(withSequences(out, [{ op: "move", i: take.i, from: 0, to: 45 }])).toContain('<Sequence from={0} durationInFrames={45} name="Take">')
  })

  it("leaves a clip set in code alone, and says so", () => {
    const locked = src.replace("from={45} durationInFrames={45}", "from={45} durationInFrames={LEN}")
    const c = sequencesOf(locked).clips.find((x) => x.label === "Take")!
    expect(c.locked).toBe("durationInFrames")
    expect(() => withSequences(locked, [{ op: "move", i: c.i, from: 40, to: 80 }])).toThrow(/set in code/)
  })

  it("keys a clip by wrapping what it holds in one <Nudge keys>, re-written in place, and reads them back (TL5d)", () => {
    const keyed = withSequences(src, [{ op: "keys", i: 1, keys: { scale: [[0, 1], [30, 1.15, [0.2, 0, 0, 1]]] } }])
    expect(keyed).toContain('import { AbsoluteFill, Composition, Sequence, Video, registerRoot, Nudge } from "raea"')
    expect(keyed).toContain("<Sequence from={0} durationInFrames={45}><Nudge keys={{ scale: [[0, 1], [30, 1.15, [0.2, 0, 0, 1]]] }}>")
    expect(keyed).toContain("</Nudge></Sequence>")
    // the clips are where they were (a Nudge isn't counted), and the first carries its keys
    const clips = sequencesOf(keyed).clips
    expect(clips.map((c) => c.i)).toEqual(sequencesOf(src).clips.map((c) => c.i))
    expect(clips[0].keys).toEqual({ scale: [[0, 1], [30, 1.15, [0.2, 0, 0, 1]]] })
    // a second property and a hold: the one prop re-written, no second wrapper
    const again = withSequences(keyed, [{ op: "keys", i: 1, keys: { scale: [[0, 1, "hold"], [30, 1.15]], opacity: [[0, 0], [10, 1]] } }])
    expect(again.match(/<Nudge /g)?.length).toBe(1)
    expect(again).toContain('<Nudge keys={{ scale: [[0, 1, "hold"], [30, 1.15]], opacity: [[0, 0], [10, 1]] }}>')
    // the last key removed: the prop goes
    const none = withSequences(again, [{ op: "keys", i: 1, keys: {} }])
    expect(none).toContain("<Nudge>")
    expect(sequencesOf(none).clips[0].keys).toBeUndefined()
  })

  it("keys a mask's, a key's and a crop's numbers by a dotted name, quoted, beside the placement's, and reads them back (TL5a)", () => {
    const keys = { scale: [[0, 1]], "mask.feather": [[0, 0], [30, 0.4, "hold"]], "crop.left": [[10, 0.2]] } as const
    const keyed = withSequences(src, [{ op: "keys", i: 1, keys: keys as never }])
    expect(keyed).toContain('<Nudge keys={{ scale: [[0, 1]], "mask.feather": [[0, 0], [30, 0.4, "hold"]], "crop.left": [[10, 0.2]] }}>')
    expect(sequencesOf(keyed).clips[0].keys).toEqual(keys)
  })

  it("leaves keys set in code alone, and says so", () => {
    const coded = src.replace("<h1>Hello</h1>", "<Nudge keys={myKeys}><h1>Hello</h1></Nudge>")
    expect(sequencesOf(coded).clips[0].keys).toBeUndefined()
    expect(() => withSequences(coded, [{ op: "keys", i: 1, keys: { scale: [[0, 1]] } }])).toThrow("set in code")
  })

  it("lists a sequence of words as text, rewrites its words, and adds words as a new sequence (TL7c)", () => {
    const hello = sequencesOf(src).clips[0]
    expect(hello.text).toBe("Hello")
    // one that holds footage, or more than one run of words, isn't a text clip
    expect(sequencesOf(src).clips.find((c) => c.label.startsWith("Take"))!.text).toBeUndefined()
    const said = withSequences(src, [{ op: "words", i: hello.i, text: "Goodbye, all" }])
    expect(said).toContain("<h1>Goodbye, all</h1>")
    expect(sequencesOf(said).clips[0].text).toBe("Goodbye, all")
    // what JSX would read as code is written as a string
    expect(withSequences(src, [{ op: "words", i: hello.i, text: "5 < 6 {really}" }])).toContain('<h1>{"5 < 6 {really}"}</h1>')
    const take = sequencesOf(src).clips.find((c) => c.label.startsWith("Take"))!
    expect(() => withSequences(src, [{ op: "words", i: take.i, text: "x" }])).toThrow("more than words")
    // new words: a sequence of their own after the last, read back as a text clip where it was put
    const added = withSequences(src, [{ op: "text", at: 20, frames: 40, text: "Sale ends Friday" }])
    expect(added).toMatch(/<Sequence from=\{20\} durationInFrames=\{40\} name="Text">\n\s+<AbsoluteFill style=/)
    expect(added).toContain(">Sale ends Friday</h1>")
    const clip = sequencesOf(added).clips.find((c) => c.text === "Sale ends Friday")!
    expect(clip).toMatchObject({ from: 20, to: 60 })
    // with a style of its own: where it stands and how it is drawn
    const neon = withSequences(src, [{ op: "text", at: 0, frames: 30, text: "Tonight", style: { place: "center", style: { color: "#39ff14", fontSize: 96 } } }])
    expect(neon).toContain('<AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>')
    expect(neon).toContain('<h1 style={{ margin: 0, textAlign: "center", color: "#39ff14", fontSize: 96 }}>Tonight</h1>')
    expect(() => withSequences(src, [{ op: "text", at: 0, frames: 30, text: "x", style: { place: "center", style: { color: "red; } }" } } }])).toThrow("plain CSS values")
    // and it is the composition's still: the sequences it had are where they were
    expect(sequencesOf(added).clips.filter((c) => c.text !== "Sale ends Friday").map((c) => [c.from, c.to])).toEqual(sequencesOf(src).clips.map((c) => [c.from, c.to]))
  })

  it("adds an effect as a sequence holding an <Effect>, lists it as an effect clip, and rewrites its kind and amount (TL7b)", () => {
    const added = withSequences(src, [{ op: "effect", at: 30, frames: 40, kind: "mono", amount: 1 }])
    expect(added).toMatch(/<Sequence from=\{30\} durationInFrames=\{40\} name="Effect: mono">\n\s+<Effect kind="mono" \/>\n\s+<\/Sequence>/)
    expect(added).toMatch(/import \{[^}]*\bEffect\b[^}]*\} from "raea"/)
    const clip = sequencesOf(added).clips.find((c) => c.effect)!
    expect(clip).toMatchObject({ from: 30, to: 70, effect: { kind: "mono", amount: 1 } })
    // it is written after the sequences it covers, so it is on what they draw
    expect(added.indexOf("<Effect")).toBeGreaterThan(added.indexOf('name="Take"'))
    const tuned = withSequences(added, [{ op: "fx", i: clip.i, kind: "blur", amount: 0.4 }])
    expect(tuned).toContain('<Effect amount={0.4} kind="blur" />')
    expect(tuned).toContain('name="Effect: blur"')
    expect(sequencesOf(tuned).clips.find((c) => c.effect)).toMatchObject({ effect: { kind: "blur", amount: 0.4 } })
    // moved and split like any sequence; one that isn't an effect clip refuses
    expect(sequencesOf(withSequences(tuned, [{ op: "move", i: clip.i, from: 10, to: 30 }])).clips.find((c) => c.effect)).toMatchObject({ from: 10, to: 30 })
    expect(() => withSequences(src, [{ op: "fx", i: sequencesOf(src).clips[0].i, amount: 0.5 }])).toThrow("isn't an effect clip")
    // a plugin's effect is written with the parts that draw it, and read back with them
    const dream = withSequences(src, [{ op: "effect", at: 0, frames: 30, kind: "dream", amount: 0.5, parts: [["blur", 0, 6, "px"], ["saturate", 1, 1.6]] }])
    expect(dream).toContain('<Effect kind="dream" parts={[["blur",0,6,"px"],["saturate",1,1.6]]} amount={0.5} />')
    expect(sequencesOf(dream).clips.find((c) => c.effect)!.effect).toEqual({ kind: "dream", amount: 0.5, parts: [["blur", 0, 6, "px"], ["saturate", 1, 1.6]] })
    expect(() => withSequences(src, [{ op: "effect", at: 0, frames: 30, kind: "x", amount: 1, parts: [["url", 0, 1]] as never }])).toThrow("an effect's parts")
  })

  it("places a recording as a sequence holding an <Audio> of its file in the media folder, listed as sound under the sequences, its own file for its voice tools (TL8b)", () => {
    const added = withSequences(src, [{ op: "voice", at: 12, frames: 75, file: "added/voice-1.wav" }])
    expect(added).toMatch(/<Sequence from=\{12\} durationInFrames=\{75\} name="Voice">\n\s+<Audio src=\{staticFile\("added\/voice-1.wav"\)\} \/>\n\s+<\/Sequence>/)
    expect(added).toMatch(/import \{[^}]*\bAudio\b[^}]*\} from "raea"/)
    expect(added).toMatch(/import \{[^}]*\bstaticFile\b[^}]*\} from "raea"/)
    const sound = sequencesOf(added, { media: true }).clips.find((c) => c.media === "audio")!
    expect(sound).toMatchObject({ label: "voice-1.wav", from: 12, to: 87, file: "added/voice-1.wav" })
    // never a place on this computer in the code: it would name whose Mac, and break on another (media-in.ts copies it in)
    expect(() => withSequences(src, [{ op: "voice", at: 0, frames: 10, file: "/Users/you/p/attachments/voice-1.wav" }])).toThrow("named by its path in the composition's media folder")
    expect(() => withSequences(src, [{ op: "voice", at: 0, frames: 10, file: "../voice.wav" }])).toThrow("named by its path in the composition's media folder")
    expect(() => withSequences(src, [{ op: "voice", at: 0, frames: 10, file: "notes.txt" }])).toThrow("named by its path in the composition's media folder")
  })

  it("puts a file of the project's in as a sequence holding it, by its path in the media folder, beside the clip the timeline puts it after or before (TL3j)", () => {
    const [hello, take] = sequencesOf(src).clips
    // footage after Hello, Take moved on by its length first (the SDK's magnet): drawn between them in the code
    const after = withSequences(src, [{ op: "move", i: take.i, from: 105, to: 150 }, { op: "media", at: 45, frames: 60, kind: "video", file: "added/beach.mp4", after: hello.i }])
    expect(after).toContain(['      </Sequence>', '      <Sequence from={45} durationInFrames={60} name="beach.mp4">', '        <Video src={staticFile("added/beach.mp4")} style={{ width: "100%", height: "100%", objectFit: "contain" }} />', '      </Sequence>', '      <Sequence from={105} durationInFrames={45} name="Take">'].join("\n"))
    expect(after).toMatch(/import \{[^}]*\bstaticFile\b[^}]*\} from "raea"/)
    const read = sequencesOf(after, { media: true }).clips
    expect(read.filter((c) => c.lane === 0 && !c.media).map((c) => [c.label, c.from, c.to])).toEqual([["Hello", 0, 45], ["beach.mp4", 45, 105], ["Take", 105, 150]])
    expect(read.find((c) => c.media === "video" && c.label === "beach.mp4")).toMatchObject({ from: 45, to: 105 })
    // the film is longer by the footage's length
    expect(after).toContain('fps={30} durationInFrames={150} component={Promo}')
    expect(sequencesOf(after).total).toBe(150)
    // a still before Hello, on a line of its own above it
    const before = withSequences(src, [{ op: "media", at: 0, frames: 90, kind: "image", file: "card.png", before: hello.i }])
    expect(before).toContain(['    <AbsoluteFill>', '      <Sequence from={0} durationInFrames={90} name="card.png">', '        <Img src={staticFile("card.png")} style={{ width: "100%", height: "100%", objectFit: "contain" }} />', '      </Sequence>', '      <Sequence from={0} durationInFrames={45}>'].join("\n"))
    expect(before).toMatch(/import \{[^}]*\bImg\b[^}]*\} from "raea"/)
    // a sound: after the composition's last
    const sound = withSequences(src, [{ op: "media", at: 12, frames: 75, kind: "audio", file: "sounds/bed.wav" }])
    expect(sound).toMatch(/<\/Sequence>\n {6}<Sequence from=\{12\} durationInFrames=\{75\} name="bed.wav">\n {8}<Audio src=\{staticFile\("sounds\/bed.wav"\)\} \/>\n {6}<\/Sequence>\n {4}<\/AbsoluteFill>/)
    for (const file of ["/p/media/beach.mp4", "../beach.mp4", "beach.txt"]) expect(() => withSequences(src, [{ op: "media", at: 0, frames: 30, kind: "video", file }])).toThrow("named by its path in the composition's media folder")
  })

  it("places a sequence by its <Nudge>'s still props: mirrored, cropped, scaled; rewritten in place, taken off at their plain values (TL3h)", () => {
    const hello = sequencesOf(src).clips[0]
    const placed = withSequences(src, [{ op: "nudge", i: hello.i, look: { scale: 1.2, mirror: true, crop: [0.1, 0, 0, 0.25] } }])
    expect(placed).toContain("<Nudge scale={1.2} mirror crop={[0.1, 0, 0, 0.25]}><h1>Hello</h1></Nudge>".replace("><h1>", ">\n        <h1>").replace("</h1><", "</h1>\n      <"))
    expect(placed).toMatch(/import \{[^}]*\bNudge\b[^}]*\} from "raea"/)
    expect(sequencesOf(placed).clips[0].look).toEqual({ scale: 1.2, mirror: true, crop: [0.1, 0, 0, 0.25] })
    // turned as well, unmirrored: the line rewritten where it is
    const again = withSequences(placed, [{ op: "nudge", i: hello.i, look: { scale: 1.2, rotate: 90, crop: [0.1, 0, 0, 0.25] } }])
    expect(again).toContain("<Nudge rotate={90} scale={1.2} crop={[0.1, 0, 0, 0.25]}>")
    expect(sequencesOf(again).clips[0].look).toEqual({ scale: 1.2, rotate: 90, crop: [0.1, 0, 0, 0.25] })
    // back to plain: no props left on it
    const plain = withSequences(again, [{ op: "nudge", i: hello.i, look: {} }])
    expect(plain).toContain("<Nudge>")
    expect(sequencesOf(plain).clips[0].look).toBeUndefined()
    // a prop set in code is left to the code
    const coded = placed.replace("scale={1.2}", "scale={BIG}")
    expect(() => withSequences(coded, [{ op: "nudge", i: hello.i, look: { scale: 2 } }])).toThrow("scale is set in code")
    expect(() => withSequences(src, [{ op: "nudge", i: hello.i, look: { crop: [1, 0, 0, 0] } }])).toThrow("a crop is four shares")
  })

  it("masks, blends and keys a sequence by its <Nudge mask blend chroma>: written as plain values, read back, taken off; one set in code left to it (TL7f)", () => {
    const hello = sequencesOf(src).clips[0]
    const look = { scale: 1.2, mask: { kind: "circle" as const, x: 0.3, w: 0.28125, feather: 0.2, invert: true }, blend: "screen" as const, chroma: { color: "#00ff00", strength: 0.6 } }
    const cut = withSequences(src, [{ op: "nudge", i: hello.i, look }])
    expect(cut).toContain('<Nudge scale={1.2} mask={{ kind: "circle", x: 0.3, w: 0.281, feather: 0.2, invert: true }} blend="screen" chroma={{ color: "#00ff00", strength: 0.6 }}>')
    expect(sequencesOf(cut).clips[0].look).toEqual({ ...look, mask: { ...look.mask, w: 0.281 } })
    // the blend changed, the mask and key taken off: rewritten where they are, the rest gone
    const less = withSequences(cut, [{ op: "nudge", i: hello.i, look: { scale: 1.2, blend: "multiply" } }])
    expect(less).toContain('<Nudge scale={1.2} blend="multiply">')
    expect(sequencesOf(less).clips[0].look).toEqual({ scale: 1.2, blend: "multiply" })
    // normal is no blend; a blend written in braces reads the same
    expect(withSequences(less, [{ op: "nudge", i: hello.i, look: { scale: 1.2, blend: "normal" } }])).toContain("<Nudge scale={1.2}>")
    expect(sequencesOf(less.replace('blend="multiply"', 'blend={"multiply"}')).clips[0].look).toEqual({ scale: 1.2, blend: "multiply" })
    // a mask made in code (a variable, a value worked out) is the code's
    const coded = cut.replace('x: 0.3', "x: SPOT")
    expect(sequencesOf(coded).clips[0].look).toEqual({ scale: 1.2, blend: "screen", chroma: { color: "#00ff00", strength: 0.6 } })
    expect(() => withSequences(coded, [{ op: "nudge", i: hello.i, look: { mask: { kind: "rect" } } }])).toThrow("mask is set in code")
    // what sdk/video can't draw is refused
    expect(() => withSequences(src, [{ op: "nudge", i: hello.i, look: { chroma: { color: "#777777" } } }])).toThrow("is grey")
    expect(() => withSequences(src, [{ op: "nudge", i: hello.i, look: { blend: "glow" as never } }])).toThrow("a blend is one of")
  })

  it("adjusts a sequence by its <Nudge adjust>: the kinds not 0 in CapCut's order, read back, taken off (TL7g)", () => {
    const hello = sequencesOf(src).clips[0]
    const adjusted = withSequences(src, [{ op: "nudge", i: hello.i, look: { scale: 1.2, adjust: { vignette: 0.5, contrast: 0.3, temperature: -0.2 } } }])
    expect(adjusted).toContain("<Nudge scale={1.2} adjust={{ contrast: 0.3, temperature: -0.2, vignette: 0.5 }}>")
    expect(sequencesOf(adjusted).clips[0].look).toEqual({ scale: 1.2, adjust: { contrast: 0.3, temperature: -0.2, vignette: 0.5 } })
    // all of it back to as shot: the prop goes
    expect(withSequences(adjusted, [{ op: "nudge", i: hello.i, look: { scale: 1.2 } }])).toContain("<Nudge scale={1.2}>")
    // out of range is refused
    expect(() => withSequences(src, [{ op: "nudge", i: hello.i, look: { adjust: { grain: 2 } } }])).toThrow("grain is from 0 to 1")
  })

  it("puts a speed curve on a clip's footage: its speedCurve and endAt written, its rate gone, its length the curve's, and read back (TL6b)", () => {
    const take = sequencesOf(src).clips.find((c) => c.label.startsWith("Take"))!
    const fast = withSequences(src, [{ op: "speed", i: take.i, speed: 2 }])
    // over the 45 frames of footage it showed, taking 30 frames
    const curved = withSequences(fast, [{ op: "curve", i: take.i, curve: [[0, 1], [0.5, 4], [1, 1]], source: 45, frames: 30 }])
    expect(curved).toContain('<Video endAt={75} speedCurve={[[0, 1], [0.5, 4], [1, 1]]} src="take.mp4" startFrom={30} />')
    expect(curved).toMatch(/<Sequence from=\{45\} durationInFrames=\{30\} name="Take">/)
    const read = sequencesOf(curved).clips.find((c) => c.i === take.i)!
    expect(read).toMatchObject({ from: 45, to: 75, curve: [[0, 1], [0.5, 4], [1, 1]], shows: 45 })
    expect(read.speed).toBeUndefined()
    // changed in place, and one speed or a split refused while it is on
    expect(withSequences(curved, [{ op: "curve", i: take.i, curve: [[0, 2], [1, 2]], source: 45, frames: 23 }])).toContain("speedCurve={[[0, 2], [1, 2]]} src")
    expect(() => withSequences(curved, [{ op: "speed", i: take.i, speed: 2 }])).toThrow("take the curve off")
    // split in two: each half plays its own part of the curve over its own part of the footage
    const flat = withSequences(fast, [{ op: "curve", i: take.i, curve: [[0, 2], [1, 2]], source: 60, frames: 30 }])
    const halves = sequencesOf(withSequences(flat, [{ op: "split", i: take.i, at: 55 }])).clips.filter((c) => c.curve)
    // 10 frames in at 2x: 20 frames of footage played, 40 left
    expect(halves.map((c) => [c.from, c.to, c.shows, c.curve])).toEqual([[45, 55, 20, [[0, 2], [1, 2]]], [55, 75, 40, [[0, 2], [1, 2]]]])
    const ramp = curveCut([[0, 1], [1, 3]], 120, (60 * Math.log(2)) / 1)
    // a ramp from 1x to 3x over 120 frames reaches 2x at its middle, after 60 ln 2 frames
    expect(ramp.source).toBeCloseTo(60, 6)
    expect(ramp.first).toEqual([[0, 1], [1, expect.closeTo(2, 6)]])
    expect(ramp.second).toEqual([[0, expect.closeTo(2, 6)], [1, 3]])
    // off again: the same footage at 1x
    const off = withSequences(curved, [{ op: "curve", i: take.i, curve: null, source: 45, frames: 45 }])
    expect(off).toContain('<Video endAt={75} src="take.mp4" startFrom={30} />')
    expect(sequencesOf(off).clips.find((c) => c.i === take.i)).toMatchObject({ from: 45, to: 90 })
    // a curve written as code is left alone
    const coded = curved.replace("speedCurve={[[0, 1], [0.5, 4], [1, 1]]}", "speedCurve={CURVE}")
    expect(() => withSequences(coded, [{ op: "curve", i: take.i, curve: [[0, 2]], source: 45, frames: 23 }])).toThrow("set in code")
  })

  it("speeds a clip's footage: its playbackRate written, its length following, and read back (TL6a)", () => {
    // the second sequence (45 to 90) holds a <Video>: twice as fast, it is half as long
    const take = sequencesOf(src).clips.find((c) => c.label.startsWith("Take"))!
    const fast = withSequences(src, [{ op: "speed", i: take.i, speed: 2 }])
    expect(fast).toContain('<Video playbackRate={2} src="take.mp4" startFrom={30} />')
    expect(fast).toMatch(/<Sequence from=\{45\} durationInFrames=\{23\} name="Take">/)
    expect(sequencesOf(fast).clips.find((c) => c.i === take.i)).toMatchObject({ from: 45, to: 68, speed: 2 })
    // back to 1: as long as it was (it ends with the composition), and no speed said
    const back = sequencesOf(withSequences(fast, [{ op: "speed", i: take.i, speed: 1 }])).clips.find((c) => c.i === take.i)!
    expect(back.to - back.from).toBe(45)
    expect(back.speed).toBeUndefined()
    // a sequence with no footage has no speed to set
    const hello = sequencesOf(src).clips[0]
    expect(() => withSequences(src, [{ op: "speed", i: hello.i, speed: 2 }])).toThrow("holds no footage")
  })

  it("a transition on a cut is a <Transition> around each part: out on the one before, in on the one after (TL7a)", () => {
    const [hello, take] = [sequencesOf(src).clips[0], sequencesOf(src).clips.find((c) => c.label.startsWith("Take"))!]
    const cut = withSequences(src, [
      { op: "edge", i: hello.i, side: "out", kind: "slide", frames: 8 },
      { op: "edge", i: take.i, side: "in", kind: "slide", frames: 7 },
    ])
    expect(cut).toContain('<Sequence from={0} durationInFrames={45}><Transition out={{ kind: "slide", frames: 8 }}>')
    expect(cut).toContain('name="Take"><Transition in={{ kind: "slide", frames: 7 }}>')
    expect(cut).toMatch(/registerRoot, Transition \} from "raea"/)
    // the clips are where they were, and carry how they come in and go out
    const clips = sequencesOf(cut).clips
    expect(clips.map((c) => c.i)).toEqual(sequencesOf(src).clips.map((c) => c.i))
    expect(clips.find((c) => c.i === hello.i)!.out).toEqual({ kind: "slide", frames: 8 })
    expect(clips.find((c) => c.i === take.i)!.in).toEqual({ kind: "slide", frames: 7 })
    // keys made after go inside the transition, which stays the outer wrapper; the kind changed in place; taken off
    const keyed = withSequences(cut, [{ op: "keys", i: hello.i, keys: { scale: [[0, 1], [30, 1.2]] } }])
    expect(keyed).toContain('<Transition out={{ kind: "slide", frames: 8 }}><Nudge keys={{ scale: [[0, 1], [30, 1.2]] }}>')
    expect(sequencesOf(keyed).clips.find((c) => c.i === hello.i)).toMatchObject({ out: { kind: "slide", frames: 8 }, keys: { scale: [[0, 1], [30, 1.2]] } })
    const faded = withSequences(keyed, [{ op: "edge", i: hello.i, side: "out", kind: "fade", frames: 12 }])
    expect(faded.match(/<Transition /g)?.length).toBe(2)
    expect(faded).toContain('<Transition out={{ kind: "fade", frames: 12 }}>')
    expect(sequencesOf(withSequences(faded, [{ op: "edge", i: hello.i, side: "out", kind: "fade", frames: 0 }])).clips.find((c) => c.i === hello.i)!.out).toBeUndefined()
  })

  it("a Combo is the sequence's <Transition combo>, beside its edges, and read back (TL7e)", () => {
    const hello = sequencesOf(src).clips[0]
    const pulsing = withSequences(src, [{ op: "edge", i: hello.i, side: "combo", kind: "pulse", frames: 30 }])
    expect(pulsing).toContain('<Transition combo={{ kind: "pulse", frames: 30 }}>')
    const both = withSequences(pulsing, [{ op: "edge", i: hello.i, side: "in", kind: "zoom", frames: 10 }])
    expect(both).toContain('<Transition in={{ kind: "zoom", frames: 10 }} combo={{ kind: "pulse", frames: 30 }}>')
    expect(sequencesOf(both).clips.find((c) => c.i === hello.i)).toMatchObject({ in: { kind: "zoom", frames: 10 }, combo: { kind: "pulse", frames: 30 } })
    const off = withSequences(both, [{ op: "edge", i: hello.i, side: "combo", kind: "pulse", frames: 0 }])
    expect(sequencesOf(off).clips.find((c) => c.i === hello.i)!.combo).toBeUndefined()
    expect(off).toContain('<Transition in={{ kind: "zoom", frames: 10 }}>')
  })

  it("lists a <Video> or an <Audio> as a clip of its own when asked, and sets its level (TL0c, TL8a)", () => {
    expect(sequencesOf(src).clips.some((c) => c.media)).toBe(false)
    const withSound = src.replace('<h1>Hello</h1>', '<h1>Hello</h1>\n        <Audio src={staticFile("audio/bed.wav")} volume={0.5} />')
    const clips = sequencesOf(withSound, { media: true }).clips
    const video = clips.find((c) => c.media === "video")!, audio = clips.find((c) => c.media === "audio")!
    // each plays where its sequence does, from its place in its file
    expect(video).toMatchObject({ label: "take.mp4", from: 45, to: 90, startFrom: 30 })
    expect(audio).toMatchObject({ label: "bed.wav", from: 0, to: 45, volume: 0.5 })
    // the sequences are numbered as they were
    expect(clips.filter((c) => !c.media).map((c) => c.i)).toEqual(sequencesOf(withSound).clips.map((c) => c.i))
    const louder = withSequences(withSound, [{ op: "level", i: audio.i, volume: 0.8 }, { op: "level", i: video.i, volume: 0.25 }])
    expect(louder).toContain('<Audio src={staticFile("audio/bed.wav")} volume={0.8} />')
    expect(louder).toContain('<Video volume={0.25} src="take.mp4" startFrom={30} />')
    expect(() => withSequences(withSound, [{ op: "level", i: sequencesOf(withSound).clips[0].i, volume: 1 }])).toThrow("no footage or sound")
  })

  it("takes a <Video>'s sound out: the <Video> muted, an <Audio> of the same file played the same way beside it, read back as such (TL4c)", () => {
    const fast = src.replace('<Video src="take.mp4" startFrom={30} />', '<Video src={staticFile("take.mp4")} startFrom={30} playbackRate={1.5} volume={0.6} style={{ width: "100%" }} />')
    const video = sequencesOf(fast, { media: true }).clips.find((c) => c.media === "video")!
    const out = withSequences(fast, [{ op: "extract", i: video.i, at: 45, frames: 45 }])
    expect(out).toContain('<Video muted src={staticFile("take.mp4")} startFrom={30} playbackRate={1.5} volume={0.6} style={{ width: "100%" }} />')
    // after the last sequence at its indent, its own sequence where the footage plays; the style stays with the picture
    expect(out).toContain(['      </Sequence>', '      <Sequence from={45} durationInFrames={45} name="Sound: take.mp4">', '        <Audio src={staticFile("take.mp4")} startFrom={30} playbackRate={1.5} volume={0.6} />', '      </Sequence>', '    </AbsoluteFill>'].join("\n"))
    expect(out).toMatch(/^import \{[^}]*\bAudio\b[^}]*\} from "raea"/)
    const back = sequencesOf(out, { media: true }).clips
    expect(back.find((c) => c.media === "video")).toMatchObject({ muted: true, startFrom: 30, speed: 1.5 })
    expect(back.filter((c) => c.media === "audio").map((c) => [c.label, c.from, c.to, c.startFrom, c.speed, c.volume])).toEqual([["take.mp4", 45, 90, 30, 1.5, 0.6]])
    // once is all: the muted <Video> refuses, and muted={false} is turned on where it is
    expect(() => withSequences(out, [{ op: "extract", i: back.find((c) => c.media === "video")!.i, at: 45, frames: 45 }])).toThrow("its sound is on a sound track already")
    const loud = src.replace('<Video src="take.mp4" startFrom={30} />', '<Video src="take.mp4" muted={false} startFrom={30} />')
    expect(withSequences(loud, [{ op: "extract", i: video.i, at: 45, frames: 45 }])).toContain('<Video src="take.mp4" muted startFrom={30} />')
    // a src or a level worked out in code can't be copied where it may mean something else
    const coded = src.replace('<Video src="take.mp4" startFrom={30} />', "<Video src={clip.file} volume={level} />")
    expect(() => withSequences(coded, [{ op: "extract", i: video.i, at: 45, frames: 45 }])).toThrow("its src and volume are worked out in code")
    expect(() => withSequences(src, [{ op: "extract", i: sequencesOf(src).clips[0].i, at: 0, frames: 45 }])).toThrow("no footage")
  })

  it("plays an <Audio> from a copy with its noise reduced or its voice changed, saying what it was made from, and back (TL8d)", () => {
    const withSound = src.replace("<h1>Hello</h1>", '<h1>Hello</h1>\n        <Audio src={staticFile("audio/line.wav")} startFrom={12} volume={0.5} />')
    const audio = sequencesOf(withSound, { media: true }).clips.find((c) => c.media === "audio")!
    expect(audio).toMatchObject({ file: "audio/line.wav" })
    expect(audio.heard).toBeUndefined()
    const changed = withSequences(withSound, [{ op: "heard", i: audio.i, file: "voice/line-clean-deep-0123456789.wav", of: "audio/line.wav", denoise: true, voice: "deep" }])
    expect(changed).toContain('<Audio src={staticFile("voice/line-clean-deep-0123456789.wav")} data-voice-of="audio/line.wav" data-denoise data-voice="deep" startFrom={12} volume={0.5} />')
    const back = sequencesOf(changed, { media: true }).clips.find((c) => c.media === "audio")!
    expect(back).toMatchObject({ i: audio.i, file: "voice/line-clean-deep-0123456789.wav", heard: { of: "audio/line.wav", denoise: true, voice: "deep" }, startFrom: 12, volume: 0.5 })
    // another change replaces what it says; both off, the file as it was and nothing said
    const robot = withSequences(changed, [{ op: "heard", i: audio.i, file: "voice/line-robot-0123456789.wav", of: "audio/line.wav", voice: "robot" }])
    expect(robot).toContain('<Audio src={staticFile("voice/line-robot-0123456789.wav")} data-voice-of="audio/line.wav" data-voice="robot" startFrom={12} volume={0.5} />')
    expect(withSequences(robot, [{ op: "heard", i: audio.i, file: "audio/line.wav" }])).toBe(withSound)
    // only a sound of the media folder's: footage, a src in code, or a path outside the folder are refused
    const video = sequencesOf(withSound, { media: true }).clips.find((c) => c.media === "video")!
    expect(() => withSequences(withSound, [{ op: "heard", i: video.i, file: "voice/x.wav", of: "take.mp4" }])).toThrow("take a <Video>'s sound out")
    const coded = withSound.replace('src={staticFile("audio/line.wav")}', "src={line}")
    expect(sequencesOf(coded, { media: true }).clips.find((c) => c.media === "audio")!.file).toBeUndefined()
    expect(() => withSequences(coded, [{ op: "heard", i: audio.i, file: "voice/x.wav", of: "line.wav" }])).toThrow("isn't a file of the composition's media folder")
    expect(() => withSequences(withSound, [{ op: "heard", i: audio.i, file: "../secret.wav", of: "audio/line.wav" }])).toThrow("isn't a path in the composition's media folder")
  })

  it("plays a <Video> from a steadied copy, saying what it was made from and at which level, and back (TL7k)", () => {
    const steadied = src.replace('<Video src="take.mp4" startFrom={30} />', '<Video src={staticFile("clips/take.mp4")} startFrom={30} />')
    const video = sequencesOf(steadied, { media: true }).clips.find((c) => c.media === "video")!
    expect(video).toMatchObject({ file: "clips/take.mp4" })
    const held = withSequences(steadied, [{ op: "steady", i: video.i, file: "steady/take-most-0123456789.mp4", of: "clips/take.mp4", level: "most" }])
    expect(held).toContain('<Video src={staticFile("steady/take-most-0123456789.mp4")} data-steady-of="clips/take.mp4" data-steady="most" startFrom={30} />')
    expect(sequencesOf(held, { media: true }).clips.find((c) => c.media === "video")).toMatchObject({ file: "steady/take-most-0123456789.mp4", steady: { of: "clips/take.mp4", level: "most" }, startFrom: 30 })
    expect(withSequences(held, [{ op: "steady", i: video.i, file: "clips/take.mp4" }])).toBe(steadied)
    // only footage
    const withSound = steadied.replace("<h1>Hello</h1>", '<h1>Hello</h1>\n        <Audio src={staticFile("audio/bed.wav")} />')
    const audio = sequencesOf(withSound, { media: true }).clips.find((c) => c.media === "audio")!
    expect(() => withSequences(withSound, [{ op: "steady", i: audio.i, file: "steady/x.mp4", of: "audio/bed.wav", level: "most" }])).toThrow("no footage")
  })

  it("plays a <Video> from a retouched copy, saying what it was made from and by how much, over a steadied one too, and back (TL7n)", () => {
    const own = src.replace('<Video src="take.mp4" startFrom={30} />', '<Video src={staticFile("clips/take.mp4")} startFrom={30} />')
    const video = sequencesOf(own, { media: true }).clips.find((c) => c.media === "video")!
    const touched = withSequences(own, [{ op: "retouch", i: video.i, file: "retouch/take-0123456789.mp4", of: "clips/take.mp4", smooth: 0.4, slim: 0, eyes: 0.255 }])
    // (an amount of 0 isn't written)
    expect(touched).toContain('<Video src={staticFile("retouch/take-0123456789.mp4")} data-retouch-of="clips/take.mp4" data-retouch-smooth={0.4} data-retouch-eyes={0.26} startFrom={30} />')
    expect(sequencesOf(touched, { media: true }).clips.find((c) => c.media === "video")).toMatchObject({ file: "retouch/take-0123456789.mp4", retouch: { of: "clips/take.mp4", smooth: 0.4, eyes: 0.26 }, startFrom: 30 })
    // other amounts: the old ones go
    expect(withSequences(touched, [{ op: "retouch", i: video.i, file: "retouch/take-abcdefabcd.mp4", of: "clips/take.mp4", brighten: 1 }])).toContain('<Video src={staticFile("retouch/take-abcdefabcd.mp4")} data-retouch-of="clips/take.mp4" data-retouch-brighten={1} startFrom={30} />')
    expect(withSequences(touched, [{ op: "retouch", i: video.i, file: "clips/take.mp4" }])).toBe(own)
    // over a steadied copy: made from it, the steadying kept under it; Stabilise can't change under it, but it comes off
    const held = withSequences(own, [{ op: "steady", i: video.i, file: "steady/take-most-0123456789.mp4", of: "clips/take.mp4", level: "most" }])
    const both = withSequences(held, [{ op: "retouch", i: video.i, file: "retouch/take-most-0123456789-fedcba9876.mp4", of: "steady/take-most-0123456789.mp4", smooth: 0.5 }])
    expect(sequencesOf(both, { media: true }).clips.find((c) => c.media === "video")).toMatchObject({ file: "retouch/take-most-0123456789-fedcba9876.mp4", steady: { of: "clips/take.mp4", level: "most" }, retouch: { of: "steady/take-most-0123456789.mp4", smooth: 0.5 } })
    expect(() => withSequences(both, [{ op: "steady", i: video.i, file: "clips/take.mp4" }])).toThrow("take Retouch off first")
    expect(withSequences(both, [{ op: "retouch", i: video.i, file: "steady/take-most-0123456789.mp4" }])).toBe(held)
    // only footage, amounts 0 to 1
    const withSound = own.replace("<h1>Hello</h1>", '<h1>Hello</h1>\n        <Audio src={staticFile("audio/bed.wav")} />')
    const audio = sequencesOf(withSound, { media: true }).clips.find((c) => c.media === "audio")!
    expect(() => withSequences(withSound, [{ op: "retouch", i: audio.i, file: "retouch/x.mp4", of: "audio/bed.wav", smooth: 0.4 }])).toThrow("no footage")
    expect(() => withSequences(own, [{ op: "retouch", i: video.i, file: "retouch/x.mp4", of: "clips/take.mp4", slim: 2 }])).toThrow("from 0 to 1")
  })

  it("puts a cutout on a <Video> as the mattes it wears, read back, brushed with its strokes, and off again (TL7l, TL7m)", () => {
    // (a src written with staticFile has it imported)
    const own = src.replace("Video, registerRoot }", "Video, registerRoot, staticFile }").replace('<Video src="take.mp4" startFrom={30} />', '<Video src={staticFile("clips/take.mp4")} startFrom={30} />')
    const video = sequencesOf(own, { media: true }).clips.find((c) => c.media === "video")!
    const matte = { dir: "matte/take-person-0123456789", fps: 30, every: 1, count: 240 }
    const cut = withSequences(own, [{ op: "cutout", i: video.i, kind: "person", matte }])
    expect(cut).toContain('<Video src={staticFile("clips/take.mp4")} matte={{ src: staticFile("matte/take-person-0123456789"), fps: 30, count: 240 }} data-matte="person" startFrom={30} />')
    expect(sequencesOf(cut, { media: true }).clips.find((c) => c.media === "video")).toMatchObject({ file: "clips/take.mp4", cutout: { ...matte, kind: "person" }, startFrom: 30 })
    // brushed: the second and the strokes too, one each few frames when the file is long
    const strokes = JSON.stringify([{ size: 0.05, points: [[0.5, 0.5]] }])
    const brushed = withSequences(cut, [{ op: "cutout", i: video.i, kind: "brushed", matte: { ...matte, dir: "matte/take-brushed-abcdefabcd", every: 3, count: 80 }, at: 1.23456, strokes }])
    expect(brushed).toContain(`matte={{ src: staticFile("matte/take-brushed-abcdefabcd"), fps: 30, every: 3, count: 80 }} data-matte="brushed" data-brush-at={1.2346} data-brush-strokes={${JSON.stringify(strokes)}}`)
    expect(sequencesOf(brushed, { media: true }).clips.find((c) => c.media === "video")!.cutout).toEqual({ dir: "matte/take-brushed-abcdefabcd", fps: 30, every: 3, count: 80, kind: "brushed", at: 1.2346, strokes })
    // off: as it was, character for character
    expect(withSequences(brushed, [{ op: "cutout", i: video.i }])).toBe(own)
    // what plays under it can't change while it is on
    expect(() => withSequences(cut, [{ op: "steady", i: video.i, file: "steady/x.mp4", of: "clips/take.mp4", level: "most" }])).toThrow("take the cutout off first")
    expect(() => withSequences(cut, [{ op: "retouch", i: video.i, file: "retouch/x.mp4", of: "clips/take.mp4", smooth: 0.4 }])).toThrow("take the cutout off first")
    // only footage, a folder of the media folder
    expect(() => withSequences(own, [{ op: "cutout", i: video.i, kind: "person", matte: { ...matte, dir: "../elsewhere" } }])).toThrow("isn't a folder")
    const withSound = own.replace("<h1>Hello</h1>", '<h1>Hello</h1>\n        <Audio src={staticFile("audio/bed.wav")} />')
    const audio = sequencesOf(withSound, { media: true }).clips.find((c) => c.media === "audio")!
    expect(() => withSequences(withSound, [{ op: "cutout", i: audio.i, kind: "person", matte }])).toThrow("no footage")
  })
})
