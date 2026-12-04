// The floor packs: raea's own measures of a picture, from its Rust (apps/check), held at their moments.
//   floor   a made video against the floor (`raea check VIDEO`, with its render manifest): clipped text, contrast, safe
//           areas, freezes, flashing, cues, loudness, blotching, a placeholder brand kit
//   stills  a composition as it's saved (`raea check EDIT.tsx --quick`): three stills rendered with their manifest, and
//           the text rules and the person's text taste on them; what it can't see waits for the export's floor
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { RAEA, stem } from "../media.ts"
import { textRules, ZONE_FIX } from "../plan.ts"
import { bookkeeping } from "./naming.ts"

export type Measured = { level: "error" | "warn" | "note"; says: string; fix?: string | null; frames?: [number, number] | null }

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

/** a video's floor report, kept beside it */
export const FLOOR_EXT = "floor.json"
let version: string | undefined
const raeaVersion = () => (version ??= String(spawnSync(RAEA, ["--version"], { encoding: "utf8" }).stdout ?? "").trim())
const when = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0)

/** A made video's floor findings: kept beside it (FILE.floor.json) and measured again only when the video or its
 *  manifest is newer, raea is another version, or the kept report holds an error. The measure took 26 s a cut and ran
 *  again on the same file at publish and at done (12-01). An error is always measured again, since what it names (a
 *  placeholder brand kit) can be put right without the video changing, and a kept error would hold a finished run. */
export function floorOf(abs: string, manifest: string | undefined, cwd: string, by: (args: string[], cwd: string) => Measured[] = measure): Measured[] {
  const kept = `${stem(abs)}.${FLOOR_EXT}`
  try {
    const k = JSON.parse(readFileSync(kept, "utf8")) as { raea: string; findings: Measured[] }
    const fresh = when(kept) >= when(abs) && (!manifest || when(kept) >= when(manifest))
    if (fresh && k.raea === raeaVersion() && !k.findings.some((x) => x.level === "error")) return k.findings
  } catch {}
  const findings = by([abs, ...(manifest ? ["--manifest", manifest] : [])], cwd)
  try {
    writeFileSync(kept, `${JSON.stringify({ raea: raeaVersion(), findings })}\n`)
  } catch {}
  return findings
}

const say = (x: Measured) => found({ level: x.level, says: x.says, fix: x.fix ?? undefined, frames: x.frames ?? undefined })

export const floorPack = check<FileFacts>({ id: "floor", text: "no clipped text, low contrast, freeze, flash or loudness out of range", over: "file", at: ["edit", "render", "publish", "done"] }, async (f) => {
  // a cut's plan (plan.ts): the text rules raea check holds a manifest to, on every frame, before it's drawn; what only
  // the picture and the mix show (contrast, freezes, flashing, loudness, blotching) waits for the export
  if (f.plan && f.manifest) {
    for (const x of textRules(f.manifest)) found({ level: x.level, says: x.says, fix: x.rule === "safe-area" ? ZONE_FIX : undefined, seconds: x.at })
    return
  }
  if (!f.made || f.kind !== "video" || bookkeeping(f.path)) return
  const m = [`${stem(f.abs)}.render.json`, `${stem(f.abs)}.manifest.json`].find(existsSync)
  for (const x of floorOf(f.abs, m, f.root)) say(x)
})

export const stillsPack = check<FileFacts>({ id: "stills", text: "a composition's stills: no clipped or cramped text, nothing out of the safe areas", over: "file", at: ["edit"], needs: "render" }, async (f) => {
  if (!f.path.endsWith(".tsx")) return
  if (!readFileSync(f.abs, "utf8").includes("registerRoot")) return
  for (const x of measure([f.abs, "--quick"], f.root)) say(x)
})
