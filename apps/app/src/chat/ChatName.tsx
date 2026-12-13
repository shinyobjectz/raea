// A chat's own name (Thread.title), changed from its row's menu in the sidebar and from its page's header. A chat had
// its own colour too (Thread.hue), which tinted its agent's head in that chat only; the head is now the agent's own in
// every chat (Shane 11-14: "i see too many inconsistencies where avatars look different"), so a kept hue is ignored.
import { useEffect, useRef, useState } from "react"
import Pen from "~icons/solar/pen-linear"
import { cn } from "@/lib/cn"
import type { Agent, Connection } from "@/model/types"
import type { AgentState } from "@/model/rules"
import { PLUGINS } from "@/plugins/catalog"
import { PluginMark } from "@/plugins/marks"
import { useSettings, type Thread } from "@/settings/store"
import { AgentLookButton } from "@/ui/LookPicker"
import { Tip } from "@/ui/primitives"
import { useModels } from "./models"
import { providerNamed } from "./provider"

/** Changes to a chat's thread: its name, kept as the person's, so no later naming replaces it. */
export function useChatThread(conn: Connection) {
  const { settings, setThread } = useSettings()
  const known = (t: Thread | undefined): Thread => t ?? { workspace: settings.workspace, agent: conn.agent, project: conn.project, created: new Date().toISOString() }
  return {
    thread: settings.threads?.[conn.id],
    rename: (title: string) => {
      const name = title.replace(/\s+/g, " ").trim().slice(0, 80)
      if (name) setThread(conn.id, (t) => ({ ...known(t), title: name, renamed: true }))
    },
  }
}

/** A name being typed in place: Enter keeps it, Escape or leaving it empty doesn't. */
export function NameInput({ initial, onDone, className, testid }: { initial: string; onDone: (name: string | null) => void; className?: string; testid?: string }) {
  // empty, with the name it has as the placeholder: typing replaces it whole (raea's window doesn't select a field's
  // text, so a field that started with the old name kept it in front of the new one)
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const keep = () => onDone(text.trim() && text.trim() !== initial ? text : null)
  return (
    <input
      ref={input}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={keep}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Enter") keep()
        if (e.key === "Escape") onDone(null)
      }}
      maxLength={80}
      placeholder={initial}
      spellCheck={false}
      aria-label="Chat name"
      className={cn("min-w-0 rounded-sm border border-line-strong bg-ground px-1 text-ink outline-none placeholder:text-ink-4", className)}
      data-testid={testid}
    />
  )
}

/** A chat's lead in its header: its agent's head where the colour swatch was (Shane 11-14, "shouldnt the avatars
 *  replace the color swatch in the chats?"), the same head it has everywhere, a click changing its look everywhere;
 *  the chat's name (a tap renames it); then what it runs on. `compact` (the chat beside a feed) keeps the provider to
 *  its logo, its name and model on the logo's tooltip, until the header has room. */
export function ChatLead({ conn, agent, state, title, registry, compact }: { conn: Connection; agent: Agent; /** this chat's own state (rules.ts sessionState) */ state?: AgentState; title: string; /** the ACP preset it runs on */ registry?: string; compact?: boolean }) {
  const { thread, rename } = useChatThread(conn)
  const [naming, setNaming] = useState(false)
  const plugin = registry ? PLUGINS.find((p) => p.how.kind === "acp" && p.how.preset === registry) : undefined
  const models = useModels(registry)
  const model = thread?.model ?? models?.current
  const modelName = models?.options.find((o) => o.value === model)?.name ?? model
  const providerName = registry ? (plugin?.name ?? providerNamed(registry).name) : undefined
  // the provider's name and model, said in words only where there's room for them beside the chat's name
  const roomy = compact ? "hidden @min-[560px]:inline" : undefined
  const runsOn = registry && (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-3" data-testid="chat-runs-on" data-provider={registry} data-model={model ?? ""}>
      {plugin && <PluginMark plugin={plugin} size="sm" />}
      <span className={roomy}>{providerName}</span>
      {modelName && <span className={cn("rounded-sm border border-line px-1.5 font-mono text-2xs leading-5 text-ink-3", roomy)}>{modelName}</span>}
    </span>
  )
  return (
    <span className="flex min-w-0 items-center gap-2" data-testid="chat-lead">
      <AgentLookButton agent={agent} state={state} testid="chat-look" />
      {naming ? (
        <NameInput initial={title} onDone={(n) => (n && rename(n), setNaming(false))} className="h-7 w-72 text-sm font-medium" testid="chat-name-input" />
      ) : (
        <button type="button" onClick={() => setNaming(true)} title="Rename" className="group/name flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left hover:bg-hover" data-testid="chat-name">
          <h1 className="truncate text-sm font-medium text-ink">{title}</h1>
          <Pen className="size-3 shrink-0 text-ink-4 opacity-0 transition-opacity duration-150 group-hover/name:opacity-100" />
        </button>
      )}
      {runsOn && (compact ? <Tip label={[providerName, modelName].filter(Boolean).join(" · ")}>{runsOn}</Tip> : runsOn)}
    </span>
  )
}
