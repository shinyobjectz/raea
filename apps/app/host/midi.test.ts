import { describe, expect, it } from "vitest"
import { parseMidi, writeMidi } from "../../../sdk/audio/src/midi.ts"
import { withMidiFiles } from "./midi"

const src = `import { Part, Transport } from "raea/music";
const t = new Transport({ bpm: 120 });
const parts = [new Part("bass", [{ time: 0, note: "F2", duration: "4n" }], { loop: "1m", name: "bass" })];
`
const file = (tracks: { name: string; notes: { midi: number; time: number; duration: number; velocity: number }[] }[]) =>
  Buffer.from(writeMidi({ bpm: 120, timeSignature: [4, 4], ppq: 480 }, tracks.map((t) => ({ ...t, channel: 0 })))).toString("base64")

describe("a .mid file imported into a part", () => {
  it("takes the track named as the part, else the first with notes", () => {
    const two = file([
      { name: "drums", notes: [{ midi: 36, time: 0, duration: 0.25, velocity: 1 }] },
      { name: "bass", notes: [{ midi: 41, time: 0.5, duration: 0.5, velocity: 0.8 }] },
    ])
    expect(withMidiFiles(src, [{ part: "bass", file: two }])).toContain(`[{ time: "0:1:0", note: "F2", duration: "4n" }]`)
    const one = file([{ name: "lead", notes: [{ midi: 69, time: 0, duration: 4, velocity: 0.8 }] }])
    expect(withMidiFiles(src, [{ part: "bass", file: one }])).toContain(`[{ time: "0:0:0", note: "A4", duration: "2m" }], { loop: "2m", name: "bass" }`)
  })

  it("reads back what it writes, at the tempo it was written", () => {
    const m = parseMidi(Buffer.from(file([{ name: "bass", notes: [{ midi: 41, time: 1.5, duration: 0.25, velocity: 0.5 }] }]), "base64"))
    expect(m.tracks[1].notes[0]).toMatchObject({ midi: 41, time: 1.5, duration: 0.25 })
  })
})
