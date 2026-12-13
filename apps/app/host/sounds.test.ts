import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { soundsFor, tracksOf, type Heard } from "./sounds"

// a made-up render's sounds: a bass part and a hat part, a foley pop SAO made, a bed on the music bus, a line said
const heard: Heard = {
  fps: 30,
  clips: [
    { key: "n7", from: 30, to: 45, src: "/a/assets/ab12.wav", at: 0, gainDb: -5, model: "sao", prompt: "bubbly cartoon pop" },
    { key: "n3", from: 0, to: 300, src: "/a/media/bed.m4a", at: 2, gainDb: -21, bus: "music" },
  ],
  notes: [
    { key: "music:bass:0:1:0", node: 4, time: 1, seconds: 0.5, midi: 36, velocity: 0.8 },
    { key: "music:bass:0:0:0", node: 4, time: 0.5, seconds: 0.25, midi: 41, velocity: 0.7 },
    { key: "music:hat:2:0:0", node: 5, time: 2, seconds: 0.1, midi: 80, velocity: 0.5 },
    // the same note again, as a frame after the first lists it
    { key: "music:hat:2:0:0", node: 5, time: 2, seconds: 0.1, midi: 80, velocity: 0.5 },
  ],
  lines: [{ from: 60, to: 120, line: { text: "pick a stone", voice: "ash" } }],
}

describe("a listen item's tracks", () => {
  it("puts each Music part on its own track, its notes from the clip's start", () => {
    const [bass, hat] = tracksOf(heard)
    expect([bass.name, bass.kind, bass.bus]).toEqual(["bass", "notes", "music"])
    expect(bass.clips[0]).toMatchObject({ from: 0.5, to: 1.5 })
    expect(bass.clips[0].notes).toEqual([
      { id: "music:bass:0:0:0", pitch: 41, start: 0, length: 0.25, velocity: 0.7 },
      { id: "music:bass:0:1:0", pitch: 36, start: 0.5, length: 0.5, velocity: 0.8 },
    ])
    expect(hat.clips[0]).toMatchObject({ from: 2, to: 2.1 })
    expect(hat.clips[0].notes).toHaveLength(1)
  })

  it("gives each bus a track, a made sound with no bus being foley, and the lines last", () => {
    const t = tracksOf(heard)
    expect(t.map((x) => x.id)).toEqual(["part:bass", "part:hat", "bus:music", "bus:sfx", "lines"])
    expect(t[2].clips[0]).toMatchObject({ from: 0, to: 10, label: "bed", gainDb: -21 })
    expect(t[3].clips[0]).toMatchObject({ from: 1, to: 1.5, label: "bubbly cartoon pop", prompt: "bubbly cartoon pop" })
    expect(t[4].clips[0]).toMatchObject({ from: 2, to: 4, label: "pick a stone" })
  })

  it("reads them from the manifest beside the media, and none when there is none", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sounds-"))
    writeFileSync(path.join(dir, "song.render.json"), JSON.stringify({ fps: 30, frames: [], sounds: heard }))
    expect(soundsFor(path.join(dir, "song.mp4")).tracks).toHaveLength(5)
    writeFileSync(path.join(dir, "old.render.json"), JSON.stringify({ fps: 30, frames: [] }))
    expect(soundsFor(path.join(dir, "old.mp4"))).toEqual({ tracks: [] })
    expect(soundsFor(path.join(dir, "none.mp4"))).toEqual({ tracks: [] })
  })
})
