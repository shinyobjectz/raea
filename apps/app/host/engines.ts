// A render's composition opened in Blender or Godot (raea integrations/blender/specs/blender.feature BL38,
// integrations/godot/specs/godot.feature GD12), from a
// feed card's Export menu (Shane 11-11: Blender and Godot "full integrated"): `raea blender open EDIT.tsx` builds the
// composition's 3D in Blender, saves it beside the composition and opens it there; `raea godot export EDIT.tsx` writes
// it as a Godot project and `raea godot open DIR` opens Godot's editor on it. What the person changes there comes back
// as edits to the TSX through `raea blender back FILE` or `raea godot back DIR`, which the item's agent runs.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { RAEA } from "./media.ts"

export type Engine = "blender" | "godot"

export interface Opened {
  app: Engine
  /** the .blend, or the Godot project's folder */
  file: string
  /** the command that reads what changed there back as edits to the TSX */
  back: string
}

/** What raea said, as one line for the window: its REFUSED or error line without the prefix, else its first line. */
export function why(said: string): string {
  const lines = said.split("\n").map((l) => l.trim())
  const line = lines.find((l) => /^(REFUSED|error)/i.test(l)) ?? lines.find(Boolean) ?? ""
  const w = line.replace(/^(REFUSED|error:?)\s*/i, "").trim()
  if (/^no Blender/i.test(w)) return "Blender isn't set up on this computer: raea setup blender finds or downloads it"
  if (/^no Godot/i.test(w)) return "Godot isn't set up on this computer: raea setup godot downloads it"
  return w || "raea couldn't open it"
}

/** The .blend `raea blender open` built, from its line ("built in Blender: PATH; after changing it ..."). */
export function blendOf(said: string): string | null {
  return /built in Blender: (.+?); after changing it/.exec(said)?.[1] ?? null
}

/** The project `raea godot export` wrote, from its line ("a Godot project in DIR: ..."). */
export function projectOf(said: string): string | null {
  return /^a Godot project in (.+?): /m.exec(said)?.[1] ?? null
}

type Run = (args: string[], cwd: string) => Promise<string>

const run: Run = (args, cwd) =>
  new Promise((ok, fail) =>
    execFile(RAEA(), args, { cwd, maxBuffer: 16 << 20, timeout: 20 * 60_000 }, (err, out, errOut) => (err ? fail(new Error(why(`${out}\n${errOut}`))) : ok(`${out}\n${errOut}`))),
  )

/** The composition at `source` (a feed item's, ~ for the home folder) opened in Blender or Godot. */
export async function openIn(app: unknown, source: unknown, exec: Run = run): Promise<Opened> {
  if (app !== "blender" && app !== "godot") throw new Error(`raea opens a composition in Blender or Godot, not ${String(app)}`)
  if (typeof source !== "string" || !source.endsWith(".tsx")) throw new Error(`${app === "blender" ? "Blender" : "Godot"} gets a composition's 3D: this has no .tsx behind it`)
  const file = path.resolve(source.replace(/^~(?=[/\\])/, os.homedir()))
  if (!existsSync(file)) throw new Error(`${path.basename(file)} isn't on this computer`)
  const cwd = path.dirname(file)
  if (app === "blender") {
    const said = await exec(["blender", "open", file], cwd)
    const blend = blendOf(said)
    if (!blend) throw new Error(why(said))
    return { app, file: blend, back: `raea blender back ${blend}` }
  }
  const said = await exec(["godot", "export", file], cwd)
  const dir = projectOf(said)
  if (!dir) throw new Error(why(said))
  await exec(["godot", "open", dir], cwd)
  return { app, file: dir, back: `raea godot back ${dir}` }
}
