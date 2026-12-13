// A game revised from its live play's critique on the feed's host (host/playcheck.ts finds the P1s; the page's polish
// asks for it): the next version written by the host's model (model.ts) and checked by a short live play, never a render.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { context } from "./model.ts"
import { nextName } from "./make.ts"
import { playLive } from "./play.ts"
import { writeUntilItRenders } from "./write.ts"

/** A game's controls from the model's CONTROLS line ("ArrowUp ArrowDown = move ; Space = serve"). */
export function controlsOf(line = ""): { keys: string; does: string }[] {
  return line.split(";").map((c) => c.split("=").map((x) => x.replace(/`/g, "").trim())).filter(([k, d]) => k && d).map(([keys, does]) => ({ keys, does }))
}

/** A 2D game in the order it's built: the core move, its frame and words, the step that plays it, its sounds. */
const GAME_2D = `Build it in this order, each step on the one before.

1. The core move. One thing the player does (move, jump, swing), with its speed and weight, and the frame it lands on.
   Get that right before a second move. The player, the goal and the danger read at a glance by shape and contrast.
2. The frame and its words. Draw the game in <Arena width={FW} height={FH}> from raea/arena, every child and
   the whole state in those field units (0..FW across, 0..FH down), never stage pixels or useVideoConfig. The Arena
   scales the field whole and clips what's past its edges, so a level wider than the field scrolls by an offset you keep
   in the state. All words go in its parts: score={<Score items={[...]} />} (the top band), banner={... ? <Banner
   text="..." sub="..." /> : null} (one message over the middle, or none), hint={<Hint keys={[{ keys, does }]} />}
   (the bottom band). No other text over the field. Colours from the brand vars, each with a fallback colour
   (var(--brand-accent, #ff5a36)): a project without a brand defines none, and a bare var() draws nothing.
3. The step. step(state, input, frame) returns a new state object: plain arithmetic, no mutation, no Math.random
   (seed from the frame). useGameState(INITIAL, step) reads it. input.keys holds the keys down as the keyboard sends
   them: "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " " for the space bar, "Enter", "Shift", "Escape", and
   letters as typed ("w"); never "Space" or "KeyW", which no key sends (the Hint and CONTROLS may still say Space). When input.keys is empty nobody is playing: the step
   does in a few lines all a player would (moves toward the next coin, jumps when a gap is close, serves, restarts),
   so no phase waits on a key and the stage is never idle; never a planner or a second copy of the step. A round ends visibly (a Banner says why) and the next starts in a moment by itself or
   on a key.
4. The sounds. Keep each contact as a flag on the state for its one frame (caught, landed, hit), cue it with
   useGameEvents(INITIAL, step, (before, after) => after.flag && !before.flag), and place one sao sound per event:
   {hits.map((f) => <Sequence key={f} from={f} layout="none"><Audio src={SOUND} /></Sequence>)}. The first input
   answers with one.`

const REVISE_PLAY = `You are the agent who wrote this raea game (TypeScript and React with raea). It was played live and measured, and the critique's P1s are below: each a rule it broke, what the play showed, and the fix. Revise it: fix every P1 the way its fix says, and change nothing else, so what already plays well keeps playing the same.

Answer in exactly this form:
THOUGHT: what each P1 comes from in the code and what you'll change, two or three sentences
FIXED: the P1 ids you fixed, comma-separated
REPLY: one or two plain sentences to the person saying what changed
CONTROLS: each control as its keys, " = ", and what it does, separated by " ; "
\`\`\`tsx
the whole revised .tsx file
\`\`\`

Rules: keep the registerRoot, the composition's id, size, fps and duration, the fonts.gen import, and useGameState with a pure step. Hooks only inside a component's body.`

/** The rules a game's play breaks: their fix has to change how it plays (its step, or a constant its step reads),
 *  not only how it's drawn. A hop, a flash or a bigger drawn offset turns these green without the game answering. */
const PLAY_RULES = ["answers", "plays-itself", "keys", "live", "deterministic", "idle"]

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

/** A game revised from its critique's P1s (host/playcheck.ts), written as the next version and checked by a short live
 *  play, as its first version was. The model gets each P1's cause and fix in words, never the measure's numbers or
 *  thresholds; a revision that claims a play rule while how the game plays is unchanged is sent back once, and if
 *  it still is, returned as gamed. */
export async function revisePlay(a: { project: string; brief: string; tsx: string; issues: { id: string; name: string; cause?: string; rank?: string; fix?: string }[] }) {
  const tsx = home(a.tsx)
  const ctx = await context(a.project, a.brief)
  const p1 = a.issues.filter((i) => i.rank === "P0" || i.rank === "P1")
  // a finding without a cause (an older critique) goes without its numbers
  const said = (i: (typeof p1)[number]) => i.cause ?? i.name.replace(/[\d.]+\s*%|SSIM\s*[\d.]+|\([^)]*\d[^)]*\)/g, "").trim()
  const before = readFileSync(tsx, "utf8")
  const user = `The game (${path.basename(tsx)}):\n\`\`\`tsx\n${before}\n\`\`\`\n\nThe critique's P1s:\n${p1.map((i) => `- ${i.id}: ${said(i)}${i.fix ? `. Fix: ${i.fix}` : ""}`).join("\n")}\n\nHow a game is built here:\n${GAME_2D}`
  const next = nextName(tsx)
  console.log(`[compose] revising the game ${path.basename(tsx)} from ${p1.length} P1s`)
  const fixedOf = (h: Record<string, string>) => (h.fixed && !/^none$/i.test(h.fixed) ? h.fixed.split(",").map((x) => x.trim()).filter(Boolean) : [])
  let { head, rendered } = await writeUntilItRenders({ system: REVISE_PLAY, ctx, user, purpose: "polish a game from its critique", tsx: next, render: (f) => playLive(f) })
  let gamed = gamedBy(before, readFileSync(next, "utf8"), fixedOf(head))
  if (gamed.length) {
    console.log(`[compose] ${path.basename(next)} changed only how it's drawn for ${gamed.join(", ")}: sent back`)
    const back = `${user}\n\nYour revision:\n\`\`\`tsx\n${readFileSync(next, "utf8")}\n\`\`\`\n\nIt says it fixed ${gamed.join(", ")}, but how the game plays (its step and the constants the step reads) is unchanged: only how it's drawn moved. These are about what the game does when a player plays it. Fix the cause in the step.`
    ;({ head, rendered } = await writeUntilItRenders({ system: REVISE_PLAY, ctx, user: back, purpose: "polish a game from its critique, sent back", tsx: next, render: (f) => playLive(f) }))
    gamed = gamedBy(before, readFileSync(next, "utf8"), fixedOf(head))
  }
  return { tsx: next.replace(homedir(), "~"), thought: head.thought, reply: head.reply, fixed: fixedOf(head), gamed, play: { controls: controlsOf(head.controls), stepped: rendered.stepped } }
}

const home = (p: string) => (p.startsWith("~/") ? path.join(homedir(), p.slice(2)) : p)
