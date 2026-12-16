// The Inbox as ReUI's Timeline, in ReUI's own look (12-04, Shane: "fully embody for both pages the reui component
// library"): each band (Waiting on you, Working now, Since you looked, a Timeline a day) is c-timeline-6, the activity
// feed. An entry's indicator is a round icon that says what it is:
//   you       waiting on you: filled, ringed while it's unseen; a ring-less muted one once seen
//   live      working: a spinner, ringed
//   done      answered, past: a muted check
//   ok / bad  delivered: a filled check; stopped or failed: a red cross
//   session   work outside raea: a terminal
// then its title and its state as a Badge (TimelineHeader), and under it what it asks as a Frame (a stop) or one line of
// who and what (a row). Older ones fade (aged past 18 h, old past three days). inbox.js builds the model and listens:
//   draw(el, model)   draws it, at once (the page reads the result in the same turn)
//   unmount(el)
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { Check, ChevronRight, Eye, MoreHorizontal, SquareTerminal, X } from "lucide-react"
import { cn } from "cn"
import { Timeline, TimelineContent, TimelineHeader, TimelineIndicator, TimelineItem, TimelineSeparator, TimelineTitle } from "@/components/reui/timeline"
import { Badge } from "@/components/reui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { CardFrame, ClientLogo, Html, ago, toneOf, type CardModel, type RowModel } from "./parts"

export type Mark = "you" | "seen" | "live" | "done" | "ok" | "bad" | "session" | "session-you"
export interface Fold { label: string; open: boolean; earlier: { text: string; at: number }[] }
export interface Session { title: string; href: string; icon: string; said?: string; word: string; at?: number; hint: string }
export interface Entry {
  key: string; mark: Mark; age?: "" | "aged" | "old"
  id?: string; i?: number; selected?: boolean; hidden?: boolean; sx?: string
  /** the board's Inbox panel (boardfeed.js): the project an entry opens, and the round it was shown in */
  p?: string; r?: string
  more?: { open: boolean; label: string }
  card?: CardModel; row?: RowModel; session?: Session; fold?: Fold | null
}
export interface Band { count?: number; key: string; name: string; hidden: boolean; items?: Entry[]; days?: { name: string; items: Entry[] }[]; live?: Entry[]; end?: string; more?: { busy: boolean } | null }
export interface Model { bands: Band[] }

const ICON = "size-3.5"
const MARK: Record<Mark, { cls: string; icon: ReactNode }> = {
  you: { cls: "bg-primary text-primary-foreground ring-2 ring-primary/20", icon: <Eye className={ICON} /> },
  seen: { cls: "bg-muted text-foreground", icon: <Eye className={ICON} /> },
  live: { cls: "bg-muted text-muted-foreground ring-2 ring-primary/20", icon: <Spinner className={ICON} /> },
  done: { cls: "bg-muted text-muted-foreground", icon: <Check className={ICON} /> },
  ok: { cls: "bg-primary text-primary-foreground", icon: <Check className={ICON} /> },
  bad: { cls: "bg-destructive text-white", icon: <X className={ICON} /> },
  session: { cls: "bg-muted text-muted-foreground", icon: <SquareTerminal className={ICON} /> },
  "session-you": { cls: "bg-primary text-primary-foreground", icon: <SquareTerminal className={ICON} /> },
}
const AGE = { "": "", aged: "", old: "text-muted-foreground" }
const SESSION_TONE: Record<string, string> = { Working: "run", "Needs you": "you" }

/** an entry's title line: its name, its state as ReUI's badge, when */
function Head({ title, word, tone, at, live }: { title: string; word?: string; tone?: string; at?: number; live?: boolean }) {
  return (
    <TimelineHeader>
      <div className="flex min-w-0 items-center gap-2">
        <TimelineTitle className="ib-title min-w-0 line-clamp-2 text-sm font-semibold">{title}</TimelineTitle>
        {word ? <Badge variant={toneOf(tone)} size="sm" className="h-auto max-w-[45%] whitespace-normal">{live ? <Spinner className="size-2.5" /> : null}{word}</Badge> : null}
        {at ? <time className="ms-auto flex-none text-xs text-muted-foreground tabular-nums">{ago(at)}</time> : null}
      </div>
    </TimelineHeader>
  )
}

function FoldOf({ f }: { f: Fold }) {
  return (
    <>
      <Button type="button" variant="ghost" size="xs" className="ib-fold mt-2 -ms-2 gap-1 self-start text-muted-foreground" data-act="fold" aria-expanded={f.open}>
        <ChevronRight className={cn("transition-transform duration-200", f.open && "rotate-90")} />{f.label}
      </Button>
      {f.open ? (
        <ol className="ib-earlier mt-1 flex flex-col gap-1.5 border-s-2 ps-3 text-xs text-muted-foreground">
          {f.earlier.map((x, i) => <li key={i} className="flex gap-2.5"><span className="min-w-0 flex-1 truncate">{x.text}</span><time className="tabular-nums">{ago(x.at)}</time></li>)}
        </ol>
      ) : null}
    </>
  )
}

/** one entry, as c-timeline-6 lays one out: the indicator and the line down to the next, then the entry */
function Item({ e, last, step }: { e: Entry; last: boolean; step: number }) {
  const m = MARK[e.mark]
  const age = AGE[e.age ?? ""]
  return (
    <TimelineItem
      step={step}
      data-id={e.id}
      data-i={e.i}
      data-sx={e.sx}
      data-p={e.p}
      data-r={e.r}
      role={e.session ? undefined : "article"}
      aria-selected={e.session ? undefined : !!e.selected}
      className={cn(e.session ? "ib-x" : "ib-e", "group-data-[orientation=vertical]/timeline:ms-10", e.card ? "group-data-[orientation=vertical]/timeline:not-last:pb-4" : "group-data-[orientation=vertical]/timeline:not-last:pb-5", e.hidden && "opacity-45 hover:opacity-80")}
    >
      <TimelineIndicator className={cn("flex size-6 items-center justify-center border-none group-data-[orientation=vertical]/timeline:-left-7", m.cls, age)}>{m.icon}</TimelineIndicator>
      {last ? null : <TimelineSeparator className={cn("group-data-[orientation=vertical]/timeline:-left-7 group-data-[orientation=vertical]/timeline:h-[calc(100%-1.5rem-0.25rem)] group-data-[orientation=vertical]/timeline:translate-y-7", age)} />}
      {e.card ? (
        <div role="button" tabIndex={0} className={cn("ib-open min-w-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [[aria-selected=true]>&_[data-slot=frame]]:ring-2 [[aria-selected=true]>&_[data-slot=frame]]:ring-foreground/25", age)}>
          <TimelineContent className="text-foreground"><CardFrame c={e.card} /></TimelineContent>
        </div>
      ) : e.row ? (
        <>
          <div role="button" tabIndex={0} className={cn("ib-open ib-row -mx-2 min-w-0 cursor-pointer rounded-lg px-2 py-0.5 pe-9 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 [[aria-selected=true]>&]:bg-accent", age)}>
            <Head title={e.row.title} word={e.row.chip} tone={e.row.tone} at={e.row.at} live={e.row.tone === "run"} />
            <TimelineContent className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <ClientLogo client={e.row.client} className="size-4" />
              {e.row.who ? <Html html={e.row.who} /> : null}
              {e.row.word ? <span className="min-w-0 truncate">{e.row.word}</span> : null}
            </TimelineContent>
          </div>
          <Button type="button" variant="ghost" size="icon-xs" data-act="more" aria-label="More" className="ib-more absolute top-0 right-0 text-muted-foreground opacity-0 group-hover/timeline-item:opacity-100 focus-visible:opacity-100"><MoreHorizontal /></Button>
        </>
      ) : e.session ? (
        <a href={e.session.href} title={e.session.hint} className={cn("ib-row ib-sr -mx-2 block min-w-0 rounded-lg px-2 py-0.5 no-underline hover:bg-accent", age)}>
          <Head title={e.session.title} word={e.session.word} tone={SESSION_TONE[e.session.word] ?? "past"} at={e.session.at} live={e.session.word === "Working"} />
          <TimelineContent className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="flex size-4 flex-none items-center justify-center [&_svg]:size-3"><Html html={e.session.icon} /></span>
            {e.session.said ? <span className="min-w-0 truncate">{e.session.said}</span> : null}
          </TimelineContent>
        </a>
      ) : null}
      {e.more ? (
        <Button type="button" variant="ghost" size="sm" data-act="group" aria-expanded={e.more.open} className="mt-1 self-start text-muted-foreground">
          <ChevronRight className={cn(e.more.open && "rotate-90")} />{e.more.label}
        </Button>
      ) : null}
      {e.fold ? <FoldOf f={e.fold} /> : null}
    </TimelineItem>
  )
}

function List({ items, label }: { items: Entry[]; label: string }) {
  return (
    <Timeline className="ib-rail" role="feed" aria-label={label} value={0}>
      {items.map((e, n) => <Item key={e.key} e={e} last={n === items.length - 1} step={n + 1} />)}
    </Timeline>
  )
}

function BandOf({ b }: { b: Band }) {
  const n = b.count ?? (b.items?.length ?? 0) + (b.live?.length ?? 0)
  return (
    <section className="ib-band mb-10" data-band={b.key} hidden={b.hidden} aria-labelledby={b.name ? `ib-h-${b.key}` : undefined}>
      {b.name ? (
        <h2 className="mb-5 flex items-center gap-2.5 text-sm font-semibold" id={`ib-h-${b.key}`}>
          {b.name}
          {n ? <Badge variant="outline">{n}</Badge> : null}
        </h2>
      ) : null}
      {b.live?.length ? <div className="mb-6"><List items={b.live} label="Running now" /></div> : null}
      {b.items ? <List items={b.items} label={b.name} /> : null}
      {b.days?.map((d, i) => (
        <section key={d.name} className={cn("ib-day relative", i && "mt-8")} aria-label={d.name}>
          <div className="sticky top-0 z-2 mb-4 bg-background py-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{d.name}</div>
          <List items={d.items} label={d.name} />
        </section>
      ))}
      {b.more ? <p className="mt-6 ms-10"><Button type="button" variant="outline" size="sm" data-more="" disabled={b.more.busy}>{b.more.busy ? <Spinner /> : null}{b.more.busy ? "Loading" : "Load more"}</Button></p> : b.end ? <p className="ib-end mt-6 ms-10 text-xs text-muted-foreground">{b.end}</p> : null}
    </section>
  )
}

function Inbox({ m }: { m: Model }) {
  return <div className="ai-root ib-bands">{m.bands.map((b) => <BandOf key={b.key} b={b} />)}</div>
}

const roots = new WeakMap<Element, Root>()
export function draw(el: Element, m: Model) {
  let r = roots.get(el)
  if (!r) { r = createRoot(el); roots.set(el, r) }
  flushSync(() => r!.render(<Inbox m={m} />))
}
export function unmount(el: Element) {
  roots.get(el)?.unmount()
  roots.delete(el)
}
