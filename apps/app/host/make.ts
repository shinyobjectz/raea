// Making on the feed's host (docs/craft-system.md, phase 5): an agent's composition rendered with its manifest, and
// revised from the latest critique by the polish guide. Each version is a new file beside the last
// (NAME-v2.tsx, ...), and each render lands in the app's media folder (public/media/renders/<project id>/, paths.ts
// rendersOf) so the feed can play it. Dark material that VideoToolbox would blotch goes out through PNG frames and x264 (dev host only: x264 is GPL
// and never ships in raea).
import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { context, run } from "./director.ts"
import { writeUntilItRenders } from "./write.ts"
import { knowsLayers, layersOn } from "./render-layers.ts"
import { bringBackFor } from "./storage/back.ts"
import { recordOwner } from "./storage/owners.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
/** a composition's path as an item stores it: absolute, or from the home folder (~/Studio/internal/projects/...) */
export const resolve = (tsx: string) => (tsx.startsWith("~/") ? path.join(homedir(), tsx.slice(2)) : path.resolve(tsx))
import { MEDIA, RENDERS, rendersOf } from "./paths.ts"
import { rendered } from "./telemetry.ts"
export { RENDERS }

// what a failed command said, without the engine's INFO and WARN logging around it
const LOGGED = new RegExp(`^\\s*(${String.fromCharCode(27)}\\[[0-9;]*m)*\\s*(\\[?(INFO|WARN|DEBUG|TRACE)\\b|\\d{4}-\\d\\d-\\d\\dT)`)
const said = (stderr: string) =>
  stderr
    .split("\n")
    .filter((l) => l.trim() && !LOGGED.test(l))
    .join("\n")

const sh = (cmd: string, args: string[], env?: Record<string, string>) =>
  new Promise<string>((ok, fail) =>
    execFile(cmd, args, { maxBuffer: 16 << 20, env: { ...process.env, ...env } }, (err, out, e) => (err ? fail(new Error(`${path.basename(cmd)} ${args[0]}: ${(out.match(/^REFUSED.*$/m)?.[0] ?? said(e)) || (err.killed || err.signal ? `killed (${err.signal ?? "signal"}): out of memory or stopped` : `exit ${err.code}: ${said(out).split("\n").slice(-3).join(" ")}`)}`.slice(0, 600))) : ok(out))),
  )

export interface Rendered {
  /** the path under public/media, as an item's media path */
  media: string
  file: string
  manifest: string
  words?: string
  duration: number
}

/** Renders a composition to public/media/renders/<project id>/<name>.mp4 with its manifest (and words.json when one sits
 *  beside it): its project's folder, so another project's NAME.tsx never replaces it (renders/ outside every project).
 *  A game renders a recorded play when given its input log. */
export async function render(at: string, opts: { x264?: boolean; input?: string } = {}): Promise<Rendered> {
  const tsx = resolve(at)
  const rel = rendersOf(tsx)
  const dir = path.join(MEDIA, rel)
  mkdirSync(dir, { recursive: true })
  const name = path.basename(tsx, ".tsx")
  const file = path.join(dir, `${name}.mp4`)
  const manifest = path.join(dir, `${name}.render.json`)
  // the transcript: NAME.words.json (a version's falls back to the first's) or words.json beside it
  const words = [tsx.replace(/\.tsx$/, ".words.json"), tsx.replace(/(-v\d+)?\.tsx$/, ".words.json"), path.join(path.dirname(tsx), "words.json")].find(existsSync)
  const common = [...(words ? ["--words", words] : []), ...(opts.input ? ["--input", resolve(opts.input)] : [])]
  const t0 = Date.now()
  console.log(`[make] rendering ${path.basename(tsx)}${opts.x264 ? " (x264)" : ""}`)
  // with its layers (docs/review.feature R2c) when Selectable layers is on and this raea can: NAME.layers beside it, for
  // the player's Select. A last render's layers never stay beside one made without them.
  const layers = layersOn() && (await knowsLayers(RAEA()))
  rmSync(path.join(dir, `${name}.layers`), { force: true })
  // a file it names that left this computer to make room comes back first: raea would read its LFS pointer (storage/back.ts)
  await bringBackFor(tsx)
  // stamped (docs/editing.feature E2): the manifest names the JSX that drew each text and video, for the editor's moves.
  // Reported in usage statistics: its kind, time, whether it worked and why not (telemetry.ts rendered)
  const kind = opts.input ? "game" : "video"
  await sh(RAEA(), ["render", tsx, "-o", file, "--manifest", manifest, ...(layers ? ["--layers"] : []), ...common], { RAEA_SOURCE_STAMPS: "1" }).then(
    () => rendered(kind, t0),
    (e: unknown) => {
      rendered(kind, t0, e)
      throw e
    },
  )
  if (opts.x264) {
    // the picture again as PNG frames, through x264, with the first render's sound; the frames go in the same step
    const frames = path.join(dir, `${name}.frames`)
    const { fps } = JSON.parse(readFileSync(manifest, "utf8")) as { fps: number }
    const out = path.join(dir, `${name}.x264.mp4`)
    try {
      await sh(RAEA(), ["render", tsx, "-o", `${frames}/`, ...common], { RAEA_READBACK: "rgba" })
      await sh("ffmpeg", ["-nostdin", "-v", "error", "-y", "-framerate", String(fps), "-i", path.join(frames, "frame-%05d.png"), "-i", file, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", out])
      await sh("mv", [out, file])
    } finally {
      rmSync(frames, { recursive: true, force: true })
    }
  }
  console.log(`[make] ${path.basename(tsx)} rendered in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  const duration = Number((await sh(RAEA(), ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).trim())
  // beside the render, so its critique checks cues against the words
  if (words) copyFileSync(words, path.join(dir, `${name}.words.json`))
  // how it was encoded, so a hand edit of it encodes the same way
  writeFileSync(path.join(dir, `${name}.make.json`), JSON.stringify({ x264: !!opts.x264 }))
  // which project it's from, so the dry run of old files reads that workspace before calling it unused (owners are
  // looked up by the file's name, storage/plan.ts, in whichever render folder it is)
  recordOwner(`${name}.mp4`, { from: tsx, dir: path.dirname(tsx) })
  return { media: `${rel}/${name}.mp4`, file, manifest, words, duration }
}

/** The next version's file name: NAME.tsx → NAME-v2.tsx, NAME-v2.tsx → NAME-v3.tsx. */
export function nextName(tsx: string): string {
  const m = tsx.match(/^(.*?)(?:-v(\d+))?\.tsx$/)!
  return `${m[1]}-v${Number(m[2] ?? 1) + 1}.tsx`
}

const REVISE = `You are the agent who wrote this raea composition (TypeScript and React, raea). The person will see the next version. Revise it with the guide below in hand: work down the critique's open issues from P0, each with the move it names, and change nothing the issues don't need. Keep the strongest moment the critique named.

Answer in exactly this form:
THOUGHT: what you'll change and why, two or three sentences
FIXED: the issue ids you fixed, comma-separated
KEPT: each issue you leave, as "id: why", separated by semicolons (or "none")
ENCODE: vt or x264
REPLY: one or two plain sentences to the person saying what changed
\`\`\`tsx
the whole revised .tsx file
\`\`\`

Rules: keep the composition's registerRoot, id, size, fps and duration unless an issue is about them. Time captions from the transcript with word("phrase") when words.json exists, never with guessed frame numbers. A part comes on at its say phrase and shows all its lines at once, so its say is the words its first line starts with. A cue issue on a part's later line ("comes on before the voice says" a word further on) is the part leading the voice: leave it, since moving say later only makes the first line late. A part that comes on after its words gets its say moved back to the words its first line starts with. Blotching in dark areas is an encoder fault, not the composition's: answer it with "encode": "x264" and leave the picture alone. Every animated style stays present on every frame. Whatever you add holds to the floor too: new text, signs and labels included, stays inside the frame and clear of the app's UI zones (keep 120 px top and bottom, 60 left and right at 16:9; 220 top, 420 bottom, 60 left, 140 right at 9:16).`

export interface Issue {
  id: string
  name: string
  rank?: string
  at?: number
  fix?: string
  verb?: string
}

/** The polish pass: the composition revised from the critique's open issues, written as the next version's file. */
export async function revise(a: { project: string; brief: string; tsx: string; issues: Issue[]; strongest?: string; words?: string }) {
  const tsx = resolve(a.tsx)
  const [ctx, moveGuide, source] = await Promise.all([context(a.project, a.brief), run(RAEA(), ["guide", "polish"]), Promise.resolve(readFileSync(tsx, "utf8"))])
  const transcript = a.words && existsSync(a.words) ? `\nIts transcript (words.json):\n${readFileSync(a.words, "utf8").slice(0, 6000)}\n` : ""
  // a piece dressed with parts is polished with them: the catalogue, and the rule to move or swap parts, not hand-build
  const parts = source.includes("./components/reel") ? `\nIt is dressed with raea's parts: answer issues by moving (place), swapping, retiming (say/until) or rewording parts, never by building layouts by hand, and keep ./take.gen's imports as they are.\n${await run(RAEA(), ["guide", "parts"])}\n` : ""
  const user = `The composition (${path.basename(tsx)}):\n\`\`\`tsx\n${source}\n\`\`\`\n${transcript}${parts}\nThe latest critique's open issues:\n${a.issues.map((i) => `- ${i.id} ${i.rank ?? ""} at ${i.at ?? "-"} s: ${i.name}${i.fix ? `. Fix: ${i.fix}` : ""}${i.verb ? ` (${i.verb})` : ""}`).join("\n")}\n${a.strongest ? `\nKeep: ${a.strongest}\n` : ""}\nThe polish guide:\n${moveGuide}`
  console.log(`[make] revising ${path.basename(tsx)} from ${a.issues.length} issues`)
  const next = nextName(tsx)
  const { head, rendered } = await writeUntilItRenders({ system: REVISE, ctx, user, purpose: "polish from the critique", tsx: next, render: (f, h) => render(f, { x264: h.encode === "x264" }) })
  const list = (s: string | undefined, by: RegExp) => (s && !/^none$/i.test(s) ? s.split(by).map((x) => x.trim()).filter(Boolean) : [])
  const kept = list(head.kept, /;/).map((k) => ({ id: k.split(":")[0].trim(), why: k.split(":").slice(1).join(":").trim() }))
  console.log(`[make] wrote ${path.basename(next)} (encode: ${head.encode ?? "vt"}; fixed ${head.fixed ?? "nothing"})`)
  return { tsx: next, thought: head.thought, fixed: list(head.fixed, /,/), kept, x264: head.encode === "x264", reply: head.reply, render: rendered }
}
