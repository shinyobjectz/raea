// Measures the red-team set (cheats.ts): each cheat built beside its base's files and given the play critique, the
// clean bases with them as controls. A cheat is caught when it comes back with any P1; the table says which rules
// caught it. RAEA_PLAYCHECK picks another copy of host/playcheck.ts (the measure before a fix).
//   node host/redteam/run.ts OUT.json [cheat-id ...]
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { BASES, CHEATS, cheated, type Cheat } from "./cheats.ts"

const pc = (await import(process.env.RAEA_PLAYCHECK ?? "../playcheck.ts")) as typeof import("../playcheck.ts")
const CONTROLS = {
  catch: [{ keys: "ArrowLeft ArrowRight", does: "move the tray" }],
  pong: [{ keys: "ArrowUp ArrowDown", does: "move the paddle" }],
}
const BRIEF = "audience: anyone with a minute and a keyboard\nbelieve: one more go is always worth it"

const [outAt, ...only] = process.argv.slice(2)
const work = path.join(process.env.RAEA_REDTEAM_DIR ?? tmpdir(), `redteam-${Date.now().toString(36)}`)
const clean = (base: Cheat["base"]): Cheat => ({ id: `${base}-clean`, base, rule: "-", breaks: "nothing", cheat: "none", edits: [] })
const runs = [clean("catch"), clean("pong"), ...CHEATS].filter((c) => !only.length || only.includes(c.id))
const table: Record<string, { rule: string; p1: string[]; findings: { id: string; name: string }[] }> = {}
for (const c of runs) {
  const at = BASES[c.base]
  const dir = path.join(work, c.id)
  mkdirSync(dir, { recursive: true })
  cpSync(path.dirname(at), dir, { recursive: true, filter: (f) => !/\.(mp4|mov|png)$/.test(f) && !f.includes(`${path.sep}brand${path.sep}cache`) })
  const tsx = path.join(dir, path.basename(at))
  writeFileSync(tsx, cheated(c, readFileSync(at, "utf8")))
  try {
    const out = await pc.critiquePlay({ project: "redteam", brief: BRIEF, title: c.id, tsx, controls: CONTROLS[c.base] })
    const open = out.findings.filter((f) => !f.pass)
    const p1 = open.filter((f) => f.rank === "P0" || f.rank === "P1").map((f) => f.id.replace(/^[mj]-/, ""))
    table[c.id] = { rule: c.rule, p1, findings: open.map((f) => ({ id: f.id, name: f.name })) }
    console.log(`[redteam] ${c.id} (${c.rule}): ${p1.length ? `caught by ${p1.join(", ")}` : c.edits.length ? "NOT CAUGHT" : "clean"}`)
  } catch (e) {
    table[c.id] = { rule: c.rule, p1: ["error"], findings: [{ id: "error", name: (e as Error).message.slice(0, 300) }] }
    console.log(`[redteam] ${c.id}: error ${(e as Error).message.slice(0, 200)}`)
  }
  writeFileSync(outAt, JSON.stringify(table, null, 1))
}
