// MIDI out of and into a listen item (docs/handoff/feed.md, Next: tools on listen items, step 4). Out: the notes its
// render played (the manifest's, a track per Music part) as a Standard MIDI File at the composition's tempo. In: a .mid
// file's track written into a named Part (host/music.ts withMidi): the track named as the part, else the first with
// notes. The file format is the SDK's own (sdk/audio/src/midi.ts), which @raea/audio/music's toMidi writes too.
import { existsSync, readFileSync } from "node:fs"
import { parseMidi, writeMidi } from "../../../sdk/audio/src/midi.ts"
import { clockOf, withMidi, type MidiIn } from "./music.ts"
import { soundsFor } from "./sounds.ts"

/** a .mid file sent from the page (base64), for the part named */
export interface MidiImport {
  part: string
  file: string
}

/** The notes a listen item's render played, as a .mid file. */
export function midiOut(media: string, source?: string): Uint8Array {
  const { tracks } = soundsFor(media)
  const parts = tracks.flatMap((t) => t.clips).filter((c) => c.notes?.length)
  if (!parts.length) throw new Error("the render played no notes to write as MIDI")
  const clock = source && existsSync(source) ? clockOf(readFileSync(source, "utf8")) : { bpm: 120, timeSignature: [4, 4] as [number, number] }
  return writeMidi(
    { ...clock, ppq: 480 },
    parts.map((c, i) => ({
      name: c.label,
      channel: i % 9,
      notes: c.notes!.map((n) => ({ midi: n.pitch, time: c.from + n.start, duration: n.length, velocity: Math.min(1, n.velocity) })),
    })),
  )
}

/** The track of a .mid file (base64) that goes into `part`: the one named as it, else the first with notes. */
export function midiTrack(file: string, part: string): { name: string; notes: MidiIn[] } {
  const midi = parseMidi(new Uint8Array(Buffer.from(file, "base64")))
  const track = midi.tracks.find((t) => t.name === part && t.notes.length) ?? midi.tracks.find((t) => t.notes.length)
  if (!track) throw new Error("the MIDI file has no notes")
  return { name: track.name, notes: track.notes.map((n) => ({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity })) }
}

/** The composition with each imported .mid file's track written into its part. */
export function withMidiFiles(src: string, files: MidiImport[]): string {
  for (const f of files) src = withMidi(src, f.part, midiTrack(f.file, f.part).notes)
  return src
}
