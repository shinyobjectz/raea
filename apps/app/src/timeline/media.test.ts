// The project's files added at the timeline (raea docs/timeline.feature TL3j): what is drawn over a film and heard,
// and what the agent is told.
import { describe, expect, it } from "vitest"
import { filesAt } from "./Files"
import { said } from "./send"
import { recorded } from "./sounds"
import { apply, fromRender, type Op, type Timeline } from "./sdk"

const film = fromRender({ frames: 300, fps: 30, cuts: [100, 200] })
const done = (t: Timeline, op: Op) => {
  const r = apply(t, op)
  if (!r.ok) throw new Error(r.why)
  return r.timeline
}
const still: Op = { op: "add", kind: "overlay", clip: { id: "file-1", kind: "image", name: "card.png", start: 30, length: 90, props: { asset: "/p/media/card.png", path: "media/card.png" } } }
const bed: Op = { op: "add", kind: "sound", clip: { id: "file-2", kind: "audio", name: "bed.wav", start: 0, length: 60, in: 0, source: 60, props: { asset: "/p/media/bed.wav", path: "media/bed.wav" } } }

describe("the project's files over a film cut here (TL3j)", () => {
  it("draws a still or footage where it is on, the top track's last; a sound is heard where it is placed", () => {
    const t = done(done(film, still), bed)
    expect(filesAt(t, 29)).toEqual([])
    expect(filesAt(t, 30).map((c) => c.id)).toEqual(["file-1"])
    expect(filesAt(t, 119).map((c) => c.id)).toEqual(["file-1"])
    expect(filesAt(t, 120)).toEqual([])
    // the film's own scenes aren't files, and a sound isn't drawn
    expect(filesAt(t, 10).map((c) => c.id)).toEqual([])
    expect(recorded(t).map((c) => c.id)).toEqual(["file-2"])
    // turned off, or its track hidden: not drawn
    expect(filesAt(done(t, { op: "set", id: "file-1", set: { off: true } }), 60)).toEqual([])
    const over = t.tracks.find((k) => k.clips.some((c) => c.id === "file-1"))!
    expect(filesAt(done(t, { op: "track", id: over.id, set: { hidden: true } }), 60)).toEqual([])
  })

  it("tells the agent which file went where", () => {
    const t = done(film, still)
    expect(said(still, film, t)).toBe("Added the still media/card.png from the project over the picture at 00:01:00 for 90 frames")
    expect(said(bed, film, done(film, bed))).toBe("Added the sound media/bed.wav from the project on a sound track at 00:00:00 for 60 frames")
    // on a main track it goes in at the nearest cut: told where it landed
    const main: Op = { op: "add", kind: "main", clip: { id: "file-3", kind: "video", name: "beach.mp4", start: 110, length: 45, in: 0, source: 45, props: { asset: "/p/attachments/beach.mp4", path: "attachments/beach.mp4" } } }
    expect(said(main, film, done(film, main))).toBe("Added the footage attachments/beach.mp4 from the project on the main track at 00:03:10 for 45 frames")
  })
})
