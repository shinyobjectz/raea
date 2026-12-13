// Games on the timeline (docs/craft-system.md, L): a play is its input log (`raea play --input-log`: the keys down at
// each frame), and raea renders the same frames again from it (`raea render --input`), so a play can be scrubbed,
// paused and replayed with the game retuned: a top-level constant changed, the same inputs, a new version. Markers
// are the moments the game's own words change (a score, a "game over"), read from the replay's manifest.
import { execFile } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { RENDERS, resolve } from "./make.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const sh = (cmd: string, args: string[], env?: Record<string, string>) =>
  new Promise<string>((ok, fail) =>
    execFile(cmd, args, { maxBuffer: 16 << 20, env: { ...process.env, ...env } }, (err, out, e) =>
      err ? fail(new Error(`${path.basename(cmd)} ${args[0]}: ${(out.match(/^REFUSED.*$/m)?.[0] ?? e) || String(err)}`.slice(0, 600))) : ok(out),
    ),
  )

/** The game's frame size, from its CW/VW and CH/VH constants (1920x1080 without them). */
function size(src: string): string {
  const w = src.match(/const (?:CW|VW) = (\d+)/)?.[1] ?? "1920"
  const h = src.match(/const (?:CH|VH) = (\d+)/)?.[1] ?? "1080"
  return `${w}x${h}`
}

/** A play recorded offscreen: the game run live for some seconds (or to its composition's end, so the replay covers
 *  the same frames) with keys pressed in turn (RAEA_INPUT_KEYS, comma separated sets, `+` for chords; raea's own
 *  up, down and nothing when empty), its input logged beside the renders. Returns the log's path. */
export async function record(at: string, keys = "", seconds: number | "end" = "end"): Promise<string> {
  const tsx = resolve(at)
  mkdirSync(RENDERS, { recursive: true })
  const log = path.join(RENDERS, `${path.basename(tsx, ".tsx")}.play-${Date.now().toString(36)}.input.json`)
  console.log(`[play] recording ${path.basename(tsx)} for ${seconds} s`)
  await sh(RAEA(), ["play", tsx, "--input", "--offscreen", "--size", size(readFileSync(tsx, "utf8")), "--seconds", String(seconds), "--input-log", log], { ...(keys ? { RAEA_INPUT_KEYS: keys } : {}), RAEA_AUDIO_MUTE: "1" })
  return log
}

/** A game's first check (docs/handoff/feed.md, games): it plays live offscreen for a few seconds with raea's own keys
 *  (up, down, nothing), silent, its input logged. Throws raea's refusal, or when no frame was stepped. */
export async function playLive(at: string, seconds = 3): Promise<{ log: string; stepped: number }> {
  const tsx = resolve(at)
  const log = tsx.replace(/\.tsx$/, ".check.input.json")
  const out = await sh(RAEA(), ["play", tsx, "--input", "--offscreen", "--size", size(readFileSync(tsx, "utf8")), "--seconds", String(seconds), "--input-log", log], { RAEA_AUDIO_MUTE: "1" })
  const stats = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as { stepped: number; error: string | null }
  if (stats.error) throw new Error(`raea play: ${stats.error}`)
  if (!stats.stepped) throw new Error("raea play: the game never stepped a frame")
  return { log, stepped: stats.stepped }
}

/** Moments where the game's words change (a score going up), from a replay's manifest: one marker each. */
export function events(manifest: string): { at: number; label: string }[] {
  const m = JSON.parse(readFileSync(manifest, "utf8")) as { fps: number; frames: { frame: number; text?: { text: string }[] }[] }
  const out: { at: number; label: string }[] = []
  let last = ""
  for (const f of m.frames) {
    const words = (f.text ?? []).map((t) => t.text).join(" · ")
    if (last && words && words !== last) out.push({ at: f.frame / m.fps, label: words })
    if (words) last = words
  }
  return out
}
