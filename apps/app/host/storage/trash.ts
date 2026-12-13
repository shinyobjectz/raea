// Moving old files out of the way, the second half of raea's SOP for old video (docs/storage.md; plan.ts is the dry
// run). Nothing here unlinks a person's file. A move takes a plan's id and the paths of it the person ticked (or an
// agent's request the person confirmed), checks each path again as it is now, and moves it:
//
//   - to the Trash with macOS's own /usr/bin/trash (macOS 15 on), so Finder's Put Back works and emptying the Trash
//     stays the person's; or
//   - into raea's holding folder (RAEA_TRASH_DIR, else ~/.raea/trash/<day>/) where /usr/bin/trash isn't there, and in
//     tests, from where Put back here returns it.
//
// A path is refused when it isn't in the plan (one the host listed and marked: plan.ts planById), has changed since it
// was listed (size or time), or isn't a candidate of the dry run run again now (plan.ts survey): named by anything
// now (a new item, a note, a source), final, opened lately, a source, the newest of its versions, or anywhere a dry run
// never lists. What goes along with a render (its manifest, words, layers) is taken from that run, never from the
// list. A file open in another app now is refused too. Every move and every return is a line in
// ~/.raea/storage-log.jsonl.
import { execFile } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs"
import { lstat } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { RENDERS } from "../paths.ts"
import { usedTimes } from "./back.ts"
import { named } from "./names.ts"
import { holdingDir } from "./usage.ts"
import { FINAL, RECENT_DAYS, survey, type Plan } from "./plan.ts"

export { holdingDir }
export const LOG_FILE = () => process.env.RAEA_STORAGE_LOG ?? path.join(homedir(), ".raea", "storage-log.jsonl")
const SYSTEM_TRASH = "/usr/bin/trash"

export interface Moved {
  path: string
  bytes: number
  /** where it went: the holding folder's path, or "Trash" */
  to: string
}
export interface Refused {
  path: string
  why: string
}
export interface LogLine {
  at: number
  op: "trash" | "restore"
  plan?: string
  path: string
  to: string
  bytes: number
  class?: string
  by: string
  /** a file that went with another (a render's manifest): that one's path */
  of?: string
  /** a move's own id; a return names the move it undoes */
  id?: string
  undoes?: string
}

let seq = 0
const moveId = (at: number) => `${at.toString(36)}-${(seq++).toString(36)}`

function log(l: LogLine) {
  try {
    mkdirSync(path.dirname(LOG_FILE()), { recursive: true })
    appendFileSync(LOG_FILE(), JSON.stringify(l) + "\n")
  } catch {
    // the move happened; the log line is the record of it, so a failure to write it is said where it's read
  }
}

export function readLog(): LogLine[] {
  try {
    return readFileSync(LOG_FILE(), "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as LogLine]
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}

/** Whether another app has the file open now (lsof answers 0 with a pid when one does). */
const openNow = (file: string) =>
  new Promise<boolean>((ok) => execFile("/usr/sbin/lsof", ["-t", "--", file], { timeout: 5000 }, (e, out) => ok(!e && out.trim().length > 0)))

const useSystemTrash = () => !process.env.RAEA_TRASH_DIR && process.platform === "darwin" && existsSync(SYSTEM_TRASH)

const day = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Moves one path out of the way; returns where it went. */
async function moveAway(file: string, now: number): Promise<string> {
  if (useSystemTrash()) {
    await new Promise<void>((ok, fail) => execFile(SYSTEM_TRASH, [file], { timeout: 60_000 }, (e, _o, err) => (e ? fail(new Error(err.trim() || e.message)) : ok())))
    if (existsSync(file)) throw new Error("the Trash didn't take it")
    return "Trash"
  }
  // the holding folder: the path under it as it was from the home folder (or the root), so its name says where from
  const rel = file.startsWith(homedir() + path.sep) ? path.relative(homedir(), file) : file.replace(/^\/+/, "")
  let to = path.join(holdingDir(), day(now), rel)
  for (let n = 2; existsSync(to); n++) to = path.join(holdingDir(), day(now), `${rel}.${n}`)
  mkdirSync(path.dirname(to), { recursive: true })
  try {
    // a rename: the same bytes, never a copy and an unlink
    renameSync(file, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EXDEV") throw new Error("it's on another disk than raea's holding folder: move it to the Trash in Finder")
    throw e
  }
  return to
}

/** Moves the ticked paths of a plan away, each checked again first. `by` is who confirmed: "person", or
 *  "agent NAME, confirmed by the person". */
export async function trash(plan: Plan, paths: string[], by: string, now = Date.now()): Promise<{ moved: Moved[]; refused: Refused[] }> {
  const of = new Map(plan.candidates.map((c) => [c.path, c]))
  const moved: Moved[] = []
  const refused: Refused[] = []
  // the dry run again, now: an item posted since the list was made keeps its file, and a list the host didn't make
  // (or a path a list holds that no dry run would) moves nothing
  const fresh = await survey(now)
  const names = fresh.names
  const still = new Map(fresh.candidates.map((c) => [c.path, c]))
  for (const p of new Set(paths)) {
    const c = of.get(p)
    if (!c || !plan.sig) {
      refused.push({ path: p, why: "It isn't in that list." })
      continue
    }
    if (names.partial) {
      refused.push({ path: p, why: `Couldn't check what names it: ${names.partial}.` })
      continue
    }
    const s = await lstat(p).catch(() => null)
    if (!s) {
      refused.push({ path: p, why: "It isn't there any more." })
      continue
    }
    if (s.size !== c.size && !s.isDirectory()) {
      refused.push({ path: p, why: "It changed since the list was made." })
      continue
    }
    if (Math.round(s.mtimeMs) !== Math.round(c.mtime)) {
      refused.push({ path: p, why: "It changed since the list was made." })
      continue
    }
    const f = still.get(p)
    if (!f || f.class !== c.class) {
      const used = usedTimes()[p]
      refused.push({
        path: p,
        why: FINAL.test(path.basename(p))
          ? "Its name says it's final work."
          : named(names, p, { folder: s.isDirectory(), renders: RENDERS })
            ? "Something names it now (an item, a note or a source)."
            : used !== undefined && now - used < RECENT_DAYS * 24 * 3600_000
              ? "It was opened lately."
              : "The dry run doesn't list it now: it's a source, the newest of its versions, or not a file raea moves.",
      })
      continue
    }
    if (!s.isDirectory() && (await openNow(p))) {
      refused.push({ path: p, why: "Another app has it open." })
      continue
    }
    try {
      const to = await moveAway(p, now)
      // what goes with it: a render's manifest, words and layers, as the dry run finds them now
      for (const w of f.with ?? []) if (existsSync(w)) await moveAway(w, now).then((t) => log({ at: now, op: "trash", id: moveId(now), plan: plan.id, path: w, to: t, bytes: 0, class: c.class, by, of: p }), () => undefined)
      moved.push({ path: p, bytes: f.bytes, to })
      log({ at: now, op: "trash", id: moveId(now), plan: plan.id, path: p, to, bytes: f.bytes, class: c.class, by })
    } catch (e) {
      refused.push({ path: p, why: (e as Error).message })
    }
  }
  return { moved, refused }
}

/** Files back from raea's holding folder where they were, the newest moves first (all, or these paths). A file moved
 *  to the system Trash comes back with Finder's Put Back. */
export function restore(paths?: string[], now = Date.now()): { restored: string[]; refused: Refused[] } {
  const lines = readLog()
  const back = new Set(lines.flatMap((l) => (l.op === "restore" && l.undoes ? [l.undoes] : [])))
  const want = paths ? new Set(paths) : null
  const restored: string[] = []
  const refused: Refused[] = []
  for (const l of [...lines].reverse()) {
    if (l.op !== "trash" || !l.id || back.has(l.id) || (want && !want.has(l.path) && !(l.of && want.has(l.of)))) continue
    if (l.to === "Trash") {
      if (want) refused.push({ path: l.path, why: "It's in the Trash: use Put Back there." })
      continue
    }
    if (!existsSync(l.to)) {
      refused.push({ path: l.path, why: "It isn't in raea's holding folder any more." })
      continue
    }
    if (existsSync(l.path)) {
      refused.push({ path: l.path, why: "Another file is where it was." })
      continue
    }
    mkdirSync(path.dirname(l.path), { recursive: true })
    renameSync(l.to, l.path)
    back.add(l.id)
    restored.push(l.path)
    log({ at: now, op: "restore", undoes: l.id, plan: l.plan, path: l.path, to: l.to, bytes: l.bytes, class: l.class, by: "person", ...(l.of ? { of: l.of } : {}) })
  }
  return { restored, refused }
}
