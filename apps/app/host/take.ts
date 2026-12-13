// A take on the feed's host: its words heard once (parakeet-mlx, kept beside the take's hash) and a bed's beats (raea
// song), for the library's words, a voice note and a take's analysis.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

import { tool } from "./tools.ts"
import { modelHere, VOICE_MODEL } from "./voice-setup.ts"
import { wordsOf, type Heard } from "../../../sdk/video/src/heard.ts"

export { wordsOf, type Heard }
export interface Sentence { i: number; start: number; end: number; text: string; words: Heard[] }

// what a take was heard as, kept between runs (not a project's: the same take can serve several)
const CACHE = () => path.join(homedir(), ".raea", "cache", "takes")
const sh = (cmd: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<string>((ok, fail) => execFile(cmd, args, { maxBuffer: 64 << 20, env: { ...process.env, ...env } }, (err, out, e) => (err ? fail(new Error(`${path.basename(cmd)}: ${(e || out).trim().split("\n").slice(-3).join(" ")}`)) : ok(out))))

/** the take's cache key: its path, size and time, so a re-export of the same file is heard again */
function keyOf(file: string) {
  const s = statSync(file)
  return createHash("sha256").update(`${path.resolve(file)}|${s.size}|${s.mtimeMs}`).digest("hex").slice(0, 16)
}

/** The take's sentences with their words, in its own seconds; heard once and kept. */
export async function transcribe(file: string): Promise<Sentence[]> {
  const dir = path.join(CACHE(), keyOf(file))
  const kept = path.join(dir, "sentences.json")
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8"))
  const wav = await wavOf(file)
  // heard with the model voice setup fetches, named (not whatever this parakeet-mlx or a PARAKEET_MODEL defaults to), and
  // with no network once it's whole here: hf_hub_download otherwise asks Hugging Face about each file first
  await sh(await tool("parakeet-mlx"), ["--model", VOICE_MODEL, wav, "--output-format", "json", "--output-dir", dir], modelHere() ? { HF_HUB_OFFLINE: "1" } : {})
  const raw = JSON.parse(readFileSync(path.join(dir, "take.json"), "utf8")) as { sentences: { start: number; end: number; text: string; tokens: { text: string; start: number; end: number }[] }[] }
  const sentences = raw.sentences.map((s, i) => ({ i, start: s.start, end: s.end, text: s.text.trim(), words: wordsOf(s.tokens) })).filter((s) => s.words.length)
  writeFileSync(kept, JSON.stringify(sentences))
  return sentences
}

/** The take as 16 kHz mono WAV (what it's heard from), made once and kept beside what it was heard as. */
export async function wavOf(file: string): Promise<string> {
  const dir = path.join(CACHE(), keyOf(file))
  const wav = path.join(dir, "take.wav")
  if (existsSync(wav)) return wav
  mkdirSync(dir, { recursive: true })
  await sh(RAEA(), ["ffmpeg", "-v", "error", "-y", "-i", file, "-ac", "1", "-ar", "16000", wav])
  return wav
}

export interface Beats { tempo: number; perBar: number; beats: number[] }
const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** The bed's beats in seconds (raea song), kept beside it. */
export async function beatsOf(bed: string): Promise<Beats> {
  const dir = path.join(CACHE(), keyOf(bed))
  const kept = path.join(dir, "bed.song.json")
  mkdirSync(dir, { recursive: true })
  if (!existsSync(kept)) await sh(RAEA(), ["song", bed, "-o", kept, "--srt", "none"])
  const s = JSON.parse(readFileSync(kept, "utf8")) as { tempo: number; beatsPerBar?: number; beats: number[] }
  return { tempo: s.tempo, perBar: s.beatsPerBar ?? 4, beats: s.beats }
}
