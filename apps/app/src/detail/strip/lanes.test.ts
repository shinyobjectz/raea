import { describe, expect, it } from "vitest"
import { kindsOf, makeableOf } from "./film"
import { joinOverlaps, scenesOf } from "./geometry"
import { atSize, DEFAULT_LANES, isPluginKind, type LaneKind, resolve, sizeOf, type Track, trackOfKind } from "./lanes"
import { linesOf } from "@/ui/grow"
import { motionOf } from "./motion"

const beats = "plugin:@you/beats#beats" as const
const trackOf = (k: LaneKind): Track => (isPluginKind(k) ? "sound" : trackOfKind(k))
const want = (picture: LaneKind, sound: LaneKind) => ({ ...DEFAULT_LANES, picture, sound })

describe("the timeline's lanes", () => {
  it("draws the picture's pick on top and the sound's under it, when the render has them", () => {
    expect(resolve(want("frames", "sound"), ["frames", "sound", "scenes"], trackOf)).toEqual({ picture: "frames", sound: "sound" })
    expect(resolve(want("captions", "words"), ["frames", "sound", "words", "captions"], trackOf)).toEqual({ picture: "captions", sound: "words" })
  })
  it("never puts a sound kind in the picture's track or a picture kind in the sound's", () => {
    expect(resolve(want("words", "scenes"), ["frames", "sound", "words", "scenes"], trackOf)).toEqual({ picture: "frames", sound: "sound" })
  })
  it("gives a pick the render lacks away to its track's first kind it has, and has no sound lane for a silent render", () => {
    expect(resolve(want("checks", "beats"), ["frames", "sound", "scenes"], trackOf)).toEqual({ picture: "frames", sound: "sound" })
    expect(resolve(want("frames", "sound"), ["motion", "scenes"], trackOf)).toEqual({ picture: "motion" })
    expect(resolve(want("frames", "sound"), [], trackOf)).toEqual({ picture: "frames" })
  })
  it("shows a plugin's lane in its own track while it's installed, and gives it away when it isn't", () => {
    expect(resolve(want("frames", beats), ["frames", "sound", beats], trackOf)).toEqual({ picture: "frames", sound: beats })
    expect(resolve(want("frames", beats), ["frames", "sound"], trackOf)).toEqual({ picture: "frames", sound: "sound" })
    expect(resolve(want(beats, "sound"), ["frames", "sound", beats], trackOf)).toEqual({ picture: "frames", sound: "sound" })
  })
  it("counts a comment's lines as it's written: its own lines, each wrapped", () => {
    expect(linesOf("", 30)).toBe(1)
    expect(linesOf("short", 30)).toBe(1)
    expect(linesOf("x".repeat(61), 30)).toBe(3)
    expect(linesOf("one\ntwo\n", 30)).toBe(3)
  })
  it("offers a lane only for what the render has, frames and the waveform while they're still loading", () => {
    expect(kindsOf({}, [])).toEqual(["frames", "sound"])
    expect(kindsOf({ thumbs: null, peaks: [], cuts: [0.5], captions: [{ text: "Hi", start: 0, end: 1 }], words: [] }, [])).toEqual(["scenes", "captions"])
    expect(kindsOf({ thumbs: { url: "/x", count: 3, w: 1, h: 1 }, peaks: [0.1], motion: [0, 0.4, 1], beats: { tempo: 120, perBar: 4, beats: [0, 0.5] } }, [{ at: 1, label: "Pace" }])).toEqual(["frames", "motion", "checks", "sound", "beats"])
  })
  it("offers to work out the words and the beat of a render with sound once it's known they aren't there, and a critique when it's due", () => {
    expect(makeableOf({ peaks: [0, 0.4], words: [], beats: null }, { critique: false })).toEqual(["beats", "words"])
    // still loading, or silent: nothing to offer yet
    expect(makeableOf({ peaks: [0, 0.4] }, { critique: false })).toEqual([])
    expect(makeableOf({ peaks: [0, 0], words: [], beats: null }, { critique: true })).toEqual(["checks"])
    expect(makeableOf({ peaks: [0.4], words: [{ text: "hi", start: 0, end: 1 }], beats: { tempo: 90, perBar: 3, beats: [1] } }, { critique: false })).toEqual([])
  })
})

describe("the strip's geometry", () => {
  it("numbers the scenes from the cuts, in order, and drops cuts outside the piece", () => {
    expect(scenesOf([4, 2, 12, -1], 10)).toEqual([
      { n: 1, from: 0, to: 2 },
      { n: 2, from: 2, to: 4 },
      { n: 3, from: 4, to: 10 },
    ])
    expect(scenesOf([], 5)).toEqual([{ n: 1, from: 0, to: 5 }])
  })
  it("joins captions up at the same time into one block, so a lane is one row", () => {
    expect(
      joinOverlaps([
        { text: "Title", start: 0, end: 3 },
        { text: "Kicker", start: 1, end: 2 },
        { text: "Next", start: 3, end: 4 },
      ]),
    ).toEqual([
      { text: "Title · Kicker", start: 0, end: 3 },
      { text: "Next", start: 3, end: 4 },
    ])
  })
})

describe("the picture's motion", () => {
  it("reads each frame against the last and scales the busiest to 1", () => {
    const px = (v: number) => new Uint8ClampedArray([v, v, v, 255, v, v, v, 255])
    expect(motionOf([px(0), px(0), px(255), px(255), px(128)])).toEqual([0, 0, 1, 0, 0.5])
    expect(motionOf([px(10), px(10)])).toEqual([0, 0])
  })
})

describe("a silent render's sound track", () => {
  it("shows a plugin's sound lane when there's no waveform to show", () => {
    const beats = "plugin:@you/beats#beats" as const
    const trackOf = (k: LaneKind): Track => (isPluginKind(k) ? "sound" : trackOfKind(k))
    expect(resolve(DEFAULT_LANES, ["frames", beats], trackOf)).toEqual({ picture: "frames", sound: beats })
  })
})

describe("the timeline's size, as its top edge's handle steps through it", () => {
  it("goes from its scrubber alone to both lanes tall, and no further", () => {
    expect(sizeOf(DEFAULT_LANES)).toBe(2)
    expect([0, 1, 2, 3].map((n) => atSize(DEFAULT_LANES, n)).map((l) => [!!l.collapsed, l.tall.picture, l.tall.sound])).toEqual([
      [true, true, false],
      [false, false, false],
      [false, true, false],
      [false, true, true],
    ])
    expect(sizeOf(atSize(DEFAULT_LANES, 9))).toBe(3)
    expect(sizeOf(atSize(DEFAULT_LANES, -4))).toBe(0)
  })

  it("keeps the lanes' own heights while collapsed, so opening it gives them back", () => {
    const tall = atSize(DEFAULT_LANES, 3)
    const away = atSize(tall, 0)
    expect(sizeOf(away)).toBe(0)
    expect(sizeOf({ ...away, collapsed: false })).toBe(3)
  })
})
