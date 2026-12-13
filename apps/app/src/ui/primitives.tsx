import Question from "~icons/solar/question-circle-linear"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/cn"
import type { Agent, Author, Status } from "@/model/types"
import { world } from "@/model/data"
import { agentState, type AgentState } from "@/model/rules"
import { useStore } from "@/store"
import { AgentHead } from "./Head"

export const STATUS_LABEL: Record<Status, string> = {
  planned: "Planned",
  making: "Making",
  posted: "Posted",
  seen: "Seen",
  done: "Done",
}

/** Linear-style status glyphs: the shape carries the state as well as the hue, so it reads without colour. */
export function StatusGlyph({ status, size = 14 }: { status: Status; size?: number }) {
  const c = `var(--st-${status})`
  const r = 5.25
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" role="img" aria-label={STATUS_LABEL[status]}>
      {status === "planned" && <circle cx="7" cy="7" r={r} stroke={c} strokeWidth="1.5" strokeDasharray="2.2 2" />}
      {status === "making" && (
        <>
          <circle cx="7" cy="7" r={r} stroke={c} strokeWidth="1.5" />
          <path d="M7 3.75 A3.25 3.25 0 0 1 7 10.25 Z" fill={c} />
        </>
      )}
      {status === "posted" && (
        <>
          <circle cx="7" cy="7" r={r} stroke={c} strokeWidth="1.5" />
          <circle cx="7" cy="7" r="2.25" fill={c} />
        </>
      )}
      {status === "seen" && (
        <>
          <circle cx="7" cy="7" r={r} stroke={c} strokeWidth="1.5" />
          <path d="M7 3.75 A3.25 3.25 0 1 1 3.75 7 L7 7 Z" fill={c} />
        </>
      )}
      {status === "done" && (
        <>
          <circle cx="7" cy="7" r="6" fill={c} />
          <path d="M4.4 7.2 6.2 9 9.6 5.4" stroke="var(--ground)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}

export const hueVar = (hue: number) => `var(--a${hue % 8})`

export const AGENT_STATE_LABEL: Record<AgentState, string> = { working: "Working", waiting: "Waiting on you", idle: "Idle" }

/** An agent wherever it shows (a feed's bubble, a thread, a card, a chat's row, the @ menu): its head (ui/Head.tsx,
 *  A8; Shane 11-14: "you will also have to solve these kinds of things in feed"), which says who by its animal and tone
 *  and what it's doing by how it moves. Agents are heads and items' status glyphs are circles: the two never read alike. */
export function AgentMark({ agent, size = 14, state: own }: { agent: Agent; size?: number; /** a session's own state (rules.ts sessionState) in place of the agent's across the workspace */ state?: AgentState }) {
  const { items } = useStore()
  const state = own ?? agentState(world, items, agent.id)
  return <AgentHead agent={agent} size={size} state={own ? state : undefined} live label={AGENT_STATE_LABEL[state]} />
}

export function authorInfo(a: Author): { name: string; color: string; agent?: Agent } {
  if (a.kind === "person") return { name: a.name, color: "var(--person)" }
  const agent = world.agents.find((x) => x.id === a.agent)
  return { name: agent?.name ?? "Agent", color: agent ? hueVar(agent.hue) : "var(--ink-3)", agent }
}

/** A round avatar: a person's initial on ink; an agent's own head, the one it has everywhere (Shane 11-14: "too many
 *  inconsistencies where avatars look different"), or its initial on a neutral chip when it's no longer here. */
export function Avatar({ author, size = 20 }: { author: Author; size?: number }) {
  const { name, color, agent } = authorInfo(author)
  if (agent) return <AgentMark agent={agent} size={size} />
  return (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-full font-medium"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.48,
        color: author.kind === "person" ? "var(--ground)" : color,
        // an agent sits on a neutral chip: a tint of its hue would be a darker shade of it
        background: author.kind === "person" ? color : "var(--selected)",
      }}
    >
      {name[0]}
    </span>
  )
}

import { Tip } from "./tip"
export { Tip }

/** A "?" at the end of a menu row: what the row does, in a tooltip, instead of a line of hint text under it in the menu
 *  (Shane 11-09: "remove the hint text from the context menus of all kinds and just make it a tooltip ? icon"). A click
 *  on it is only a look: it doesn't pick the row. */
export function HelpTip({ label, testid }: { label: string; testid?: string }) {
  return (
    <Tip label={<span className="block max-w-60 leading-4">{label}</span>} side="right">
      <span
        role="img"
        aria-label={label}
        data-testid={testid}
        onClick={(e) => (e.stopPropagation(), e.preventDefault())}
        className="ml-auto grid size-4 shrink-0 place-items-center rounded-full text-ink-4 transition-colors duration-150 hover:text-ink-2"
      >
        <Question className="size-3.5" />
      </span>
    </Tip>
  )
}

type IconButtonProps = ComponentProps<"button"> & { label: string; active?: boolean; kbd?: string; why?: string; kit?: boolean }

/** The one icon button: 28px, ink-3 at rest, ink on hover, accent when it is the active tool. Disabled with a `why`,
 *  it stays hoverable so its tooltip can say why it can't act. `kit`: the kit's key instead (a dark keycap, heard going
 *  down and coming up: src/hardware), for a transport's Play. */
export function IconButton({ label, active, kbd, why, kit, className, children, disabled, onClick, ...rest }: IconButtonProps) {
  const off = disabled && !!why
  return (
    <Tip
      label={
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2">
            {label}
            {kbd && <Kbd>{kbd}</Kbd>}
          </span>
          {off && <span className="text-ink-4">{why}</span>}
        </span>
      }
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled && !off}
        aria-disabled={off || undefined}
        onClick={off ? undefined : onClick}
        data-kit={kit ? "key" : undefined}
        className={cn(
          "grid size-7 place-items-center rounded-md disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4",
          kit ? "kit-cap" : "text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink",
          active && "bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent",
          off && "cursor-default opacity-40 hover:bg-transparent hover:text-ink-3",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tip>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-line-strong px-1 font-mono text-2xs leading-4 text-ink-3">{children}</kbd>
  )
}

/** A segmented control: the kit's selector (src/hardware/Selector.tsx), the agent's pick marked; the person may switch
 *  (templates are helpers, not forced). */
import { Selector as Segmented } from "@/hardware/Selector"
export { Segmented }

/** Every header's tabs, one look (Shane 11-14: "make sure all header tabs match and look the same"): the kit's selector,
 *  sunk keys in a well, without the chosen key's lamp. A page's sit in the middle column of a three-column header (the
 *  name on the left, the page's own things on the right), so a narrow window truncates the name instead of drawing the
 *  tabs over it; a panel's (the item's rail, the composition panel) start at its left, `align="start"`. */
export function HeaderTabs<T extends string>({ align = "center", ...props }: Omit<Parameters<typeof Segmented<T>>[0], "lamp"> & { align?: "center" | "start" }) {
  return (
    <div className={cn("min-w-0", align === "center" ? "justify-self-center" : "flex-none")} data-header-tabs>
      <Segmented<T> {...props} />
    </div>
  )
}

export function Button({ className, variant = "quiet", ...rest }: ComponentProps<"button"> & { variant?: "primary" | "quiet" }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5",
        // the primary is a keycap (index.css); one that can't be pressed goes flat
        variant === "primary" ? "keycap disabled:opacity-100" : "border border-line-strong text-ink-2 hover:bg-hover hover:text-ink",
        className,
      )}
      // the keycap is heard going down and coming up (src/hardware); a quiet button stays quiet
      data-kit={variant === "primary" ? "primary" : undefined}
      {...rest}
    />
  )
}
