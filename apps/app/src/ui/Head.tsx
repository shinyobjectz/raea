// An agent's look (raea docs/agents.feature A8, Shane 11-14: "material swatches with grokbot eyes"): whatever its look
// names in the avatar SDK (src/avatars, docs/avatars.md), drawn by that collection's type, looking at the pointer and
// showing what its agent is doing. raea's own is an object: a shape rendered in a material, with eyes drawn over it
// (avatars/objects). 16 px in the sidebar's rows, where a row's icon goes, flat in its material's colour with two dark
// eyes; from 25 px the rendered object, its light and eyes showing its state: a chat's pane, Settings and onboarding.
// `icon` is for types that draw a flat look and a lit one (a head: icon={false} asks for the lit one).
import { useRef } from "react"
import { sessionState as acpState } from "@/acp/session"
import { resolve, useAvatars, type HeadState, type Look } from "@/avatars"
import { world } from "@/model/data"
import { emojiOfLook, lookOf, providerOfAgent } from "@/model/looks"
import { AgentFace } from "./AgentFace"
import { agentState } from "@/model/rules"
import type { Agent } from "@/model/types"
import { useSettings } from "@/settings/store"
import { useStore } from "@/store"
import { primaryOf } from "@/chat/provider"

export type { HeadState }

export interface HeadProps {
  look: Look
  size: number
  state?: HeadState
  /** looks at the pointer (else it glances about on its own) */
  follow?: boolean
  /** someone is writing to it: its eyes on the box */
  listen?: boolean
  /** holds still but for blinks (a message's avatar) */
  still?: boolean
  /** an agent's own state: its first seconds working read as thinking, and it shows done for a moment after */
  live?: boolean
  /** drawn in the app's own flat look, solid in its tone with more drawn the larger it is (FaceProps.icon): at every
   *  size, unless a place asks for the lit face (Shane 11-14: one look for an agent everywhere, solid not lines) */
  icon?: boolean
  label?: string
  className?: string
}

export function Head({ look, size, state = "idle", follow = true, listen = false, still = false, live = false, icon = true, label, className }: HeadProps) {
  useAvatars() // drawn again when collections arrive (a plugin's, the workspace's)
  const r = resolve(look)
  const box = useRef<HTMLSpanElement>(null)
  const Face = r.type.Face
  return (
    <span
      ref={box}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={className}
      // its box never clips it: a jump, a turned ear and what it's doing beside it (thinking's dots) draw past the box
      style={{ display: "inline-block", flexShrink: 0, width: size, height: size, overflow: "visible", position: "relative" }}
      data-collection={r.collection.id}
      data-avatar={r.avatar.id}
      data-tone={r.tone?.id}
      data-state={state}
      data-missing={r.missing || undefined}
      data-icon={icon || undefined}
    >
      <Face key={`${r.collection.id}/${r.avatar.id}/${icon ? "icon" : "full"}`} def={r.avatar.def} tone={r.tone} size={size} state={state} follow={follow} listen={listen} still={still} live={live} icon={icon} box={() => box.current} />
    </span>
  )
}

/** What an agent is doing, as its head shows it: working, waiting on the person, needing its own login, or idle. */
export function headStateOf(agent: string, items: Parameters<typeof agentState>[1]): HeadState {
  const s = agentState(world, items, agent)
  if (s === "working") return "working"
  if (world.connections.some((c) => c.agent === agent && acpState(c.id)?.kind === "login")) return "needs"
  return s
}

/** What its state reads as in words (a tooltip, a chip, a screen reader). */
export const HEAD_STATE_LINE: Record<HeadState, string> = {
  idle: "Here when you need it",
  thinking: "Thinking",
  working: "Working",
  waiting: "Waiting for you",
  needs: "Needs you",
  done: "Done",
}

/** An agent's head, its look from the agent or settings (the primary's own when it's the primary) and its state live. */
/** (follow, listen, still and live were the drawn heads' motion; a face doesn't move, so they're taken and left) */
export function AgentHead({ agent, primary, size, state, label }: { agent: Agent; primary?: boolean; size: number; follow?: boolean; listen?: boolean; still?: boolean; state?: HeadState; live?: boolean; label?: string }) {
  const { items } = useStore()
  const { settings } = useSettings()
  // one face per agent wherever it's drawn: a poster that names itself (rules.ts posterAgent, an item's `by`) wears the
  // head of the workspace's agent of that name when there is one, not a stand-in's
  const face = agent.id.startsWith("by:") ? (world.agents.find((a) => a.name.toLowerCase() === agent.name.toLowerCase()) ?? agent) : agent
  const isPrimary = primary ?? face.id === (primaryOf(settings.workspace, settings) as { member?: Agent }).member?.id
  const look = lookOf(face, settings.looks, isPrimary)
  const now = state ?? headStateOf(agent.id, items)
  // its provider's icon, or the emoji it was given with that icon on its corner (ui/AgentFace.tsx, Shane 11-15)
  return <AgentFace emoji={emojiOfLook(look)} provider={providerOfAgent(face)} name={face.name} hue={face.hue} size={size} state={now} label={label ?? `${agent.name}: ${HEAD_STATE_LINE[now]}`} />
}
