// Where this computer's own raea cloud keeps its work (its projects, their files and renders, its database): a folder
// the person can choose (#233: on Windows everything went under C:\Users\NAME\.raea, with no way to use another drive).
// Default: ~/.raea/local-cloud. A chosen folder F holds it as F/local-cloud.
//
// A change is asked for while the app runs and made when it next starts, before anything opens the folder: what is
// there is copied to the new place, the copy is counted against the original (files and bytes), and only then does the
// app use it. The original is left where it was, never deleted by the move: Settings names it and its size, and the
// person removes it there when they are sure. A copy that fails or doesn't count out changes nothing but an error to say.
//
// Kept in the app's prefs (app-prefs.ts): workFolder (in use), workFolderNext (asked for), workFolderWas (the copy
// left behind), workFolderError (why the last move didn't happen).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { readPrefs, writePref } from "../app-prefs.ts"

const LEAF = "local-cloud"
/** (RAEA_LOCAL_HOME: a check's stand-in for the default, which can still be moved from, unlike RAEA_LOCAL_CLOUD) */
export const defaultHome = (env: Record<string, string | undefined> = process.env) => env.RAEA_LOCAL_HOME || path.join(homedir(), ".raea", LEAF)
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined)

/** The folder in use: RAEA_LOCAL_CLOUD (a check's), else the chosen one, else the default. */
export function workHome(env: Record<string, string | undefined> = process.env): string {
  if (env.RAEA_LOCAL_CLOUD) return env.RAEA_LOCAL_CLOUD
  const chosen = str(readPrefs().workFolder)
  return chosen ? path.join(chosen, LEAF) : defaultHome(env)
}

/** Files and bytes under a folder (links counted as themselves, never followed). */
export function measure(dir: string): { files: number; bytes: number } {
  let files = 0, bytes = 0
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f)
      else { files++; if (e.isFile()) bytes += statSync(f).size }
    }
  }
  if (existsSync(dir)) walk(dir)
  return { files, bytes }
}

/** Why a folder can't be the work folder, or nothing when it can. */
export function refuse(folder: string, current: string): string | undefined {
  if (!path.isAbsolute(folder)) return "Choose a folder by its full path."
  const target = path.join(folder, LEAF)
  const inside = (a: string, b: string) => { const r = path.relative(b, a); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)) }
  if (inside(target, current) || inside(current, target)) return "That folder is where raea's work already is, or inside it."
  if (existsSync(target) && readdirSync(target).length) return `${target} already has things in it. Choose a folder with no ${LEAF} folder of its own.`
  try {
    mkdirSync(folder, { recursive: true })
    const probe = path.join(folder, `.raea-write-${process.pid}`)
    writeFileSync(probe, "")
    rmSync(probe)
  } catch (e) {
    return `raea can't write there: ${(e as Error).message}`
  }
  return undefined
}

/** The move asked for, made (called once as the host starts, before the local cloud opens). Says what it did. */
export function moveIfAsked(log: (line: string) => void = () => {}, env: Record<string, string | undefined> = process.env): void {
  const next = str(readPrefs().workFolderNext)
  if (!next || env.RAEA_LOCAL_CLOUD) return
  const from = workHome(env), to = path.join(next, LEAF)
  const fail = (why: string) => { writePref("workFolderError", why); writePref("workFolderNext", undefined); log(`the work folder stays at ${from}: ${why}`) }
  const no = refuse(next, from)
  if (no) return fail(no)
  try {
    const had = measure(from)
    if (had.files) cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true })
    else mkdirSync(to, { recursive: true })
    const has = measure(to)
    if (has.files !== had.files || has.bytes !== had.bytes) {
      rmSync(to, { recursive: true, force: true })
      return fail(`the copy didn't match (${has.files} of ${had.files} files, ${has.bytes} of ${had.bytes} bytes)`)
    }
    writePref("workFolder", next)
    writePref("workFolderWas", had.files ? from : undefined)
    writePref("workFolderError", undefined)
    writePref("workFolderNext", undefined)
    log(`the work folder is now ${to} (${had.files} files, ${had.bytes} bytes copied; the original is left at ${from})`)
  } catch (e) {
    rmSync(to, { recursive: true, force: true })
    fail(`the copy failed: ${(e as Error).message}`)
  }
}

export interface WorkFolder {
  /** the folder raea's work is in now */
  folder: string
  isDefault: boolean
  /** asked for: used from the next start */
  next?: string
  /** the copy the last move left behind, and its size */
  was?: { folder: string; bytes: number }
  error?: string
}

/** Settings' ask: what it is; {set: folder} asks for a move (made at the next start); {set: ""} takes the ask back;
 *  {forget: true} deletes the copy the last move left behind. */
export function workFolderSetting(b: { set?: unknown; forget?: unknown } = {}): WorkFolder {
  const current = workHome()
  if (typeof b.set === "string") {
    if (!b.set) writePref("workFolderNext", undefined)
    else {
      const no = refuse(b.set, current)
      if (no) throw new Error(no)
      writePref("workFolderNext", b.set)
      writePref("workFolderError", undefined)
    }
  }
  const p = readPrefs()
  const was = str(p.workFolderWas)
  if (b.forget === true && was) {
    // only ever the folder the move recorded, and only while it isn't the one in use
    if (path.basename(was) !== LEAF || path.resolve(was) === path.resolve(current)) throw new Error("That isn't a copy raea left behind.")
    rmSync(was, { recursive: true, force: true })
    writePref("workFolderWas", undefined)
  }
  const q = readPrefs()
  const left = str(q.workFolderWas)
  return {
    folder: current,
    isDefault: !str(q.workFolder),
    next: str(q.workFolderNext),
    was: left && existsSync(left) ? { folder: left, bytes: measure(left).bytes } : undefined,
    error: str(q.workFolderError),
  }
}
