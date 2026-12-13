// Notes on a project's file (raea docs/preview.feature PV5): a model, a component, a composition, any asset. A note is
// words, and optionally where it's pinned: a part (its key or name), a point in the model's space, a moment. Kept in
// the project's folder (project/.raea/notes/, one JSON file a noted file), so they travel with the project and an agent
// working in the folder reads them as files.
//
//   POST /host/file-notes {op: list | add | remove | done, workspace, project, path, note?, id?}
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { existingProjectDir } from "../projects.ts"
import { within } from "./routes.ts"
import { osWords } from "../../src/lib/machine.ts"

export interface Pin {
  /** the part it's on: its key in the code (a composition's or component's), or its name (a model's node) */
  part?: string
  name?: string
  /** where on it, in the scene's space (metres) */
  point?: [number, number, number]
  /** the moment, in seconds */
  at?: number
}

export interface FileNote {
  id: string
  text: string
  /** ISO time */
  when: string
  by: string
  pin?: Pin
  done?: boolean
}

/** the folder's name under the project's own .raea (not the home folder's, which tools/skills.sh lists) */
const NOTES = "notes"

/** The notes' file for `rel`: named by the file's name and a hash of its path, so two chair.glb don't share one. */
export const notesFile = (dir: string, rel: string) => path.join(dir, ".raea", NOTES, `${path.basename(rel).replace(/[^\w.-]+/g, "_")}.${createHash("sha1").update(rel).digest("hex").slice(0, 8)}.json`)

export function readNotes(dir: string, rel: string): FileNote[] {
  try {
    const j = JSON.parse(readFileSync(notesFile(dir, rel), "utf8")) as { notes?: FileNote[] }
    return Array.isArray(j.notes) ? j.notes : []
  } catch {
    return []
  }
}

function writeNotes(dir: string, rel: string, notes: FileNote[]) {
  const file = notesFile(dir, rel)
  if (!notes.length) return void rmSync(file, { force: true })
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.part`
  writeFileSync(tmp, `${JSON.stringify({ file: rel, notes }, null, 2)}\n`)
  renameSync(tmp, file)
}

const num3 = (p: unknown): [number, number, number] | undefined => (Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === "number" && Number.isFinite(n)) ? (p as [number, number, number]) : undefined)

export function addNote(dir: string, rel: string, n: { text?: unknown; by?: unknown; pin?: Pin }): FileNote {
  const text = String(n.text ?? "").trim()
  if (!text) throw new Error("a note needs words")
  const pin: Pin = {}
  if (typeof n.pin?.part === "string" && n.pin.part) pin.part = n.pin.part
  if (typeof n.pin?.name === "string" && n.pin.name) pin.name = n.pin.name
  const point = num3(n.pin?.point)
  if (point) pin.point = point
  if (typeof n.pin?.at === "number" && Number.isFinite(n.pin.at)) pin.at = n.pin.at
  const note: FileNote = { id: randomUUID().slice(0, 8), text: text.slice(0, 4000), when: new Date().toISOString(), by: typeof n.by === "string" && n.by ? n.by : "person", ...(Object.keys(pin).length ? { pin } : {}) }
  writeNotes(dir, rel, [...readNotes(dir, rel), note])
  return note
}

type DirOf = (workspace: string | undefined, project: string) => Promise<string | null>

export async function fileNotes(b: { op?: string; workspace?: string; project?: string; path?: string; note?: { text?: unknown; by?: unknown; pin?: Pin }; id?: string }, dirOf: DirOf = existingProjectDir): Promise<{ notes: FileNote[] }> {
  const dir = b.project ? await dirOf(b.workspace, b.project).catch(() => null) : null
  if (!dir) throw new Error(osWords("this project has no folder on this Mac"))
  const rel = b.path ?? ""
  if (!existsSync(within(dir, rel))) throw new Error("no such file in this project")
  if (b.op === "add") addNote(dir, rel, b.note ?? {})
  if (b.op === "remove") writeNotes(dir, rel, readNotes(dir, rel).filter((n) => n.id !== b.id))
  if (b.op === "done") writeNotes(dir, rel, readNotes(dir, rel).map((n) => (n.id === b.id ? { ...n, done: !n.done } : n)))
  return { notes: readNotes(dir, rel) }
}
