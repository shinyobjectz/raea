// A text's words read aloud (raea docs/timeline.feature TL7j): CapCut's text to speech, as a sound file in the
// project the timeline lays under the text. raea gen speech makes it (narration through raea's API, about a cent a
// line); it is kept under media/speech by the words' hash, so the same words read again cost nothing.
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { inside } from "./assets.ts"
import { probe, raea } from "./media.ts"
import { existingProjectDir } from "./projects.ts"
import { osWords } from "../src/lib/machine.ts"

/** The longest text read in one go: a caption's or a title's, not a script's. */
export const MOST = 1000

/** A file name for the words: the first of them, then their hash. */
export function speechPath(text: string): string {
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "") || "speech"
  return `media/speech/${slug}-${createHash("sha1").update(text).digest("hex").slice(0, 8)}.mp3`
}

/** `raea gen speech` into `dir`: the file it made. Its report is JSON on stdout, each step's files in it. */
async function genSpeech(text: string, dir: string): Promise<string> {
  const out = (await raea(["gen", "speech", text, "-o", dir, "--max-cents", "20"])).toString()
  const report = JSON.parse(out.slice(out.indexOf("{"))) as { steps?: { files?: string[] }[] }
  const file = report.steps?.flatMap((s) => s.files ?? []).find((f) => /\.(mp3|wav|m4a|ogg)$/i.test(f))
  if (!file) throw new Error("raea gen speech made no sound")
  return path.isAbsolute(file) ? file : path.join(dir, file)
}

/** POST /host/read-aloud {workspace, project, text}: the words as a sound file of the project's (made once), where it
 *  is and how long it runs. */
export async function readAloud(
  b: { workspace?: unknown; project?: unknown; text?: unknown },
  deps: { dirOf?: (workspace: string, project: string) => Promise<string | null>; gen?: (text: string, dir: string) => Promise<string>; seconds?: (file: string) => Promise<number> } = {},
): Promise<{ path: string; file: string; seconds: number }> {
  const text = String(b.text ?? "").replace(/\s+/g, " ").trim()
  if (!text) throw new Error("there are no words to read")
  if (text.length > MOST) throw new Error(`that is ${text.length} characters; a text read aloud is at most ${MOST}`)
  const dir = await (deps.dirOf ?? existingProjectDir)(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const rel = speechPath(text)
  const target = path.join(dir, rel)
  if (!existsSync(target)) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-speech-"))
    try {
      const made = await (deps.gen ?? genSpeech)(text, tmp)
      mkdirSync(path.dirname(target), { recursive: true })
      copyFileSync(made, target)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  const file = inside(dir, rel)
  if (!file) throw new Error(`${rel} wasn't kept`)
  const seconds = await (deps.seconds ?? (async (f) => (await probe(f)).duration))(file)
  if (!(seconds > 0)) {
    // not kept: read again, it is made again
    rmSync(file, { force: true })
    throw new Error(`the voice made for "${text.slice(0, 40)}" has no length to play`)
  }
  return { path: rel, file, seconds }
}
