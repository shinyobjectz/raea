// The floor packs: raea's own measures of a picture, from its Rust (apps/check), held at their moments.
//   floor   a made video against the floor (`raea check VIDEO`, with its render manifest): clipped text, contrast, safe
//           areas, freezes, flashing, cues, loudness, blotching, a placeholder brand kit
//   stills  a composition as it's saved (`raea check EDIT.tsx --quick`): three stills rendered with their manifest, and
//           the text rules and the person's text taste on them; what it can't see waits for the export's floor
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { RAEA, stem } from "../media.ts"
import { bookkeeping } from "./naming.ts"

type Measured = { level: "error" | "warn" | "note"; says: string; fix?: string | null; frames?: [number, number] | null }

/** raea's measure of a file, its findings as it wrote them (-o) */
function measure(args: string[], cwd: string): Measured[] {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-floor-"))
  try {
    const out = path.join(dir, "check.json")
    const r = spawnSync(RAEA, ["check", ...args, "-o", out], { cwd, encoding: "utf8", env: { ...process.env, RAEA_RECORD: "off" }, maxBuffer: 1 << 24 })
    if (!existsSync(out)) throw new Error(`raea check ${args[0]} wrote no report: ${String(r.stderr || r.stdout).trim().slice(-200)}`)
    return (JSON.parse(readFileSync(out, "utf8")).findings ?? []) as Measured[]
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const say = (x: Measured) => found({ level: x.level, says: x.says, fix: x.fix ?? undefined, frames: x.frames ?? undefined })

export const floorPack = check<FileFacts>({ id: "floor", text: "no clipped text, low contrast, freeze, flash or loudness out of range", over: "file", at: ["render", "publish", "done"] }, async (f) => {
  if (!f.made || f.kind !== "video" || bookkeeping(f.path)) return
  const m = [`${stem(f.abs)}.render.json`, `${stem(f.abs)}.manifest.json`].find(existsSync)
  for (const x of measure([f.abs, ...(m ? ["--manifest", m] : [])], f.root)) say(x)
})

export const stillsPack = check<FileFacts>({ id: "stills", text: "a composition's stills: no clipped or cramped text, nothing out of the safe areas", over: "file", at: ["edit"], needs: "render" }, async (f) => {
  if (!f.path.endsWith(".tsx")) return
  if (!readFileSync(f.abs, "utf8").includes("registerRoot")) return
  for (const x of measure([f.abs, "--quick"], f.root)) say(x)
})
