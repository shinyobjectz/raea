// The Projects board as ReUI's Kanban, in ReUI's own look (12-04, Shane: "fully embody for both pages the reui
// component library"; c-kanban-1): four columns, To do, Working, Waiting and Done, each a Card with its count as an
// outline Badge; each project a Card with its state as a Badge, who it waits on and when; the stopped ones a
// Collapsible at the foot of To do; a dashed placeholder where a card is dragged. Moving a project is the decision
// (projects.js): only a card that waits on you moves, and only to Done (it's approved) or Working (it's sent back), so
// the board takes no move itself (Kanban's onMove): the page decides and reads the board again. projects.js builds
// the model and listens for clicks on .pj-card[data-id] and [data-new]:
//   draw(el, model, on)   draws it, at once
//   unmount(el)
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { ChevronRight, Plus, Users } from "lucide-react"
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
  pics?: string; line?: Line | null; who?: string; waits?: Waits | null
  steps: { n: number; passed: number; done: boolean; now: boolean }; chip?: string; when: string
}
export interface Column { id: Col; name: string; cards: ProjectCard[]; empty?: string; say?: string; add?: { hint: string } | null; stopped?: { open: boolean; cards: ProjectCard[] } | null }
export interface Model { columns: Column[] }
export interface On { drop(id: string, to: "done" | "working"): void; stopped(open: boolean): void }

type Variant = "info-light" | "secondary" | "warning-light" | "destructive-light" | "outline" | "success-light"
/** a project's state as c-kanban-1's priority badge, in ReUI's status colours; what it waits on you for says its step */
const STATE: Record<Line["kind"], [Variant, string]> = {
  working: ["info-light", "Working"], queued: ["secondary", "Queued"], needs_info: ["warning-light", "Needs a brief"],
  failed: ["destructive-light", "Failed"], stopped: ["outline", "Stopped"], needs_you: ["warning-light", ""], done: ["success-light", "Delivered"],
}
/** the badge's word, and the line under the title when it says more than the badge */
function stateOf(l?: Line | null): { variant: Variant; word: string; detail: string } | null {
  if (!l) return null
  const [variant, word] = STATE[l.kind]
  if (l.kind === "needs_you") return { variant, word: l.text || "Needs you", detail: "" }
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
      <CardContent className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="line-clamp-1 text-sm font-medium">{p.title}</span>
          {st ? (
            <Badge variant={st.variant} className="pointer-events-none h-5 shrink-0 rounded-sm px-1.5 text-xs">
              {p.line?.kind === "working" ? <Spinner className="size-2.5" /> : null}{st.word}
            </Badge>
          ) : null}
        </div>
        {st?.detail ? <p className="line-clamp-2 text-xs text-muted-foreground">{st.detail}</p> : null}
        {p.pics ? <Html html={p.pics} className="[&>.thumb]:flex [&>.thumb]:aspect-[16/10] [&>.thumb]:gap-0.5 [&>.thumb]:overflow-hidden [&>.thumb]:rounded-md [&>.thumb]:bg-muted [&_:is(video,img)]:pointer-events-none [&_:is(video,img)]:h-full [&_:is(video,img)]:min-w-0 [&_:is(video,img)]:flex-1 [&_:is(video,img)]:object-cover" /> : null}
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            {p.waits ? <WaitsOn w={p.waits} /> : p.who ? <Html html={p.who} /> : null}
            {p.chip ? <Html html={p.chip} /> : null}
          </span>
          {p.when ? <time className="text-[10px] whitespace-nowrap tabular-nums">{p.when}</time> : null}
        </div>
      </CardContent>
    </Card>
  )
}

/** a card that waits on you is a KanbanItem, the whole card its handle; the rest aren't sortable at all (a disabled
 *  sortable wraps its card in role=button aria-disabled, and the card reads as a dead control) */
function Item({ p }: { p: ProjectCard }) {
  return p.moves ? <KanbanItem value={p.id}><KanbanItemHandle><ProjectCardView p={p} /></KanbanItemHandle></KanbanItem> : <ProjectCardView p={p} />
}

function ColumnView({ c, on }: { c: Column; on: On }) {
  return (
    <KanbanColumn value={c.id} data-col={c.id} className={cn("pj-col min-h-0 min-w-0 snap-start", c.id === "you" && "max-md:-order-2", c.id === "working" && "max-md:-order-1")}>
      <Card className="h-full min-h-0 gap-0 pb-0">
        <CardHeader className="pj-col-head flex items-center justify-between pb-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold">{c.name}</span>
            <Badge variant="outline">{c.cards.length}</Badge>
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
            {c.cards.map((p) => <Item key={p.id} p={p} />)}
            {c.say ? <p className="mx-2 mt-40 text-center text-sm text-muted-foreground">{c.say}</p> : c.empty && !c.cards.length ? <p className="py-6 text-center text-sm text-muted-foreground">{c.empty}</p> : null}
            {c.stopped?.cards.length ? (
              <Collapsible open={c.stopped.open} onOpenChange={on.stopped} className="kb-stopped group/collapsible">
                <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="w-full justify-start gap-1.5 text-muted-foreground" />}>
                  <ChevronRight className="transition-transform duration-200 group-data-open/collapsible:rotate-90" />Stopped<Badge variant="outline" className="ms-auto">{c.stopped.cards.length}</Badge>
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-2.5 pt-2.5">
                  {c.stopped.cards.map((p) => <ProjectCardView key={p.id} p={p} />)}
                </CollapsibleContent>
              </Collapsible>
            ) : null}
          </KanbanColumnContent>
        </CardContent>
      </Card>
    </KanbanColumn>
  )
}

const noop = () => {}
function Board({ m, on }: { m: Model; on: On }) {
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
