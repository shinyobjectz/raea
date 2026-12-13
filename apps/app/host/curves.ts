// A workspace's saved curves (raea docs/timeline.feature TL5c): easings the person shaped by hand on a timeline and
// named, kept as timeline/curves.json in its raea workspace, so every timeline in the workspace offers them beside
// raea's, they travel with its git repo, and an agent reading the folder sees them.
// POST /host/curves:
//   {op: "ls", workspace}              -> Saved   the workspace's curves by name; none when it has no folder yet
//   {op: "put", workspace, name, ease} -> Saved   one saved (new, or the same name again), making the folder if needed
//   {op: "rm", workspace, name}        -> Saved
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { root, slug, workspaceDir } from "./workspace.ts"

/** An easing, as raea/editor writes one: "linear", "hold", or a cubic bezier's handles [x1, y1, x2, y2] */
export type Ease = "linear" | "hold" | [number, number, number, number]
export type Saved = Record<string, Ease>
export type CurvesOp = { op: "ls"; workspace: string } | { op: "put"; workspace: string; name: string; ease: Ease } | { op: "rm"; workspace: string; name: string }

/** A curve's name: what the person typed, trimmed; refused when empty or longer than a preset's button holds */
export function curveName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : ""
  if (!name || name.length > 32) throw new Error("a curve's name is 1 to 32 characters")
  return name
}

/** The ease, or null when it isn't one (the handles' times from 0 to 1, their values within -1 to 2) */
export function easeOf(raw: unknown): Ease | null {
  if (raw === "linear" || raw === "hold") return raw
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every((n) => typeof n === "number" && Number.isFinite(n))) return null
  const [x1, y1, x2, y2] = raw as number[]
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1 || y1 < -1 || y1 > 2 || y2 < -1 || y2 > 2) return null
  return [x1, y1, x2, y2]
}

const fileOf = (dir: string) => path.join(dir, "timeline", "curves.json")

/** The curves kept in a workspace folder; a hand-edited entry that isn't a curve is skipped, not fatal */
export function readCurves(dir: string): Saved {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(fileOf(dir), "utf8"))
  } catch {
    return {}
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Saved = {}
  for (const [name, e] of Object.entries(raw)) {
    const ease = easeOf(e)
    if (ease && name.trim()) out[name] = ease
  }
  return out
}

/** The folder's curves after `change`, written whole and renamed into place */
function writeCurves(dir: string, change: (s: Saved) => Saved): Saved {
  const next = change(readCurves(dir))
  const file = fileOf(dir)
  mkdirSync(path.dirname(file), { recursive: true })
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, `${JSON.stringify(next, null, 2)}\n`)
  renameSync(part, file)
  return next
}

export const saveCurve = (dir: string, name: unknown, ease: unknown): Saved => {
  const n = curveName(name)
  const e = easeOf(ease)
  if (!e) throw new Error(`${n}: a curve is "linear", "hold" or a bezier's handles [x1, y1, x2, y2], x1 and x2 from 0 to 1`)
  return writeCurves(dir, (s) => ({ ...s, [n]: e }))
}

export const removeCurve = (dir: string, name: unknown): Saved => {
  const n = curveName(name)
  return writeCurves(dir, (s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== n)))
}

/** POST /host/curves: the workspace's curves after the change asked for */
export async function curves(b: CurvesOp): Promise<Saved> {
  if (!b.workspace?.trim()) throw new Error("which workspace: its name")
  if (b.op === "ls") {
    // reading never makes the workspace's folder
    const dir = path.join(await root(), slug(b.workspace))
    return existsSync(dir) ? readCurves(dir) : {}
  }
  const dir = await workspaceDir(b.workspace)
  if (b.op === "put") return saveCurve(dir, b.name, b.ease)
  if (b.op === "rm") return removeCurve(dir, b.name)
  throw new Error(`no curves op ${(b as { op: string }).op}: ls, put or rm`)
}
