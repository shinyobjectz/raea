// Footage's own sound taken out onto a sound track (raea docs/timeline.feature TL4c): the key, what the agent is
// told, and how a film cut here plays it.
import { describe, expect, it } from "vitest"
import { actionOps } from "./gesture"
import { applyAll, empty, find, type Timeline } from "./sdk"
import { said } from "./send"
import { actionOf, KEYS } from "./shortcuts"
import { recorded, silentAt, soundAt } from "./sounds"

const film = (): Timeline => ({
  ...empty(30),
  tracks: [
    { id: "captions", kind: "text", clips: [{ id: "caption-1", kind: "caption", name: "Hi", start: 0, length: 30 }] },
    { id: "main", kind: "main", clips: [{ id: "scene-1", kind: "video", name: "Scene 1", start: 0, length: 90, in: 0, source: 180 }, { id: "scene-2", kind: "video", name: "Scene 2", start: 90, length: 90, in: 90, source: 180 }] },
  ],
})

describe("taking a clip's sound out (Cmd+Shift+S)", () => {
  it("is CapCut's key, and acts on the picked footage whose sound is still its own", () => {
    expect(actionOf({ key: "S", metaKey: true, shiftKey: true })).toBe("extract")
    expect(KEYS.extract.hint).toBe("⌘⇧S")
    expect(actionOps(film(), "extract", ["scene-2", "caption-1"], 0)).toEqual([{ op: "extract", id: "scene-2" }])
    const out = applyAll(film(), [{ op: "extract", id: "scene-2" }]).timeline
    expect(actionOps(out, "extract", ["scene-2", "scene-2-sound+"], 0)).toEqual([])
    expect(actionOps(film(), "extract", [], 0)).toEqual([])
  })

  it("is told to the agent as what was done, naming the sound clip it made", () => {
    const before = film()
    const after = applyAll(before, [{ op: "extract", id: "scene-2" }]).timeline
    expect(said({ op: "extract", id: "scene-2" }, before, after)).toBe('Took the sound of "Scene 2" (00:03:00 to 00:06:00) out onto a sound track as a clip of its own (scene-2-sound+): the picture plays silent, its sound moves on its own')
  })

  it("plays in a film cut here: the footage silent, the sound from its place in the film, at its pace, wherever it was moved", () => {
    const out = applyAll(film(), [{ op: "extract", id: "scene-2" }, { op: "move", ids: ["scene-2-sound+"], by: -30 }, { op: "set", id: "scene-2-sound+", set: { speed: 2 } }]).timeline
    const sound = find(out, "scene-2-sound+")!.clip
    expect(sound).toMatchObject({ start: 60, length: 45, in: 90, speed: 2 })
    // with the film there to play it from; a recording needs no film
    expect(recorded(out).map((c) => c.id)).toEqual([])
    expect(recorded(out, "renders/reel.mp4").map((c) => c.id)).toEqual(["scene-2-sound+"])
    // 10 frames in at twice the pace: 20 frames on from its place in the film (frame 90), at 30 fps
    expect(soundAt(sound, 70, 30)).toBeCloseTo(110 / 30)
    expect(soundAt({ ...sound, reverse: true }, 70, 30)).toBeNull()
    // the film's own player is silent over the footage whose sound is out, and only there
    expect([silentAt(out, 89), silentAt(out, 90), silentAt(out, 179)]).toEqual([false, true, true])
    // a sound track muted plays none of it
    const hushed = applyAll(out, [{ op: "track", id: find(out, "scene-2-sound+")!.track.id, set: { muted: true } }]).timeline
    expect(recorded(hushed, "renders/reel.mp4")).toEqual([])
  })
})
