// Picking one from a list under a button (shadcn's popover): who a new chat is with (chat.tsx), and who signs a stop off
// or joins its loop (home.tsx), each person and agent with what they're doing now.
import { useState, type ReactElement, type ReactNode } from "react"
import { Check, ChevronDown, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ago } from "./base"
import { Face, type Actor } from "./turn"

export interface Option { id: string; name: string; detail?: string; aside?: string; group?: string; face?: ReactNode }

/** the list itself: found by typing when it has a field, walked with the arrows, picked with Enter or a press */
function Options({ options, value, query, onQuery, placeholder, onPick, empty = "Nothing matches", hook }: { options: Option[]; value?: string | null; query?: string; onQuery?: (q: string) => void; placeholder?: string; onPick: (o: Option) => void; empty?: string; hook?: string }) {
  const [at, setAt] = useState(() => Math.max(0, options.findIndex((o) => o.id === value)))
  const on = Math.min(at, Math.max(0, options.length - 1))
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (options.length) setAt((on + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length) }
    else if (e.key === "Enter" && options[on]) { e.preventDefault(); onPick(options[on]) }
  }
  return (
    <div className="flex min-h-0 flex-col gap-1 outline-none" tabIndex={onQuery ? undefined : 0} autoFocus={!onQuery} onKeyDown={keys}>
      {onQuery ? (
        <label className="flex h-8 flex-none items-center gap-2 rounded-lg bg-muted px-2.5 text-muted-foreground">
          <Search aria-hidden="true" className="size-3.5 flex-none" />
          <input autoFocus value={query ?? ""} onChange={(e) => { onQuery(e.target.value); setAt(0) }} placeholder={placeholder} aria-label={placeholder} className="min-w-0 flex-1 text-foreground outline-none" />
        </label>
      ) : null}
      <ul role="listbox" data-testid={hook ? `${hook}-list` : undefined} className="flex max-h-[min(22rem,50vh)] flex-col overflow-auto">
        {options.map((o, i) => (
          <li key={o.id} role="presentation">
            {o.group && o.group !== options[i - 1]?.group ? <div className="px-2 pt-2 pb-1 text-[11.5px] text-muted-foreground">{o.group}</div> : null}
            <button type="button" role="option" aria-selected={o.id === value} data-testid={hook ? `${hook}-item` : undefined} onClick={() => onPick(o)} onMouseEnter={() => setAt(i)}
              className={cn("flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", i === on && "bg-accent")}>
              {o.face}
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span className="truncate">{o.name}</span>
                {o.detail ? <span className="truncate text-[12px] text-muted-foreground">{o.detail}</span> : null}
              </span>
              {o.aside ? <span className="flex-none text-[12px] text-muted-foreground">{o.aside}</span> : null}
              {o.id === value ? <Check aria-hidden="true" className="size-3.5 flex-none text-muted-foreground" /> : null}
            </button>
          </li>
        ))}
        {options.length ? null : <li className="px-2 py-3 text-center text-[12.5px] text-muted-foreground">{empty}</li>}
      </ul>
    </div>
  )
}

/** who a new chat is with: the one picked on a small button, the rest under it */
export function AgentPicker({ agents, value, onChange, searchable = false }: { agents: { id: string; name: string; desc?: string }[]; value: string; onChange: (id: string) => void; searchable?: boolean }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const now = agents.find((a) => a.id === value) ?? agents[0]
  const listed = agents.filter((a) => !q.trim() || `${a.name} ${a.desc ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQ("") }}>
      <PopoverTrigger render={<button type="button" aria-label={`Chat with ${now?.name ?? ""}: change`} className="inline-flex h-7 max-w-[14rem] cursor-pointer items-center gap-1.5 rounded-full bg-muted pr-2 pl-2.5 text-[12.5px] font-medium text-foreground hover:bg-[color-mix(in_srgb,var(--ink)_10%,transparent)]" />}>
        <span className="truncate">{now?.name}</span><ChevronDown aria-hidden="true" className="size-3 flex-none text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 gap-0 rounded-xl p-1 text-[13.5px]">
        <Options hook="agent-pick" options={listed.map((a) => ({ id: a.id, name: a.name, detail: a.desc }))} value={value} query={q} onQuery={searchable ? setQ : undefined} placeholder="Find an agent" onPick={(o) => { setOpen(false); setQ(""); if (o.id !== value) onChange(o.id) }} />
      </PopoverContent>
    </Popover>
  )
}

/** someone a stop or a loop can name, with what they're doing now */
export interface Party { actor: Actor & { id: string }; detail?: string; status?: "working" | "idle"; task?: string; since?: number | string }
/** since when, from a time in ms or seconds or a written date; nothing when it can't be read */
const since = (t?: number | string) => { const ms = typeof t === "string" ? Date.parse(t) : t && t < 1e12 ? t * 1000 : t; return ms && Number.isFinite(ms) ? ` ${ago(ms)}` : "" }
/** the party picker, open over `anchor` from the moment it's drawn; closing it without a pick calls `onClose` */
export function PartyPicker({ anchor, parties, value, query, onQuery, placeholder, onPick, onClose }: { anchor: ReactElement<Record<string, unknown>>; parties: Party[]; value?: string | null; query: string; onQuery: (q: string) => void; placeholder: string; onPick: (p: Party) => void; onClose: () => void }) {
  const q = query.trim().toLowerCase()
  const listed = parties.filter((p) => !q || `${p.actor.name} ${p.detail ?? ""} ${p.task ?? ""}`.toLowerCase().includes(q))
  // agents first, then people, each under its heading
  const order = [...listed.filter((p) => p.actor.kind === "agent"), ...listed.filter((p) => p.actor.kind === "person")]
  return (
    <Popover open onOpenChange={(v) => { if (!v) onClose() }}>
      <PopoverTrigger render={anchor} />
      <PopoverContent side="bottom" align="start" sideOffset={-32} className="w-[min(20rem,calc(100vw-1.5rem))] gap-0 rounded-xl p-1.5 text-[13.5px]">
        <Options hook="party" query={query} onQuery={onQuery} placeholder={placeholder} value={value} empty="No one by that name. An email address adds someone new."
          options={order.map((p) => ({
            id: p.actor.id, name: p.actor.name, group: p.actor.kind === "agent" ? "Agents" : "People", face: <Face actor={p.actor} size={22} />,
            detail: p.task ?? p.detail, aside: p.status === "working" ? `On a task${since(p.since)}` : p.status === "idle" ? "Idle" : undefined,
          }))}
          onPick={(o) => { const p = parties.find((x) => x.actor.id === o.id); if (p) onPick(p) }} />
      </PopoverContent>
    </Popover>
  )
}
