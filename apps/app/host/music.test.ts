import { describe, expect, it } from "vitest"
import { withMidi, withNotes } from "./music"

// a made-up piece's music: a looped bass Part, a chord pad, and a hat Sequence, at 120 bpm (a beat is 0.5 s)
const src = `import { Music, Part, Sequence as Steps, Transport } from "raea/music";

const t = new Transport({ bpm: 120, timeSignature: [4, 4] });
const parts = [
  new Part("bass", [{ time: 0, note: "F2", duration: "4n" }, { time: "0:1:0", note: "F2", duration: "8n" }, { time: "0:2:0", note: 46, duration: "4n" }], { loop: "1m", name: "bass" }),
  new Part("pad", [{ time: 0, note: ["F3", "A3", "C4"], duration: "1m" }], { name: "pad" }),
  new Steps("hat", [null, "C1", null, ["C1", "C1"]], "8n", { loop: true, name: "hat" }),
  new Part("lead", [{ time: 0, note: "A4" }]),
];
`
const n = (start: number, length: number, pitch: number, velocity = 0.8) => ({ start, length, pitch, velocity })

describe("notes edited on the roll", () => {
  it("moves a Part's event in its own notation, every pass of the loop with it", () => {
    // the second pass's second note (at 2.5 s) moved a sixteenth later and up a tone
    const out = withNotes(src, [{ key: "music:bass:1:1:0", from: n(2.5, 0.25, 41), to: n(2.625, 0.25, 43) }])
    expect(out).toContain(`{ time: "0:1:1", note: "G2", duration: "8n" }`)
  })

  // velocities on the roll are the manifest's, the part's gain in them: halved there is the event's own 0.8 halved
  it("writes a length as a note value when one fits, else seconds, and a MIDI number stays a number", () => {
    const out = withNotes(src, [
      { key: "music:bass:0:0:0", from: n(0, 0.5, 41), to: n(0, 0.75, 41) },
      { key: "music:bass:0:2:0", from: n(1, 0.5, 46, 0.4), to: n(1, 0.3, 48, 0.2) },
    ])
    expect(out).toContain(`{ time: 0, note: "F2", duration: "4n." }`)
    expect(out).toContain(`{ time: "0:2:0", note: 48, duration: 0.3, velocity: 0.4 }`)
  })

  it("changes one note of a chord", () => {
    const out = withNotes(src, [{ key: "music:pad:0:0:1", from: n(0, 2, 57), to: n(0, 2, 56) }])
    expect(out).toContain(`note: ["F3", "G#3", "C4"]`)
  })

  it("takes a Sequence step's new pitch, nested steps counted in order, and refuses a new time", () => {
    expect(withNotes(src, [{ key: "music:hat:0:2:0", from: n(0.875, 0.1, 24), to: n(0.875, 0.1, 25) }])).toContain(`[null, "C1", null, ["C1", "C#1"]]`)
    expect(() => withNotes(src, [{ key: "music:hat:0:0:0", from: n(0.25, 0.1, 24), to: n(0.5, 0.1, 24) }])).toThrow(/is a Sequence/)
  })

  it("removes an event", () => {
    const out = withNotes(src, [{ key: "music:bass:0:1:0", from: n(0.5, 0.25, 41) }])
    expect(out).toContain(`[{ time: 0, note: "F2", duration: "4n" }, { time: "0:2:0", note: 46, duration: "4n" }]`)
  })

  it("refuses a part with no name", () => {
    expect(() => withNotes(src, [{ key: "music:p3:0:0:0", from: n(0, 0.25, 69), to: n(0, 0.25, 70) }])).toThrow(/give it \{name/)
  })
})

describe("a MIDI track imported into a Part", () => {
  // a bar of 4/4 at 120 bpm is 2 s: a dotted-quarter A1 at the top, a chord on beat 3 at velocity 0.6, a note off the grid
  const midi = [
    { midi: 33, time: 0, duration: 0.75, velocity: 0.8 },
    { midi: 57, time: 1, duration: 1, velocity: 0.6 },
    { midi: 60, time: 1, duration: 1, velocity: 0.6 },
    { midi: 64, time: 3.07, duration: 0.3, velocity: 0.8 },
  ]
  it("replaces its events in the composition's notation, a chord where notes start together, its loop over the bars filled", () => {
    const out = withMidi(src, "bass", midi)
    expect(out).toContain(`new Part("bass", [{ time: "0:0:0", note: "A1", duration: "4n." }, { time: "0:2:0", note: ["A3", "C4"], duration: "2n", velocity: 0.6 }, { time: 3.07, note: "E4", duration: 0.3 }], { loop: "2m", name: "bass" })`)
  })

  it("refuses a Sequence and a part it can't find", () => {
    expect(() => withMidi(src, "hat", midi)).toThrow(/Sequence of steps/)
    expect(() => withMidi(src, "lead", midi)).toThrow(/no Part named "lead"/)
  })
})
