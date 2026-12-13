// The person's chats and what happened in them (chat.tsx): the list by day with the pinned ones first, what ended while
// they were away, and the toast a chat leaves when it ends while they look at another.
import { useEffect, useRef, useState } from "react"
import { Archive, Check, CircleAlert, Hand, MoreHorizontal, Pencil, Pin, PinOff, X } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Head, Pill, Spin, Surface, ago } from "./base"

/* ---------- the chats, by day ---------- */

export interface Session { id: string; title: string; updatedAt: number; pinned?: boolean; status?: "streaming" | "error" | "ready"; unread?: boolean }
export interface SessionListProps {
  sessions: Session[]
  activeId?: string
  onSelect: (id: string) => void
  onRename?: (id: string, title: string) => void
  onPin?: (id: string, pinned: boolean) => void
  onArchive?: (id: string) => void
}

/** the heading a chat falls under, from when it last changed */
export function dayOf(at: number, now = Date.now()): string {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const days = Math.ceil((+start - at) / 86400000)
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days <= 7 ? "Previous 7 days" : days <= 30 ? "Previous 30 days" : "Earlier"
}

function Row({ s, active, p }: { s: Session; active: boolean; p: SessionListProps }) {
  const [naming, setNaming] = useState(false)
  const [menu, setMenu] = useState(false)
  // A menu that closes hands the focus back to its button, or to whatever had it before: the field opened from the menu
  // would lose it at once and take that for the person leaving. So leaving counts once the person has pressed or typed.
  const acted = useRef(false)
  useEffect(() => {
    if (!naming) return
    acted.current = false
    const act = () => { acted.current = true }
    document.addEventListener("pointerdown", act, true); document.addEventListener("keydown", act, true)
    return () => { document.removeEventListener("pointerdown", act, true); document.removeEventListener("keydown", act, true) }
  }, [naming])
  const commit = (v: string) => { setNaming(false); const t = v.trim(); if (t && t !== s.title) p.onRename?.(s.id, t) }
  const can = p.onRename || p.onPin || p.onArchive
  return (
    <li data-session-id={s.id} data-active={active || undefined} className={cn("group/s relative flex h-8 items-center rounded-lg text-[13.5px]", active ? "bg-accent" : "hover:bg-accent")}>
      {naming ? (
        <input autoFocus defaultValue={s.title} aria-label="The chat's name" maxLength={120} onFocus={(e) => e.target.select()} onBlur={(e) => { if (acted.current) commit(e.target.value); else e.target.focus() }}
          onKeyDown={(e) => { if (e.key === "Enter") commit(e.currentTarget.value); else if (e.key === "Escape") { e.stopPropagation(); setNaming(false) } }}
          className="mx-1 h-6 min-w-0 flex-1 rounded-md bg-card px-1.5 shadow-[0_0_0_1px_var(--ring)] outline-none" />
      ) : (
        <button type="button" aria-current={active ? "page" : undefined} onClick={() => p.onSelect(s.id)} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pr-1 pl-2.5 text-left">
          <span className={cn("min-w-0 flex-1 truncate", s.unread && "font-medium")}>{s.title}</span>
          {s.status === "streaming" ? <Spin className="flex-none text-muted-foreground" /> : s.status === "error" ? <CircleAlert aria-label="It failed" className="size-3.5 flex-none text-destructive" /> : s.unread ? <span aria-label="Waiting on you" className="size-1.5 flex-none rounded-full bg-[var(--accent)]" /> : null}
        </button>
      )}
      {can && !naming ? (
        <DropdownMenu open={menu} onOpenChange={setMenu}>
          <DropdownMenuTrigger render={<button type="button" aria-label={`More for ${s.title}`} className={cn("mr-1 inline-flex size-6 flex-none cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground focus-visible:opacity-100", menu ? "opacity-100" : "opacity-0 group-hover/s:opacity-100 [@media(hover:none)]:opacity-100")} />}><MoreHorizontal className="size-3.5" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-36">
            {p.onRename ? <DropdownMenuItem onClick={() => setNaming(true)}><Pencil />Rename</DropdownMenuItem> : null}
            {p.onPin ? <DropdownMenuItem onClick={() => p.onPin!(s.id, !s.pinned)}>{s.pinned ? <PinOff /> : <Pin />}{s.pinned ? "Unpin" : "Pin"}</DropdownMenuItem> : null}
            {p.onArchive ? <DropdownMenuItem onClick={() => p.onArchive!(s.id)}><Archive />Archive</DropdownMenuItem> : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}

export function SessionList(p: SessionListProps) {
  const newest = [...p.sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  const groups: [string, Session[]][] = []
  const pinned = newest.filter((s) => s.pinned)
  if (pinned.length) groups.push(["Pinned", pinned])
  for (const s of newest) {
    if (s.pinned) continue
    const day = dayOf(s.updatedAt)
    if (groups.at(-1)?.[0] === day) groups.at(-1)![1].push(s)
    else groups.push([day, [s]])
  }
  return (
    <nav aria-label="Chats" className="flex flex-col gap-0.5">
      {groups.map(([day, list]) => (
        <section key={day}>
          <h3 className="px-2.5 pt-3 pb-1 text-[11.5px] text-muted-foreground">{day}</h3>
          <ul className="flex flex-col gap-px">{list.map((s) => <Row key={s.id} s={s} active={s.id === p.activeId} p={p} />)}</ul>
        </section>
      ))}
    </nav>
  )
}

/* ---------- what ended, failed or came to need the person ---------- */

export interface ActivityEvent { id: string; kind: "completed" | "failed" | "approval"; title: string; summary?: string; source: { name: string }; at: number }
const MARK = {
  completed: <span className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600"><Check className="size-3" /></span>,
  failed: <span className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-red-500/12 text-red-600"><CircleAlert className="size-3" /></span>,
  approval: <span className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-amber-500/14 text-amber-600"><Hand className="size-3" /></span>,
}
const WORD = { completed: "ended", failed: "failed", approval: "needs you" }
export interface AwayDigestProps { events: ActivityEvent[]; title: string; maxRows?: number; onSelect: (e: ActivityEvent) => void; onDismiss?: () => void }
export function AwayDigest({ events, title, maxRows = 4, onSelect, onDismiss }: AwayDigestProps) {
  const [all, setAll] = useState(false)
  // what needs the person first, then what failed, then the rest, newest first in each
  const rank = { approval: 0, failed: 1, completed: 2 }
  const order = [...events].sort((a, b) => rank[a.kind] - rank[b.kind] || b.at - a.at)
  const shown = all ? order : order.slice(0, maxRows)
  return (
    <Surface className="flex flex-col gap-1.5 text-left">
      <Head title={title} aside={<>{events.length} {events.length === 1 ? "chat" : "chats"}{onDismiss ? <Pill kind="ghost" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}><X /></Pill> : null}</>} className="pl-1.5" />
      <ul className="flex flex-col">
        {shown.map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => onSelect(e)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-accent">
              {MARK[e.kind]}
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span className="flex min-w-0 items-baseline gap-2"><span className="truncate font-medium">{e.title}</span><span className="flex-none text-[12px] text-muted-foreground">{e.source.name} · {WORD[e.kind]}</span></span>
                {e.summary ? <span className="truncate text-[12.5px] text-muted-foreground">{e.summary}</span> : null}
              </span>
              <span className="flex-none text-[12px] text-muted-foreground tabular-nums">{ago(e.at)}</span>
            </button>
          </li>
        ))}
      </ul>
      {order.length > maxRows ? <button type="button" onClick={() => setAll(!all)} className="cursor-pointer self-start px-1.5 text-[12.5px] text-muted-foreground hover:text-foreground">{all ? "Show fewer" : `${order.length - maxRows} more`}</button> : null}
    </Surface>
  )
}

/* ---------- a chat ended while the person looked at another ---------- */

let waiting: ActivityEvent[] = []
let timer: ReturnType<typeof setTimeout> | undefined
/** A toast that opens the chat. Ones that end within a moment of each other are told as one. Needs sonner's
 *  <Toaster /> on the page. */
export function finishedToast(event: ActivityEvent, o: { onOpen: (events: readonly ActivityEvent[]) => void; duration?: number }) {
  waiting.push(event)
  clearTimeout(timer)
  timer = setTimeout(() => {
    const events = waiting
    waiting = []
    const one = events.length === 1 ? events[0] : null
    const failed = events.filter((e) => e.kind === "failed").length, need = events.filter((e) => e.kind === "approval").length
    const said = one ? `${one.title} ${one.kind === "approval" ? "needs you" : WORD[one.kind]}` : `${events.length} chats ended${need ? `, ${need} need you` : failed ? `, ${failed} failed` : ""}`
    toast(said, { description: one ? one.source.name : events.map((e) => e.title).slice(0, 3).join(", "), duration: o.duration ?? 8000, action: { label: "Open", onClick: () => o.onOpen(events) } })
  }, 400)
}
