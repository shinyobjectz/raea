// A game revised from its live play's critique on the feed's host (host/playcheck.ts finds the P1s; the page's polish
// asks for it): the next version written by the zoo's game.revise (model.ts) and checked by a short live play, never a render.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { gameReviseFn, type GameReviseIn } from "../../../zoo/fns.ts"
import { context } from "./model.ts"
import { nextName } from "./make.ts"
import { playLive } from "./play.ts"
import { writeUntilItRenders } from "./write.ts"

/** The rules a game's play breaks: their fix has to change how it plays (its step, or a constant its step reads),
 *  not only how it's drawn. A hop, a flash or a bigger drawn offset turns these green without the game answering. */
export const PLAY_RULES = ["answers", "plays-itself", "keys", "live", "deterministic", "idle"]

/** How the game plays: its step's body and the values of the top-level constants the step reads, comments and
 *  spacing dropped. The step is the function useGameState folds. */
export function playOf(src: string): string {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
  const name = code.match(/useGameState\(\s*\w+\s*,\s*(\w+)\s*\)/)?.[1] ?? "step"
  const at = code.search(new RegExp(`(?:function\\s+${name}\\s*\\(|(?:const|let)\\s+${name}\\s*=)`))
  if (at < 0) return ""
  let i = code.indexOf("{", code.indexOf(")", at)), depth = 0, end = i
  for (; end < code.length; end++) {
    if (code[end] === "{") depth++
    else if (code[end] === "}" && --depth === 0) break
  }
  const body = code.slice(i, end + 1)
  const consts = [...code.matchAll(/^(?:export\s+)?const\s+(\w+)\s*(?::[^=]+)?=\s*([^;\n]+)/gm)].filter(([, n]) => new RegExp(`\\b${n}\\b`).test(body)).map(([, n, v]) => `${n}=${v.trim()}`)
  return [body.replace(/\s+/g, " "), ...consts.sort()].join("\n")
}

/** The play rules a revision says it fixed while how the game plays didn't change: gamed, it moved the measured
 *  surface (the picture) and not the cause. */
export function gamedBy(before: string, after: string, fixed: string[]): string[] {
  if (playOf(before) !== playOf(after)) return []
  return fixed.map((f) => f.replace(/^[mj]-/, "")).filter((f) => PLAY_RULES.includes(f))
}

type PlayIssue = { id: string; name: string; cause?: string; rank?: string; fix?: string }

/** The P1s as game.revise reads them: each one's cause in words, never the measure's numbers or thresholds (a finding
 *  without a cause, from an older critique, goes without its numbers). */
export const gameInput = (a: { tsx: string; issues: PlayIssue[] }, context: string, game: string): GameReviseIn => ({
  context,
  file: path.basename(a.tsx),
  game,
  issues: a.issues
    .filter((i) => i.rank === "P0" || i.rank === "P1")
    .map((i) => ({ id: i.id, said: i.cause ?? i.name.replace(/[\d.]+\s*%|SSIM\s*[\d.]+|\([^)]*\d[^)]*\)/g, "").trim(), ...(i.fix ? { fix: i.fix } : {}) })),
})

/** A game revised from its critique's P1s (host/playcheck.ts) by game.revise, written as the next version and checked
 *  by a short live play, as its first version was. A revision that claims a play rule while how the game plays is
 *  unchanged is sent back once; if it still is, it's returned as gamed. */
export async function revisePlay(a: { project: string; brief: string; tsx: string; issues: PlayIssue[] }) {
  const tsx = home(a.tsx)
  const before = readFileSync(tsx, "utf8")
  const input = gameInput({ ...a, tsx }, await context(a.project, a.brief), before)
  const next = nextName(tsx)
  console.log(`[compose] revising the game ${path.basename(tsx)} from ${input.issues.length} P1s`)
  let gamed: string[] = []
  let sentBack = false
  const more = (o: { fixed: string[]; source: string }) => {
    gamed = gamedBy(before, o.source, o.fixed)
    if (!gamed.length || sentBack) return []
    sentBack = true
    return [`fixed names ${gamed.join(", ")}, but the step and the constants it reads are unchanged: only how the game is drawn moved`]
  }
  const { out, rendered } = await writeUntilItRenders(gameReviseFn, input, { what: "Polishing a game from its critique", tsx: next, render: (f) => playLive(f), more })
  const controls = out.controls.map((c) => ({ keys: c.keys.replace(/`/g, "").trim(), does: c.does.trim() })).filter((c) => c.keys && c.does)
  return { tsx: next.replace(homedir(), "~"), thought: out.thought, reply: out.reply, fixed: out.fixed, gamed, play: { controls, stepped: rendered.stepped } }
}

const home = (p: string) => (p.startsWith("~/") ? path.join(homedir(), p.slice(2)) : p)
