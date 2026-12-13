// What a chat runs on, picked in one menu (raea docs/agents.feature A1c, Shane 11-12): the AIs connected on this computer at
// the top, each a group of its models, then the person's agents below them, and a search over both. An AI that isn't
// signed in isn't offered here; Settings → Plugins connects one. New chat and Settings → Agents' Primary both use it.
import { Popover } from "radix-ui"
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import Bolt from "~icons/solar/bolt-linear"
import Check from "~icons/solar/check-read-linear"
import Down from "~icons/solar/alt-arrow-down-linear"
import Search from "~icons/solar/magnifer-linear"
import { cn } from "@/lib/cn"
import { agentsIn } from "@/model/agents"
import type { Agent } from "@/model/types"
import { Brand, hasBrand } from "@/onboarding/brands"
import { findAIs } from "@/plugins/data"
import { menu } from "@/shell/rows"
import { AgentMark, HelpTip } from "@/ui/primitives"
import { modelsFor, type Models } from "./models"
import { chatMember, providerNamed, PROVIDERS } from "./provider"
import { osWords } from "@/lib/machine"

/** A pick: a provider's id (with one of its models, or its own default) or one of the person's agents' ids. */
export interface Pick {
  on?: string
  model?: string
}

/** The providers signed in on this computer, asked once a page load (each is started to ask: acp/probe.ts). Null while
 *  asking; every provider when the host can't say (the web build), so the menu is never empty for want of an answer. */
export function useConnected(asking: boolean): string[] | null {
  const [ids, setIds] = useState<string[] | null>(null)
  useEffect(() => {
    if (!asking || ids) return
    let live = true
    void findAIs().then(
      (found) => live && setIds(PROVIDERS.filter((p) => found.some((f) => f.id === p.id && f.probe?.state === "ready")).map((p) => p.id)),
      () => live && setIds(PROVIDERS.map((p) => p.id)),
    )
    return () => void (live = false)
  }, [asking, ids])
  return ids
}

/** Each provider's models, as they come in (models.ts asks each once a page load). */
function useModelsOf(ids: string[]): Record<string, Models | null> {
  const [m, setM] = useState<Record<string, Models | null>>({})
  const key = ids.join(" ")
  useEffect(() => {
    let live = true
    for (const id of key ? key.split(" ") : []) void modelsFor(id).then((v) => live && setM((x) => ({ ...x, [id]: v ?? null })))
    return () => void (live = false)
  }, [key])
  return m
}

/** A provider's own mark (its logo), or a bolt for one raea has no logo for. */
export function ProviderMark({ id }: { id?: string }) {
  return id && hasBrand(id) ? <Brand id={id} className="size-3.5 shrink-0" /> : <Bolt className="size-3.5 shrink-0" />
}

interface Row {
  key: string
  pick: Pick
  testid: string
  /** what the search reads */
  words: string
}

export function RunsOn({ workspace, pick, onPick, testid = "new-chat-on", align = "start" }: { workspace: string; pick: Pick; onPick: (p: Pick) => void; testid?: string; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const member = chatMember(workspace, pick.on)
  // nothing picked yet (no default, chat/provider.ts): the trigger asks for one
  const agent = member && !member.provider ? member : undefined
  // the trigger names the model as soon as it's known, without opening the menu
  const shownIds = useMemo(() => (member?.provider ? [member.provider] : []), [member?.provider])
  const connected = useConnected(open)
  const ids = useMemo(() => (connected ? connected : shownIds), [connected, shownIds])
  const models = useModelsOf(useMemo(() => [...new Set([...shownIds, ...ids])], [shownIds, ids]))
  const agents = agentsIn(workspace)
  const own = member?.provider ? models[member.provider] : undefined
  const model = own?.options.find((o) => o.value === (pick.model && own.options.some((x) => x.value === pick.model) ? pick.model : own.current))

  const words = q.trim().toLowerCase()
  const hit = (s: string) => !words || words.split(/\s+/).every((w) => s.toLowerCase().includes(w))
  // New chat's model rows keep their own ids (new-chat-model-<value>); another picker's are under its own
  const modelIds = testid === "new-chat-on" ? "new-chat-model" : `${testid}-model`
  const groups = ids.map((id) => {
    const p = providerNamed(id)
    const m = models[id]
    const rows: (Row & { name: string; description?: string; help?: string; on: boolean })[] = m?.options.length
      ? m.options.map((o) => ({ key: `${id}:${o.value}`, pick: { on: id, model: o.value }, testid: `${modelIds}-${o.value}`, help: `${modelIds}-help-${o.value}`, words: `${p.name} ${o.name} ${o.value}`, name: o.name, description: o.description, on: !agent && member?.provider === id && model?.value === o.value }))
      : [{ key: id, pick: { on: id }, testid: `${testid}-${id}`, words: p.name, name: m === undefined ? `${p.name} (finding its models…)` : p.name, on: !agent && member?.provider === id }]
    return { id, name: p.name, rows: rows.filter((r) => hit(r.words)) }
  })
  const agentRows = agents.map((a) => ({ key: a.id, pick: { on: a.id }, testid: `${testid}-${a.id}`, words: `${a.name} ${a.role} ${a.launch?.registry ?? ""}`, agent: a })).filter((r) => hit(r.words))
  const flat: Row[] = [...groups.flatMap((g) => g.rows), ...agentRows]
  const at = Math.min(active, Math.max(0, flat.length - 1))

  const choose = (r: Row) => {
    onPick(r.pick)
    setOpen(false)
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const next = (at + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % Math.max(1, flat.length)
      setActive(next)
      list.current?.querySelector(`[data-row="${next}"]`)?.scrollIntoView({ block: "nearest" })
    } else if (e.key === "Enter" && flat[at]) {
      e.preventDefault()
      choose(flat[at])
    }
  }
  let n = -1
  const rowClass = (i: number) => cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-ink-2 outline-none", i === at && "bg-hover text-ink")

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        setQ("")
        setActive(0)
      }}
    >
      <Popover.Trigger
        className="flex h-7 max-w-64 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap text-ink-3 outline-none hover:bg-hover hover:text-ink data-[state=open]:bg-hover"
        data-testid={testid}
        data-on={agent ? agent.id : member?.provider}
        data-model={agent ? agent.launch?.model : model?.value}
      >
        {agent ? <AgentMark agent={agent} size={14} /> : <ProviderMark id={member?.provider} />}
        <span className="truncate">{agent ? agent.name : !member ? "Pick an AI" : model ? `${member.name} · ${model.name}` : member.name}</span>
        <Down className="size-3 shrink-0" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={4} collisionPadding={12} className={cn(menu, "flex max-h-[min(480px,var(--radix-popover-content-available-height))] w-80 flex-col p-0")} data-testid={`${testid}-menu`}>
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2.5">
            <Search className="size-3.5 shrink-0 text-ink-4" />
            <input
              autoFocus
              value={q}
              onChange={(e) => (setQ(e.target.value), setActive(0))}
              onKeyDown={keys}
              placeholder="Search models and agents"
              aria-label="Search models and agents"
              className="h-full min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-4"
              data-testid={`${testid}-search`}
            />
          </div>
          <div ref={list} role="listbox" aria-label="Runs on" className="min-h-0 flex-1 overflow-y-auto p-1">
            {connected === null && <p className="px-2 py-1.5 text-2xs text-ink-4">Checking which AIs are signed in…</p>}
            {groups.map(
              (g) =>
                g.rows.length > 0 && (
                  <div key={g.id} role="group" aria-label={g.name} data-testid={`${testid}-group-${g.id}`}>
                    <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 text-2xs text-ink-4">
                      <ProviderMark id={g.id} />
                      {g.name}
                    </div>
                    {g.rows.map((r) => {
                      const i = ++n
                      return (
                        <button key={r.key} type="button" role="option" aria-selected={r.on} data-row={i} className={rowClass(i)} onMouseMove={() => setActive(i)} onClick={() => choose(r)} data-testid={r.testid}>
                          <span className="min-w-0 flex-1 truncate">{r.name}</span>
                          {r.description && <HelpTip label={r.description} testid={r.help} />}
                          {r.on && <Check className="size-3.5 shrink-0 text-ink-3" />}
                        </button>
                      )
                    })}
                  </div>
                ),
            )}
            {connected?.length === 0 && !words && <p className="px-2 py-1.5 text-2xs text-ink-4">No AI is signed in on {osWords("this Mac")} yet.</p>}
            {agentRows.length > 0 && (
              <div role="group" aria-label="Agents" data-testid={`${testid}-agents`}>
                <div className="mt-1 border-t border-line px-2 pt-2 pb-1 text-2xs text-ink-4">Agents</div>
                {agentRows.map((r) => {
                  const i = ++n
                  return (
                    <button key={r.key} type="button" role="option" aria-selected={agent?.id === r.agent.id} data-row={i} className={rowClass(i)} onMouseMove={() => setActive(i)} onClick={() => choose(r)} data-testid={r.testid}>
                      <AgentMark agent={r.agent} size={14} />
                      <span className="min-w-0 flex-1 truncate">{r.agent.name}</span>
                      <span className="max-w-32 truncate text-2xs text-ink-4">{runsOnLine(r.agent)}</span>
                      {agent?.id === r.agent.id && <Check className="size-3.5 shrink-0 text-ink-3" />}
                    </button>
                  )
                })}
              </div>
            )}
            {words && flat.length === 0 && <p className="px-2 py-1.5 text-2xs text-ink-4">Nothing matches “{q.trim()}”.</p>}
          </div>
          <a href="#/connections" onClick={() => setOpen(false)} className="flex h-8 shrink-0 items-center border-t border-line px-3 text-2xs text-ink-4 hover:text-ink-2" data-testid={`${testid}-manage`}>
            Sign in to another AI
          </a>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** What an agent runs on, in a few words: its provider and model. */
export const runsOnLine = (a: Agent) => {
  const l = a.launch
  if (!l) return ""
  const p = l.registry ? providerNamed(l.registry).name : l.command
  return l.model ? `${p} · ${l.model.replace(/^.*\//, "")}` : p
}
