// One feed run on a brief, headless, as the feed makes a piece: the storyboard, compose (parts picked and placed), the
// critique (raea check, clef, the Director's write-up), and one polish with its critique when a P0 or P1 holds. Each
// step's result goes to OUT as JSON (board, compose, critique-v1, polish, critique-v2). The models: clef, and the
// Director's, named by --feed with no default (kimi: the kimi CLI's login; openrouter: RAEA_FEED_MODEL). The brief comes
// from a file, so a client's brief and footage stay outside the repo (~/Studio/internal/projects/NAME/).
//   node host/evals/run-brief.ts BRIEF.md OUT --feed kimi|openrouter [--deliverable "Reel · 9:16 · 20-25 s"] [--project NAME]
// --deliverable defaults to the brief's first deliverable (its first three fields), --project to the brief's folder.
// host/evals/tally.ts reads OUT.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { boardText, type Board } from "../../src/brief/board.ts"
import { args, opt } from "./args.ts"

const feedModel = opt("--feed")
const named = opt("--deliverable")
const projectArg = opt("--project")
const [briefAt, outAt] = args
if (!briefAt || !outAt || (feedModel !== "kimi" && feedModel !== "openrouter")) {
  console.error('usage: node host/evals/run-brief.ts BRIEF.md OUT --feed kimi|openrouter [--deliverable "Reel · 9:16 · 20-25 s"] [--project NAME]')
  process.exit(2)
}
// the Director takes its provider as it loads (director.ts), so it and what calls it load after it's given
Object.assign(process.env, { RAEA_FEED_PROVIDER: feedModel })
const [{ board }, { compose }, { critique }, { revise, resolve, RENDERS }] = await Promise.all([import("../director.ts"), import("../compose.ts"), import("../critique.ts"), import("../make.ts")])
const brief = readFileSync(resolve(briefAt), "utf8")
const first = brief.split(/^## Deliverables\s*$/m)[1]?.match(/^- (.+)$/m)?.[1]
const deliverable = named ?? first?.split(" · ").slice(0, 3).join(" · ")
if (!deliverable) throw new Error(`${briefAt}: no deliverable (a "## Deliverables" list, or --deliverable)`)
const project = projectArg ?? path.basename(path.dirname(resolve(briefAt)))
const OUT = resolve(outAt)
mkdirSync(OUT, { recursive: true })

const log = (k: string, v: unknown) => {
  console.log(`[run] ${k}`, typeof v === "string" ? v : JSON.stringify(v, null, 1).slice(0, 3000))
  writeFileSync(path.join(OUT, `${k}.json`), JSON.stringify(v, null, 1))
}
type Critique = { findings: { id: string; name: string; pass: boolean; rank?: string; at?: number; fix?: string; verb?: string }[]; strongest?: string }

// a step that throws (most often a compose that still doesn't render after its tries) is the run's result: it goes to
// failed.json, which tally.ts counts apart, and the next run in a batch still goes
const step = async <T,>(name: string, f: () => Promise<T>): Promise<T> => {
  try {
    return await f()
  } catch (e) {
    log("failed", { step: name, error: e instanceof Error ? e.message : String(e) })
    process.exit(1)
  }
}
const text = boardText((await step("board", () => board(project, brief, deliverable))) as Board)
log("board", text)
const v1 = await step("compose", () => compose({ project, brief, deliverable, board: text }))
log("compose", v1)
// a play brief composes a game, which the play critique measures live (host/redteam), not this video loop
if (!("render" in v1)) throw new Error(`${briefAt}: compose made a game (mode: play); run-brief measures videos`)
const crit = async (name: string, media: string) => {
  const video = path.join(path.dirname(RENDERS), media)
  const side = (ext: string) => video.replace(/\.mp4$/, ext)
  const c = (await step(`critique-${name}`, () => critique({ project, brief, title: name, video, manifest: side(".render.json"), words: existsSync(side(".words.json")) ? side(".words.json") : undefined, board: text }))) as Critique
  log(`critique-${name}`, c)
  return c
}
const c1 = await crit("v1", v1.render.media)
if (c1.findings.some((f) => !f.pass && (f.rank === "P0" || f.rank === "P1"))) {
  const v2 = await step("polish", () => revise({ project, brief, tsx: v1.tsx, issues: c1.findings.filter((f) => !f.pass), strongest: c1.strongest, words: path.join(path.dirname(resolve(v1.tsx)), "words.json") }))
  log("polish", v2)
  await crit("v2", v2.render.media)
}
