// A sound clip's noise reduction and voice changer (raea docs/timeline.feature TL8d): CapCut's Audio tab, as a copy of
// the clip's own sound processed once and kept in the project (media/voice/, named by its source and what was done
// to it), which the clip then plays. The source is read where the player reads it (a project's file, a recording, the
// film's own sound), mono at 48 kHz, its length kept, so the copy lines up with the picture wherever the clip shows it.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileOfUrl } from "./colour.ts"
import { denoise, voice, VOICES, type VoiceKind, wav } from "./dsp.ts"
import { pcm } from "./media.ts"
import { compositionMedia, inMediaFolder } from "./media-in.ts"
import { existingProjectDir } from "./projects.ts"
import { osWords } from "../src/lib/machine.ts"

export const RATE = 48000
/** The longest sound worked on: a film's, not a night's recording (its samples are held while it is worked). */
export const LONGEST = 20 * 60

export interface VoiceAsk {
  workspace?: unknown
  project?: unknown
  /** the clip's own sound as the player plays it (its original, never a copy made here) */
  url?: unknown
  /** or a composition's (its .tsx in the project): its sound by its path in the composition's media folder, the copy
   *  kept in that folder's voice/ and named by its path there, which the code's staticFile takes */
  tsx?: unknown
  file?: unknown
  /** its steady noise turned down */
  denoise?: unknown
  /** its voice changed to one of VOICES */
  voice?: unknown
}

/** POST /host/voice-change: the clip's sound with its noise reduced and its voice changed, a file of the project's made once,
 *  where it is and how long it runs. */
export async function changeVoice(
  b: VoiceAsk,
  media: string,
  deps: { dirOf?: (workspace: string, project: string) => Promise<string | null>; samples?: (file: string, rate: number) => Promise<Float32Array> } = {},
): Promise<{ path: string; file: string; seconds: number }> {
  const clean = b.denoise === true
  const kind = b.voice === undefined || b.voice === null || b.voice === "" ? undefined : String(b.voice)
  if (kind && !VOICES.some((v) => v.kind === kind)) throw new Error(`a voice is ${VOICES.map((v) => v.kind).join(", ")}: ${JSON.stringify(kind)} isn't one`)
  if (!clean && !kind) throw new Error("nothing to do to the sound: reduce its noise, or change its voice")
  const dirOf = deps.dirOf ?? existingProjectDir
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const into = b.tsx === undefined ? null : compositionMedia(dir, String(b.tsx))
  const source = into ? inMediaFolder(into, String(b.file ?? "")) : await fileOfUrl(String(b.url ?? ""), media, dirOf)
  if (!source) throw new Error(osWords(`${String(into ? b.file : b.url)} isn't a sound on this Mac`))
  // named by the source as it is now (its place, size and time) and what is done to it
  const s = statSync(source)
  const key = createHash("sha1").update(JSON.stringify([source, s.size, s.mtimeMs, clean, kind ?? null, "as loud"])).digest("hex").slice(0, 10)
  const base = path.basename(source).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "sound"
  const rel = `${into ? "" : "media/"}voice/${base}${clean ? "-clean" : ""}${kind ? `-${kind}` : ""}-${key}.wav`
  const file = path.join(into ?? dir, rel)
  if (existsSync(file)) return { path: rel, file, seconds: (statSync(file).size - 44) / 2 / RATE }
  const x = await (deps.samples ?? pcm)(source, RATE)
  if (!x.length) throw new Error(`${path.basename(source)} has no sound`)
  if (x.length > LONGEST * RATE) throw new Error(`${path.basename(source)} runs ${Math.round(x.length / RATE / 60)} minutes; its noise and voice are worked on up to ${LONGEST / 60}`)
  let y = clean ? denoise(x) : x
  if (kind) y = asLoud(voice(y, kind as VoiceKind, RATE), y)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, wav(y, RATE))
  return { path: rel, file, seconds: y.length / RATE }
}


/** `y` as loud as `x` (their RMS), short of clipping: a voice changes how a line sounds, not how loud it is (the phase
 *  vocoder smears a line's pauses, a band-pass thins it, a megaphone's drive pushes it: 3 to 12 dB either way before). */
export function asLoud(y: Float32Array, x: Float32Array): Float32Array {
  const rms = (a: Float32Array) => { let e = 0; for (const v of a) e += v * v; return Math.sqrt(e / Math.max(1, a.length)) }
  let peak = 0
  for (const v of y) peak = Math.max(peak, Math.abs(v))
  const now = rms(y)
  if (!(now > 0) || !(peak > 0)) return y
  const k = Math.min(rms(x) / now, 0.99 / peak)
  return Math.abs(k - 1) < 1e-6 ? y : y.map((v) => v * k)
}
