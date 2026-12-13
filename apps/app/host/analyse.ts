// What the timeline can ask the host to work out about a render it doesn't have yet (Shane 11-12: "if options exist
// that we can run, we need a way to say I do want to see energy mapped if we don't have it yet: deem the media
// eligible"). Each is made once and kept beside the render, as its cuts are (edit.ts scenes): the words said
// (NAME.words.json, the same file a raea render's transcript is copied to, from parakeet-mlx on this Mac: take.ts
// transcribe) and its beat (NAME.beats.json, from `raea song`: take.ts beatsOf). Both run locally; nothing is paid for.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { beside } from "./frames.ts"
import { beatsOf, transcribe } from "./take.ts"

export interface SaidWord {
  text: string
  start: number
  end: number
}

export interface Beat {
  tempo: number
  perBar: number
  /** each beat, seconds into the render */
  beats: number[]
}

/** what the render says, word by word */
export async function wordsFor(file: string, heard = transcribe): Promise<SaidWord[]> {
  const out = beside(file, ".words.json")
  if (existsSync(out)) return JSON.parse(readFileSync(out, "utf8")) as SaidWord[]
  const words = (await heard(file)).flatMap((s) => s.words.map((w) => ({ text: w.text.trim(), start: w.start, end: w.end }))).filter((w) => w.text)
  writeFileSync(out, JSON.stringify(words))
  return words
}

/** the render's beat: its tempo, beats to a bar, and every beat */
export async function beatFor(file: string, beat = beatsOf): Promise<Beat> {
  const out = beside(file, ".beats.json")
  if (existsSync(out)) return JSON.parse(readFileSync(out, "utf8")) as Beat
  const b = await beat(file)
  writeFileSync(out, JSON.stringify(b))
  return b
}
