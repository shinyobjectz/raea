// A render's composition as a CapCut draft (raea integrations/capcut/specs/capcut.feature CC2), from a feed item's Export menu or its page
// (Shane 11-11: "need ways to export to capcut" from the UI): `raea export capcut EDIT.tsx`, which renders it three
// ways and writes the draft into CapCut's own projects, entered in its project list. raea refuses while CapCut is open
// (it rewrites that list when it quits) and when CapCut has never kept a project here; what it said comes back as the
// error, in its words.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { RAEA } from "./media.ts"

export interface CapcutDraft {
  /** the draft's name, as CapCut's project list shows it */
  name: string
  /** its folder */
  dir: string
  /** whether it was entered in CapCut's project list */
  listed: boolean
  /** what CapCut shows differently from raea (a clip placed at its first frame, a sound only in the reference) */
  notes: string[]
}

/** What raea's APPLIED line says of the draft; null when it says something else. */
export function readDraft(said: string): CapcutDraft | null {
  const m = /CapCut draft "([^"]+)" at (.+?): \d+ tracks/.exec(said)
  if (!m) return null
  const notes = said
    .split("\n")
    .filter((l) => /^\s+note\s{2}/.test(l))
    .map((l) => l.replace(/^\s+note\s{2}/, "").trim())
  return { name: m[1], dir: m[2], listed: said.includes("entered in CapCut's project list ("), notes }
}

/** Why raea stopped, for the window: the two refusals a person meets said as what to do (the CLI's flags aren't
 *  theirs), anything else in raea's words, its REFUSED or error line without the prefix. */
export function whyNot(said: string): string {
  const line = said.split("\n").find((l) => /^(REFUSED|error)/i.test(l.trim())) ?? said.trim().split("\n")[0] ?? ""
  const why = line.replace(/^\s*(REFUSED|error:?)\s*/i, "").trim()
  if (why.startsWith("CapCut is open")) return "CapCut is open. Quit it and export again: it rewrites its project list when it quits, which would drop the new draft"
  if (why.startsWith("CapCut hasn't kept a project")) return "Open CapCut once first: it hasn't made its projects folder on this computer yet"
  if (why.startsWith("CapCut keeps its projects only")) return "CapCut keeps its projects only on a Mac or Windows"
  return why || "raea couldn't export it"
}

type Run = (args: string[], cwd: string) => Promise<string>

const run: Run = (args, cwd) =>
  new Promise((ok, fail) =>
    execFile(RAEA(), args, { cwd, maxBuffer: 16 << 20 }, (err, out, errOut) => (err ? fail(new Error(whyNot(`${out}\n${errOut}`))) : ok(`${out}\n${errOut}`))),
  )

/** The composition at `source` (a feed item's, ~ for the home folder) exported as a CapCut draft. */
export async function toCapcut(source: unknown, exec: Run = run): Promise<CapcutDraft> {
  if (typeof source !== "string" || !source.endsWith(".tsx")) throw new Error("CapCut gets a composition: this has no .tsx behind it")
  const file = path.resolve(source.replace(/^~(?=[/\\])/, os.homedir()))
  if (!existsSync(file)) throw new Error(`${path.basename(file)} isn't on this computer`)
  const said = await exec(["export", "capcut", file], path.dirname(file))
  const draft = readDraft(said)
  if (!draft) throw new Error(whyNot(said))
  return draft
}
