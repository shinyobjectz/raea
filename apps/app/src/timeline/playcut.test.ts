import { describe, expect, it } from "vitest"
import { liveStore } from "../detail/clock"
import { playheadAt } from "./livePlayhead"
import { onward } from "./playcut"
import type { Timeline } from "./sdk"

// Playing a film cut here (raea docs/realtime.feature RT0c): at a clip's end the player goes on into what follows,
// found on the frame it comes, with no seek where the file goes on from there (a split), and a time heard just after
// a seek from before it is never read as where the player is (11-16: a stretch played twice).
const film = (clips: { id: string; start: number; length: number; in: number }[]): Timeline => ({ fps: 30, tracks: [{ id: "main", kind: "main", clips: clips.map((c) => ({ ...c, kind: "video", source: 300 })) }] }) as unknown as Timeline

describe("an edited film playing on", () => {
  // a split at frame 90: the two halves go on from each other in the file
  const split = film([
    { id: "a", start: 0, length: 90, in: 0 },
    { id: "b", start: 90, length: 210, in: 90 },
  ])
  // a cut: frames 90 to 150 of the file taken out, so the second clip starts further on in it
  const cut = film([
    { id: "a", start: 0, length: 90, in: 0 },
    { id: "b", start: 90, length: 150, in: 150 },
  ])

  it("follows the playhead inside a clip", () => {
    expect(onward(split, "a", 45.5, true, 30)).toEqual({ kind: "at", frame: 45.5 })
    expect(onward(cut, "b", 160, true, 30)).toEqual({ kind: "at", frame: 100 })
  })

  it("plays on into a clip that goes on from the same place in the file, with no seek", () => {
    expect(onward(split, "a", 90, true, 30)).toEqual({ kind: "join", clip: "b", frame: 90 })
    // a frame late (the page drew late): still one place in the file
    expect(onward(split, "a", 91, true, 30)).toEqual({ kind: "join", clip: "b", frame: 90 })
  })

  it("seeks to a clip that starts elsewhere in the file, and stops at the last clip's end", () => {
    expect(onward(cut, "a", 90, true, 30)).toEqual({ kind: "go", frame: 90 })
    expect(onward(cut, "b", 300, true, 30)).toEqual({ kind: "end" })
    // stopped, a time past the clip's end moves nothing
    expect(onward(cut, "a", 95, false, 30)).toBeUndefined()
  })

  it("heard as each frame shows, seeks or stops on a clip's last frame, so no frame the edit took out is shown", () => {
    const early = { early: 0 }
    // frame 89 is clip a's last: the file's frame 90 is cut, so the seek to clip b goes now
    expect(onward(cut, "a", 89, true, 30, early)).toEqual({ kind: "go", frame: 90 })
    expect(onward(cut, "a", 88, true, 30, early)).toEqual({ kind: "at", frame: 88 })
    // into a clip the file goes on into, it plays on: nothing yet on the last frame, the next clip past it
    expect(onward(split, "a", 89, true, 30, early)).toEqual({ kind: "at", frame: 89 })
    expect(onward(split, "a", 90, true, 30, early)).toEqual({ kind: "join", clip: "b", frame: 90 })
    // the film's last frame: it stops on it
    expect(onward(cut, "b", 299, true, 30, early)).toEqual({ kind: "end" })
    expect(onward(cut, "b", 298, true, 30, early)).toEqual({ kind: "at", frame: 238 })
    // with the page's frames taking a tenth of a second (three frames of the film), three frames sooner
    expect(onward(cut, "a", 86, true, 30, { early: 3 })).toEqual({ kind: "go", frame: 90 })
    expect(onward(cut, "a", 85, true, 30, { early: 3 })).toEqual({ kind: "at", frame: 85 })
    // heard at the timeupdates, the last frame is only a place
    expect(onward(cut, "a", 89, true, 30)).toEqual({ kind: "at", frame: 89 })
  })

  it("takes a time from before a seek for what it is, just after the seek", () => {
    // went to frame 150 of the file 40 ms ago: frame 92 is the old clip's last frames on their way
    expect(onward(cut, "b", 92, true, 30, { sought: { src: 150, since: 40 } })).toEqual({ kind: "stale" })
    // and a time far on from it is too (a seek back: the frames from where it was)
    expect(onward(cut, "b", 240, true, 30, { sought: { src: 150, since: 40 } })).toEqual({ kind: "stale" })
    // a frame or two on from it is where it is
    expect(onward(cut, "b", 151, true, 30, { sought: { src: 150, since: 40 } })).toEqual({ kind: "at", frame: 91 })
    // and half a second on, any time is read again
    expect(onward(cut, "b", 92, true, 30, { sought: { src: 150, since: 600 } })?.kind).not.toBe("stale")
  })
})

describe("the playhead at every frame", () => {
  it("is drawn at the live place while it plays, and at the timeline's frame when it doesn't", () => {
    const s = liveStore()
    expect(playheadAt(30, true, s.live)).toBe(30)
    s.tell(41.5)
    expect(playheadAt(30, true, s.live)).toBe(41.5)
    expect(playheadAt(30, false, s.live)).toBe(30)
    expect(playheadAt(30, true, undefined)).toBe(30)
  })

  it("keeps how long the page's frames take: the longest of late, fading", () => {
    const s = liveStore()
    expect(s.live.gap?.()).toBe(0)
    s.paced(8)
    s.paced(100)
    expect(s.live.gap?.()).toBe(100)
    s.paced(8)
    expect(s.live.gap?.()).toBe(90)
    for (let i = 0; i < 60; i++) s.paced(8)
    expect(s.live.gap?.()).toBe(8)
  })

  it("tells only when the live time moved", () => {
    const s = liveStore()
    let heard = 0
    const off = s.live.subscribe(() => heard++)
    s.tell(1)
    s.tell(1)
    s.tell(1.033)
    s.tell(undefined)
    off()
    s.tell(2)
    expect(heard).toBe(3)
  })
})
