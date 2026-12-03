// The job packs: what must exist, and for a scene, kit or shot job the record of its renders and its critic's rounds.
//   deliverables  every file the contract names (its own list, else its kind's: a cut's cuts, a goal's `file` rules, a
//                 kit's GLBs, LODs, thumbnails, lineup and kit.json, a shot's still or move, a scene's three stills)
//   notes         NOTES.md with a "What the skill got wrong" section (scene, kit and shot jobs)
//   record        every composition the plan names rendered or checked clean since it last changed, and its LODs held
//   critic        a fresh critic's round newer than the newest deliverable, on the kind's rubric, its blocking
//                 defects fixed or answered in NOTES.md, and the make questions asked of its sheets
// record and critic read raea's record and the judge's rounds through `raea goal gates --json`.
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { check, found } from "raea/check"
import type { Contract } from "../contract.ts"
import type { Job } from "../facts.ts"
import { RAEA } from "../media.ts"
import { deliverables as cutFiles } from "./cut.ts"
import { deliverables as playableFiles } from "./playable.ts"
import { unregistered } from "../project.ts"

export const SKILL_HEADING = "What the skill got wrong"

/** what must exist when the goal is done, relative to the brief's folder: its own list, else its kind's; and each of
 *  its `file` rules */
export function deliverablesOf(m: Contract | null): string[] {
  if (!m) return []
  const files = (m.rules ?? []).flatMap((r) => (r.file ? [r.file] : []))
  return [...new Set([...(m.deliverables?.length ? m.deliverables : byKind(m)), ...files])]
}

function byKind(m: Contract): string[] {
  switch (m.kind) {
    case "scene":
      return ["out/stills/"]
    case "kit":
      return [...(m.objects ?? []).flatMap((o) => [`out/kit/${o.id}/${o.id}.glb`, `out/kit/${o.id}/${o.id}_lod1.glb`, `out/kit/thumbs/${o.id}.png`]), "out/kit/lineup.png", "out/kit/kit.json", "review/refs.png"]
    case "shot":
      return (m.shots ?? []).map((s) => `out/shots/${s.name}.png|out/shots/${s.name}.mp4`)
    case "cut":
      return m.cut ? cutFiles(m.cut) : []
    case "playable":
      return m.playable ? playableFiles(m.playable) : []
    case "rules":
      return []
  }
}

const PICTURE = /\.(png|jpe?g|exr)$/i
/** one deliverable: a file, `a|b` (either), or `dir/` (three or more pictures in it); the files that answer it, or why not */
export function answered(root: string, want: string): string[] | string {
  if (want.endsWith("/")) {
    const d = path.join(root, want)
    const pics = existsSync(d) ? readdirSync(d).filter((n) => PICTURE.test(n)).map((n) => path.join(want, n)) : []
    return pics.length >= 3 ? pics : `${want} holds ${pics.length} picture${pics.length === 1 ? "" : "s"}; three or more`
  }
  const got = want.split("|").filter((w) => existsSync(path.join(root, w)) && statSync(path.join(root, w)).isFile())
  return got.length ? got : want.replace(/\|/g, " or ")
}

export const deliverablesPack = check<Job>({ id: "deliverables", text: "every deliverable exists", over: "job", at: ["done"] }, async (j) => {
  for (const want of j.deliverables) {
    const a = answered(j.root, want)
    if (typeof a === "string") found({ says: `missing: ${a}`, about: [want] })
  }
})

/** MK43: every file in the folder that uses raea's SDK is reached from brief.ts (or taste.ts), so it's compiled and
 *  run; one nothing reaches is said at every moment, an error once the work is handed over or called done */
export const registeredPack = check<Job>({ id: "registered", text: "every raea file is reached from brief.ts", over: "job", at: ["edit", "render", "publish", "done"] }, async (j) => {
  if (j.project.problem) {
    found({ says: `brief.ts doesn't run: ${j.project.problem}`, level: "error" })
    return
  }
  if (!j.project.brief) return
  const loose = unregistered(j.project)
  const level = j.moment === "publish" || j.moment === "done" ? "error" : "warn"
  for (const f of loose)
    found({ says: `${f} uses raea but nothing in brief.ts reaches it, so it never runs`, about: [f], level, fix: "import it from a file the brief reaches, name its path in the brief (a deliverable, a shot's composition, a rule), or delete it" })
})

export const notesPack = check<Job>({ id: "notes", text: "NOTES.md, with what the skill got wrong", over: "job", at: ["done"] }, async (j) => {
  const p = path.join(j.root, "NOTES.md")
  const t = existsSync(p) ? readFileSync(p, "utf8") : ""
  if (!t.toLowerCase().includes(SKILL_HEADING.toLowerCase())) found({ says: `NOTES.md has no "${SKILL_HEADING}" section: one line per thing that cost time, and what the guide got wrong for this job` })
})

type Gate = { gate: string; of?: string; clear: boolean; says: string }
type Gates = { gates: Gate[]; short?: string[]; error?: string }
/** raea's record and critic gates for a scene, kit or shot job (`raea goal gates --json` in the brief's folder) */
function gatesOf(j: Job): Gates {
  const r = spawnSync(RAEA, ["goal", "gates", "--json"], { cwd: j.root, encoding: "utf8", maxBuffer: 1 << 24 })
  try {
    return JSON.parse(String(r.stdout)) as Gates
  } catch {
    throw new Error(`raea goal gates said no JSON: ${String(r.stderr || r.stdout).trim().slice(-200)}`)
  }
}
const RECORD = new Set(["checks", "lod"])

function gatePack(id: "record" | "critic", text: string, mine: (g: Gate) => boolean) {
  return check<Job>({ id, text, over: "job", at: ["done"] }, async (j) => {
    if (!["scene", "kit", "shot"].includes(j.contract?.kind ?? "")) return
    const g = gatesOf(j)
    if (g.error) throw new Error(g.error)
    // out of rounds or stalled: delivered with what's still open, said as warnings
    const short = (g.short ?? []).length > 0
    for (const x of g.gates.filter((x) => mine(x) && !x.clear)) found({ says: `${x.gate}${x.of ? ` ${x.of}` : ""}: ${x.says}`, level: short ? "warn" : "error", about: x.of ? [x.of] : [] })
    if (short && id === "critic") found({ level: "warn", says: (g.short ?? []).join("; ") })
  })
}
export const recordPack = gatePack("record", "every composition the plan names rendered or checked clean since it last changed", (g) => RECORD.has(g.gate))
export const criticPack = gatePack("critic", "the critic's rounds: a pass newer than the work, its blocking defects fixed or answered", (g) => !RECORD.has(g.gate))
