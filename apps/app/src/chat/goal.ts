// /goal in a chat (Shane 11-14: "make sure i can use /goal command in chat thats vital for me"): a condition the
// person sets, which the chat's agent keeps working toward until it says it's met, as Claude Code's own /goal does
// with its Stop hook. raea's, so it works whatever the chat runs on (Kimi, Claude, ChatGPT, an agent of yours):
//   /goal CONDITION   sets it (replacing any), and the agent starts on it
//   /goal clear       clears it; /goal alone resumes a paused one
// Each time the agent's turn ends with the goal open, raea asks it to check the goal against what it has actually
// done (goalCheck): a reply with a line starting "GOAL MET:" closes it; anything else is more work, and the next stop
// asks again. Stop pauses it (the person stopped it), as does a session that closes or MAX_CHECKS checks.
// GoalKeeper.tsx runs this for every open chat, on screen or not; WorkStrip.tsx shows it over the composer.
import type { AgentCommand } from "@/acp/protocol"
import type { Goal } from "@/settings/store"

export type { Goal }

/** raea's own commands in a chat's composer, first under /, over an agent's of the same name (Claude Code has a
 *  /goal of its own; this one works on every agent, and shows over the composer). */
export const RAEA_COMMANDS: AgentCommand[] = [{ name: "goal", description: "Set a goal: keep working until the condition is met", input: { hint: "<condition> | clear" } }]

/** Past this many checks it pauses rather than spend without end; /goal resumes it. */
export const MAX_CHECKS = 40

/** The marker a prompt of raea's carries, so the chat draws it as a line of its own and not the person's words. */
export const GOAL_MARK = "[raea /goal]"

export type GoalCommand = { op: "set"; text: string } | { op: "clear" } | { op: "resume" }

/** What a composer's text asks of the goal, or null when it isn't /goal. */
export function goalCommand(text: string): GoalCommand | null {
  const m = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim())
  if (!m) return null
  const rest = (m[1] ?? "").trim()
  if (!rest) return { op: "resume" }
  if (/^(clear|off|stop|none)$/i.test(rest)) return { op: "clear" }
  return { op: "set", text: rest }
}

export const newGoal = (text: string, now = new Date().toISOString()): Goal => ({ text, set: now, checks: 0 })

/** The first turn of a goal: what it is and how it ends. */
export const goalStart = (g: Goal) =>
  `${GOAL_MARK} The person set a goal for this chat: ${g.text}\n\nWork toward it now; when it takes more than one step, plan the steps in the project's plan first. Each time you stop, raea asks you to check the goal, and keeps you going until you reply with a line that starts "GOAL MET:" and how you checked.`

/** The turn raea sends each time the agent stops with the goal open. */
export const goalCheck = (g: Goal) =>
  `${GOAL_MARK} Check ${g.checks} of the goal: ${g.text}\n\nBefore you stop, check it against what you've actually done and can show (a passing run, a file, a posted item), not what you meant to do. If it is met, reply with a line that starts "GOAL MET:" and how you checked. If it isn't, keep working toward it now.`

/** Whether a reply says the goal is met: its "GOAL MET:" line's words, else null. */
export function metIn(reply: string): string | null {
  const m = /^\s*\**GOAL MET\**:?\**\s*(.*)$/im.exec(reply)
  return m ? m[1].trim() || "met" : null
}

/** What a turn of raea's goal says, drawn small in the chat: set, or which check. */
export function goalLine(text: string): string | null {
  if (!text.startsWith(GOAL_MARK)) return null
  const check = /^\[raea \/goal\] Check (\d+) of the goal: ([^\n]*)/.exec(text)
  if (check) return `Checking the goal (${check[1]}): ${check[2]}`
  const set = /^\[raea \/goal\] The person set a goal for this chat: ([^\n]*)/.exec(text)
  return set ? `Goal set: ${set[1]}` : "Goal"
}

/** What the keeper does when a chat's turn ends with this goal: nothing, close it, pause it, or ask for a check. */
export function nextStep(g: Goal | undefined, o: { reply: string; stopped: boolean; closed?: string }): { goal: Goal; ask?: string } | null {
  if (!g || g.met || g.paused) return null
  const now = new Date().toISOString()
  const met = metIn(o.reply)
  if (met) return { goal: { ...g, met: now, how: met } }
  if (o.stopped) return { goal: { ...g, paused: now, why: "You stopped it" } }
  if (o.closed) return { goal: { ...g, paused: now, why: `Its session stopped: ${o.closed}` } }
  if (g.checks >= MAX_CHECKS) return { goal: { ...g, paused: now, why: `Checked ${g.checks} times without it being met` } }
  const goal = { ...g, checks: g.checks + 1 }
  return { goal, ask: goalCheck(goal) }
}
