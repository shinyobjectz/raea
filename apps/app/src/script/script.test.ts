import { describe, expect, it } from "vitest"
import { avTable, isScript, screenplay, scriptSummary, type Script } from "./script"

const SPOT: Script = {
  title: "Sunmelt — Summer in one bite",
  logline: "The coldest thing in July.",
  scenes: [
    {
      heading: "INT. Corner store - day",
      beats: [
        { onScreen: "A freezer hums. Juno (10) presses her face to the glass.", camera: "slow push in", seconds: 3, cues: ["freezer hum"] },
        { onScreen: "She points.", cut: "match on motion", seconds: 2, lines: [{ who: "Juno", says: "That one.", how: "whispering" }] },
      ],
      payoff: "she wants it",
    },
    { heading: "EXT. Sprinkler park - continuous", beats: [{ onScreen: "Kids run through the spray, cones high.", cut: "hard cut", seconds: 4, lines: [{ who: "narrator", says: "Summer, in one bite." }] }] },
  ],
}

describe("a script as a screenplay", () => {
  it("sets headings, action, the camera, cues, a character's words and the cuts between", () => {
    const b = screenplay(SPOT)
    expect(b.map((x) => x.kind)).toEqual(["scene", "action", "camera", "cue", "transition", "action", "character", "parenthetical", "dialogue", "transition", "scene", "action", "character", "dialogue"])
    expect(b[0]).toMatchObject({ kind: "scene", text: "INT. CORNER STORE - DAY", number: 1 })
    expect(b[4]).toMatchObject({ kind: "transition", text: "MATCH ON MOTION:" })
    expect(b[7]).toMatchObject({ kind: "parenthetical", text: "(whispering)" })
    expect(b[9]).toMatchObject({ kind: "transition", text: "CUT TO:" })
    expect(b[12]).toMatchObject({ kind: "character", text: "NARRATOR (V.O.)" })
  })
  it("says where each line is written in the script, and its words as written, for changing it there", () => {
    const b = screenplay(SPOT)
    expect(b[0]).toMatchObject({ at: ["scenes", 0, "heading"], raw: "INT. Corner store - day" })
    expect(b[7]).toMatchObject({ at: ["scenes", 0, "beats", 1, "lines", 0, "how"], raw: "whispering" })
    expect(b[8]).toMatchObject({ at: ["scenes", 0, "beats", 1, "lines", 0, "says"], raw: "That one." })
    expect(b[12]).toMatchObject({ at: ["scenes", 1, "beats", 0, "lines", 0, "who"], raw: "narrator" })
  })
})

describe("a script as an A/V table", () => {
  it("one row a beat, timed from its seconds, what's heard beside what's seen", () => {
    const r = avTable(SPOT)
    expect(r.map((x) => x.time)).toEqual(["0:00–0:03", "0:03–0:05", "0:05–0:09"])
    expect(r[0]).toMatchObject({ scene: 1, heading: "INT. Corner store - day", video: "A freezer hums. Juno (10) presses her face to the glass.", camera: "slow push in", audio: [{ text: "freezer hum", at: ["scenes", 0, "beats", 0, "cues", 0] }] })
    expect(r[1].heading).toBeUndefined()
    expect(r[1].audio).toEqual([{ who: "Juno", text: "That one.", how: "whispering", at: ["scenes", 0, "beats", 1, "lines", 0, "says"] }])
  })
  it("stops the clock at a beat with no seconds", () => {
    const r = avTable({ title: "t", scenes: [{ beats: [{ onScreen: "a", seconds: 2 }, { onScreen: "b" }, { onScreen: "c", seconds: 1 }] }] })
    expect(r.map((x) => x.time)).toEqual(["0:00–0:02", undefined, undefined])
  })
})

describe("a script in a line", () => {
  it("says its scenes, length, logline and first scene", () => {
    expect(scriptSummary(SPOT)).toBe("2 scenes, 9 s · The coldest thing in July. · INT. Corner store - day · A freezer hums. Juno (10) presses her face to the glass.")
  })
  it("knows a script from anything else", () => {
    expect(isScript(SPOT)).toBe(true)
    expect(isScript({ title: "x", scenes: [{ heading: "no beats" }] })).toBe(false)
    expect(isScript("text")).toBe(false)
  })
})
