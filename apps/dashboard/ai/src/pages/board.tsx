// Projects share one model, card and action target across overview and draggable Kanban.
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { ChevronRight, Columns3, List, Plus, Users } from "lucide-react"
import { cn } from "cn"
import { Kanban, KanbanBoard, KanbanColumn, KanbanColumnContent, KanbanItem, KanbanItemHandle, KanbanOverlay, type KanbanMoveEvent } from "@/components/reui/kanban"
import { Badge } from "@/components/reui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { Html } from "./parts"

export type Col = "todo" | "working" | "you" | "done"
export interface Line { kind: "working" | "queued" | "needs_info" | "failed" | "stopped" | "needs_you" | "done"; text: string }
export interface Waits { kind: "team" | "agent" | "you" | "person"; name?: string; hint: string; html?: string; letter?: string }
export interface ProjectCard {
  id: string; title: string; top?: boolean; selected?: boolean; moves: boolean
  group?: { open: boolean; label: string }; files?: number; pics?: string; line?: Line | null; who?: string; waits?: Waits | null
  steps: { n: number; passed: number; done: boolean; now: boolean }; chip?: string; when: string
}
export interface Column { count: number; id: Col; name: string; cards: ProjectCard[]; empty?: string; say?: string; add?: { hint: string } | null; stopped?: { count: number; open: boolean; cards: ProjectCard[] } | null }
export interface Model { more: boolean; testing: boolean; kanban: boolean; columns: Column[] }
export interface On { history(): void; layout(kanban: boolean): void; testing(test: boolean): void; group(id: string): void; drop(id: string, to: "done" | "working"): void; stopped(open: boolean): void }

type Variant = "info-light" | "secondary" | "destructive-light" | "outline" | "success-light"
/** a project's state as c-kanban-1's priority badge, in ReUI's status colours; what it waits on you for says its step */
const STATE: Record<Line["kind"], [Variant, string]> = {
  working: ["info-light", "Working"], queued: ["secondary", "Queued"], needs_info: ["secondary", "Needs a brief"],
  failed: ["destructive-light", "Failed"], stopped: ["outline", "Stopped"], needs_you: ["secondary", ""], done: ["success-light", "Delivered"],
}
/** the badge's word, and the line under the title when it says more than the badge */
function stateOf(l?: Line | null): { variant: Variant; word: string; detail: string } | null {
  if (!l) return null
  const [variant, word] = STATE[l.kind]
  if (l.kind === "needs_you") return { variant, word: l.text.split(": ")[0] || "Needs you", detail: l.text.split(": ").slice(1).join(": ") }
  const same = !l.text || l.text.replace(/…$/, "") === word || l.text === "Start it again" && l.kind === "stopped"
  return { variant, word, detail: same ? "" : l.text }
}

function WaitsOn({ w }: { w: Waits }) {
  return (
    <span className="flex min-w-0 items-center gap-1" title={w.hint}>
      <Avatar className="size-4">
        <AvatarFallback className={cn("text-[9px] font-medium", w.kind === "you" && "bg-primary text-primary-foreground")}>
          {w.kind === "team" ? <Users className="size-2.5" /> : w.html ? <Html html={w.html} /> : w.kind === "you" ? "Y" : w.letter}
        </AvatarFallback>
      </Avatar>
      <span className="line-clamp-1">{w.name ?? w.hint}</span>
    </span>
  )
}

function ProjectCardView({ p }: { p: ProjectCard }) {
  const st = stateOf(p.line)
  return (
    <Card data-id={p.id} tabIndex={0} aria-selected={!!p.selected} className={cn("pj-card cursor-pointer outline-none hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:ring-2 aria-selected:ring-foreground/40", p.top && "ring-primary/30")}>
      <CardContent className="pj-body">
        <div className="pj-description">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {st ? (
              <Badge variant={st.variant} size="sm" className="h-auto min-w-0 whitespace-normal">
                {p.line?.kind === "working" ? <Spinner className="size-2.5" /> : null}{st.word}
              </Badge>
            ) : null}
            {p.when ? <time className="ms-auto whitespace-nowrap tabular-nums">{p.when}</time> : null}
          </div>
          <h3 className="text-[15px] leading-snug font-semibold">{p.title}</h3>
          {st?.detail ? <p className="line-clamp-2 text-xs text-muted-foreground">{st.detail}</p> : null}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {p.waits ? <WaitsOn w={p.waits} /> : p.who ? <Html html={p.who} /> : null}
            {p.chip ? <Html html={p.chip} /> : null}
            {p.files ? <span>{p.files} {p.files === 1 ? "file" : "files"}</span> : null}
          </div>
        </div>
        {p.pics ? <div className="pj-preview"><Html html={p.pics} /></div> : null}
      </CardContent>
    </Card>
  )
}

/** a card that waits on you is a KanbanItem, the whole card its handle; the rest aren't sortable at all (a disabled
 *  sortable wraps its card in role=button aria-disabled, and the card reads as a dead control) */
function Item({ p, on, drag = false }: { p: ProjectCard; on: On; drag?: boolean }) {
  return <div className="pj-item min-w-0">
    {drag && p.moves ? <KanbanItem value={p.id}><KanbanItemHandle><ProjectCardView p={p} /></KanbanItemHandle></KanbanItem> : <ProjectCardView p={p} />}
    {p.group ? <Button type="button" variant="ghost" size="sm" className="mt-1 text-muted-foreground" aria-expanded={p.group.open} onClick={() => on.group(p.id)}>
      <ChevronRight className={cn(p.group.open && "rotate-90")} />{p.group.label}
    </Button> : null}
  </div>
}

function Stopped({ stopped, on }: { stopped: Column["stopped"]; on: On }) {
  return stopped ? (
    <Collapsible open={stopped.open} onOpenChange={on.stopped} className="kb-stopped group/collapsible">
      <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="gap-2 text-muted-foreground" />}>
        <ChevronRight className="transition-transform group-data-open/collapsible:rotate-90" />Stopped<Badge variant="outline">{stopped.count}</Badge>
      </CollapsibleTrigger>
      <CollapsibleContent className="pj-cards pt-2.5">
        {stopped.cards.map(p => <Item key={p.id} p={p} on={on} />)}
      </CollapsibleContent>
    </Collapsible>
  ) : null
}

function ColumnView({ c, on }: { c: Column; on: On }) {
  return (
    <KanbanColumn value={c.id} data-col={c.id} className={cn("pj-col min-h-0 min-w-0 snap-start", c.id === "you" && "max-md:-order-2", c.id === "working" && "max-md:-order-1")}>
      <Card className="h-full min-h-0 gap-0 pb-0">
        <CardHeader className="pj-col-head flex items-center justify-between pb-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold">{c.name}</span>
            <Badge variant="outline">{c.count}</Badge>
          </div>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-4">
          <KanbanColumnContent value={c.id} className="flex min-h-full flex-col gap-2.5 p-1">
            {c.add ? (
              <Button type="button" variant="outline" className="new-card h-auto w-full justify-start gap-2.5 border-dashed px-3 py-2.5 text-left whitespace-normal shadow-none dark:bg-transparent dark:hover:bg-accent" data-new="">
                <Plus />
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">New project</span>
                  {c.add.hint ? <span className="line-clamp-2 text-xs font-normal text-muted-foreground">{c.add.hint}</span> : null}
                </span>
              </Button>
            ) : null}
            {c.cards.map((p) => <Item key={p.id} p={p} on={on} drag />)}
            {c.say ? <p className="mx-2 mt-40 text-center text-sm text-muted-foreground">{c.say}</p> : c.empty && !c.cards.length ? <p className="py-6 text-center text-sm text-muted-foreground">{c.empty}</p> : null}
            <Stopped stopped={c.stopped} on={on} />
          </KanbanColumnContent>
        </CardContent>
      </Card>
    </KanbanColumn>
  )
}

const noop = () => {}
function Columns({ m, on }: { m: Model; on: On }) {
  const value = Object.fromEntries(m.columns.map((c) => [c.id, c.cards.filter((p) => p.moves)])) as Record<string, ProjectCard[]>
  const byId = new Map(m.columns.flatMap((c) => c.cards.map((p) => [p.id, p] as const)))
  // what a screen reader hears, in the board's words: the project's name and the column's, never an id
  const nameOf = (id: unknown) => `“${byId.get(String(id))?.title ?? "the project"}”`
  const colOf = (id: unknown) => m.columns.find((c) => c.id === id || c.cards.some((p) => p.id === id))?.name ?? "the board"
  const accessibility = {
    screenReaderInstructions: { draggable: "A project waiting on you moves: press Space or Enter to pick it up, the arrow keys to take it to Done (approve) or Working (send it back), Space or Enter to drop it, Escape to put it back." },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) => `Picked up ${nameOf(active.id)}`,
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) => (over ? `${nameOf(active.id)} is over ${colOf(over.id)}` : `${nameOf(active.id)} is over nothing`),
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) => (over ? `${nameOf(active.id)} dropped on ${colOf(over.id)}` : `${nameOf(active.id)} put back`),
      onDragCancel: ({ active }: { active: { id: unknown } }) => `${nameOf(active.id)} put back`,
    },
  }
  const move = (e: KanbanMoveEvent) => {
    if (e.activeContainer !== "you" || (e.overContainer !== "done" && e.overContainer !== "working")) return
    on.drop(String(e.event.active.id), e.overContainer)
  }
  return (
    <Kanban value={value} onValueChange={noop} getItemValue={(p) => p.id} onMove={move} accessibility={accessibility} className="ai-root h-full">
      <KanbanBoard className="grid h-full auto-rows-[minmax(0,1fr)] grid-cols-[repeat(4,minmax(240px,1fr))] gap-3 sm:grid-cols-[repeat(4,minmax(240px,1fr))] max-md:grid-cols-[repeat(4,82vw)]">
        {m.columns.map((c) => <ColumnView key={c.id} c={c} on={on} />)}
      </KanbanBoard>
      <KanbanOverlay className="rounded-xl border-2 border-dashed bg-muted/10" />
    </Kanban>
  )
}

function Board({ m, on }: { m: Model; on: On }) {
  const todo = m.columns.find(c => c.id === "todo")
  const order = ["you", "working", "todo", "done"]
  const sections = m.columns.filter(c => c.count).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  return <div className="ai-root pj-work">
    <div className="pj-controls">
      <div role="group" aria-label="Project type">
        {["Projects", "Tests"].map((label, i) => <Button key={label} variant="ghost" size="sm" aria-pressed={m.testing === !!i} onClick={() => { if (m.testing !== !!i) on.testing(!!i) }}>{label}</Button>)}
      </div>
      <div role="group" aria-label="Layout" className="ms-auto">
        <Button variant="ghost" size="icon-sm" aria-pressed={!m.kanban} title="Overview" aria-label="Overview" onClick={() => on.layout(false)}><List /></Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={m.kanban} title="Board" aria-label="Board" onClick={() => on.layout(true)}><Columns3 /></Button>
      </div>
      {todo?.add && !m.kanban ? <Button data-new="" size="sm"><Plus />{m.testing ? "New test" : "New project"}</Button> : null}
    </div>
    {m.kanban ? <div className="pj-lanes"><Columns m={m} on={on} /></div> :
      <div className="pj-overview">
        {sections.map(c => <section key={c.id} data-col={c.id}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">{c.name}<Badge variant="outline">{c.count}</Badge></h2>
          <div className="pj-cards">{c.cards.map(p => <Item p={p} key={p.id} on={on} />)}</div>
        </section>)}
        {!sections.length ? <p className="py-10 text-center text-sm text-muted-foreground">{!todo?.add ? "No matches" : m.testing ? "Start a private test to try a workflow here." : "No active projects on this board."}</p> : null}
        <Stopped stopped={todo?.stopped} on={on} />
        {m.more ? <Button variant="ghost" size="sm" className="mt-3 text-muted-foreground" onClick={on.history}>Load older projects</Button> : null}
      </div>}
  </div>
}

const roots = new WeakMap<Element, Root>()
export function draw(el: Element, m: Model, on: On) {
  let r = roots.get(el)
  if (!r) { r = createRoot(el); roots.set(el, r) }
  flushSync(() => r!.render(<Board m={m} on={on} />))
}
export function unmount(el: Element) {
  roots.get(el)?.unmount()
  roots.delete(el)
}
