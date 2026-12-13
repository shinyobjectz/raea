// What the Inbox and the Projects board draw their entries from, in ReUI's own look (12-04, Shane: "fully embody for
// both pages the reui component library"): an entry is ReUI's Frame (c-timeline-6, the activity feed) with Badges,
// shadcn's Avatar and Button inside. The pages (inbox.js, projects.js) still own what is shown and what a click does:
// an entry carries the hooks the page listens for (data-act, data-i, .fc-pic[data-scrub] for feedcard.js's
// scrubbing), so this only draws.
import { memo, type ReactNode } from "react"
import { Check, Copy, Link2, MessageCircle, MoreHorizontal } from "lucide-react"
import { cn } from "cn"
import { Badge } from "@/components/reui/badge"
import { Frame, FrameHeader, FramePanel } from "@/components/reui/frame"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

/** markup the page already makes (an agent's portrait, a workflow's icon, a picture's thumbnail), placed as it is */
export const Html = memo(function Html({ html, className }: { html: string; className?: string }) {
  return <span className={cn("contents", className)} dangerouslySetInnerHTML={{ __html: html }} />
}, (a, b) => a.html === b.html && a.className === b.className)

export const ago = (ms: number) => {
  const s = (Date.now() - ms) / 1000
  return s < 60 ? "now" : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`
}

export interface Client { name?: string; logo?: string | null }
/** a client's mark as ReUI's avatar (a site icon on white, in either scheme), its initial without one */
export function ClientLogo({ client, className }: { client?: Client | null; className?: string }) {
  if (!client?.name && !client?.logo) return null
  return (
    <Avatar title={client.name ?? ""} className={cn("size-5", className)}>
      {client.logo ? <AvatarImage src={client.logo} alt={client.name ?? ""} className="bg-white object-contain p-0.5" /> : null}
      <AvatarFallback className="text-[10px] font-medium">{(client.name || "·")[0].toUpperCase()}</AvatarFallback>
    </Avatar>
  )
}

/* ---------- pictures ---------- */
export interface Pic { kind: "video" | "image"; name: string; src: string; poster?: string; thumbFor?: string; html?: string }
/** one picture. A video is feedcard.js's scrub tile (it loads near the screen and follows the pointer); a picture is
 *  the page's own thumbnail markup, which knows a thumbnail that isn't made yet */
function Tile({ p, big, over, className }: { p: Pic; big?: boolean; over?: string; className?: string }) {
  const box = cn("fc-pic relative flex justify-center overflow-hidden rounded-md", big ? "h-(--fc-h,340px) bg-black" : "bg-muted", className)
  if (p.kind === "video") {
    return (
      <div className={box} data-scrub="">
        <video data-src={p.src} data-poster={p.poster} data-thumb-for={p.thumbFor} className={cn(p.thumbFor && "sk", big ? "block h-full w-auto max-w-full object-contain [aspect-ratio:var(--ar,auto)]" : "block size-full object-cover")} muted playsInline preload="none" aria-label={p.name} />
        <span className="fc-tc absolute right-1.5 bottom-1.5 rounded-sm bg-black/70 px-1 font-mono text-[10.5px] leading-[18px] text-white tabular-nums empty:hidden" />
        <span className="fc-line absolute inset-x-0 bottom-0 h-0.5 bg-white/15 opacity-0 [.at>&]:opacity-100"><i className="block h-full w-0 bg-white/90" /></span>
        {over ? <Badge variant="invert" size="sm" className="absolute right-1.5 bottom-1.5">{over}</Badge> : null}
      </div>
    )
  }
  return (
    <div className={box}>
      {p.html ? <Html html={p.html} className="[&_img]:block [&_img]:size-full [&_img]:object-cover [&_img]:object-top-left" /> : <img src={p.poster ?? p.src} alt={p.name} loading="lazy" className="block size-full object-cover" />}
      {over ? <Badge variant="invert" size="sm" className="absolute right-1.5 bottom-1.5">{over}</Badge> : null}
    </div>
  )
}
/** a video first and big with the rest in a strip under it; stills alone as one even row (never one still blown up) */
export function Media({ pics }: { pics: Pic[] }) {
  if (!pics.length) return null
  const ps = [...pics].sort((a, b) => (a.kind === "video" ? 0 : 1) - (b.kind === "video" ? 0 : 1))
  if (ps[0].kind !== "video") {
    const four = ps.slice(0, 4), more = ps.length - four.length
    return (
      <div className="ib-media grid grid-cols-4 gap-1.5">
        {four.map((p, j) => <Tile key={p.src} p={p} className="h-28" over={j === four.length - 1 && more > 0 ? `+${more}` : undefined} />)}
      </div>
    )
  }
  const rest = ps.slice(1, 5), more = ps.length - 1 - rest.length
  return (
    <div className="ib-media flex flex-col gap-1.5">
      <Tile p={ps[0]} big />
      {rest.length ? (
        <div className="grid grid-cols-5 gap-1.5">
          {rest.map((p) => <Tile key={p.src} p={p} className="h-14" />)}
          {more > 0 ? <span className="grid h-14 place-items-center rounded-md bg-muted text-xs text-muted-foreground tabular-nums">+{more}</span> : null}
        </div>
      ) : null}
    </div>
  )
}

/* ---------- what an entry offers ---------- */
export interface Act { act: string; label: string; main?: boolean; icon?: string }
const ICON: Record<string, ReactNode> = { check: <Check />, chat: <MessageCircle />, copy: <Copy />, link: <Link2 />, more: <MoreHorizontal /> }
/** one thing to do in words, at most two others as icons, then More: the page acts on data-act */
export function Acts({ acts }: { acts: Act[] }) {
  if (!acts.length) return null
  return (
    <span className="ib-acts ml-auto flex flex-none items-center gap-1">
      {acts.map((a) => a.main
        ? <Button key={a.act} type="button" size="xs" className="ib-act main" data-act={a.act}>{a.label}</Button>
        : <Button key={a.act} type="button" size="icon-xs" variant="ghost" className="ib-act ic text-muted-foreground" data-act={a.act} aria-label={a.label} title={a.label}>{ICON[a.icon ?? "more"] ?? ICON.more}</Button>)}
    </span>
  )
}

/* ---------- state as ReUI's badge ---------- */
export type Tone = "you" | "bad" | "ok" | "run" | "past" | ""
type Variant = "warning-light" | "destructive-light" | "success-light" | "info-light" | "outline" | "secondary"
/** ReUI's status colours (c-timeline-6): pending is amber, running blue, done green; what waits on you is the pending */
export const TONE: Record<string, Variant> = { you: "warning-light", bad: "destructive-light", ok: "success-light", run: "info-light", past: "outline" }
export const toneOf = (t?: string): Variant => TONE[t ?? ""] ?? "secondary"

export type Tag = string | { text?: string; title?: string; html?: string }
export type AskPart = string | { text: string; tone?: string }
export interface CardModel {
  title: string; word?: string; tone?: Tone; at?: number; round?: number; version?: number; line?: string; ask?: AskPart[]
  pics: Pic[]; tags: Tag[]; acts: Act[]; open?: boolean; client?: Client | null
  choose?: { label: string; recommended: boolean; pic?: Pic | null }[] | null
}
const tagOf = (t: Tag, i: number) => typeof t === "string"
  ? <span key={i}>{t}</span>
  : t.html ? <Html key={i} html={t.html} className="[&_.fc-who]:inline-flex [&_.fc-who]:items-center [&_.fc-who]:gap-1.5" /> : t.text ? <span key={i} title={t.title}>{t.text}</span> : null
const Dotted = ({ children, className }: { children: ReactNode[]; className?: string }) => (
  <span className={cn("flex min-w-0 flex-wrap items-center", className)}>
    {children.filter(Boolean).map((c, i) => <span key={i} className="inline-flex items-center before:mx-1.5 before:opacity-50 before:content-['·'] first:before:content-none">{c}</span>)}
  </span>
)

/** what a stop asks, under its title (TimelineHeader holds the title and its badge): ReUI's stacked Frame in two bands,
 *  its header the client, who made it and the round, its panel what you're asked with what you can do beside it (12-04,
 *  Shane: a third band for the buttons left one line of ask floating in an empty box); pictures or options go between
 *  the ask and the buttons */
export function CardFrame({ c }: { c: CardModel }) {
  const asked = (c.ask ?? []).filter((x) => x && (typeof x === "string" ? x : x.text))
  const text = asked.filter((x) => typeof x === "string" || x.tone !== "badge")
  const marks = asked.filter((x): x is { text: string; tone?: string } => typeof x !== "string" && x.tone === "badge")
  const said = text.length > 1 || (text.length === 1 && text[0] !== c.word) ? text.slice(text[0] === c.word ? 1 : 0) : c.line ? [c.line] : []
  const meta = c.tags.filter(Boolean)
  const pictures = !!(c.choose || c.pics.length)
  const ask = said.length || marks.length ? (
    <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-foreground">
      {said.map((x, i) => typeof x === "string" ? <span key={i}>{x}</span> : <span key={i} className={x.tone === "you" ? "font-medium" : ""}>{x.text}</span>)}
      {marks.map((x, i) => <Badge key={`m${i}`} variant="primary-light" size="sm">{x.text}</Badge>)}
    </p>
  ) : null
  const acts = <Acts acts={c.acts} />
  return (
    <Frame stacked dense spacing="sm" className="ib-frame">
      <FrameHeader className="flex flex-row items-center gap-2">
        <ClientLogo client={c.client} />
        <span className="flex min-w-0 flex-1 items-center text-xs font-medium text-muted-foreground">
          <Dotted className="min-w-0">{[c.client?.logo && c.client.name ? <span key="c" className="text-foreground/80">{c.client.name}</span> : null, ...meta.map(tagOf)]}</Dotted>
        </span>
        {c.round && c.round >= 1 ? <Badge variant="outline" size="sm" className="flex-none">Round {c.round}</Badge> : c.version && c.version > 1 ? <Badge variant="outline" size="sm" className="flex-none">v{c.version}</Badge> : null}
      </FrameHeader>
      {pictures ? (
        <FramePanel className="flex flex-col gap-3">
          {ask}
          {c.choose ? (
            <span className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2" role="group" aria-label="Choose one">
              {c.choose.map((o, i) => (
                <Button key={i} type="button" variant="outline" className="ib-opt h-auto flex-col items-stretch gap-1.5 p-1.5 dark:border-border dark:bg-transparent dark:hover:bg-accent" data-act="choose" data-i={i} aria-label={`Choose ${o.label}${o.recommended ? " (its pick)" : ""}`}>
                  {o.pic ? <Tile p={o.pic} className="h-24" /> : null}
                  <span className="flex items-center justify-between gap-1.5 px-1 text-xs">{o.label}{o.recommended ? <Badge variant="primary-light" size="sm">Its pick</Badge> : null}</span>
                </Button>
              ))}
            </span>
          ) : <Media pics={c.pics} />}
          {c.acts.length ? <div className="flex items-center">{acts}</div> : null}
        </FramePanel>
      ) : ask || c.acts.length ? (
        <FramePanel className="flex min-h-12 items-center gap-3 py-2">
          {ask ?? <span className="flex-1" />}
          {acts}
        </FramePanel>
      ) : null}
    </Frame>
  )
}

export interface RowModel { title: string; word?: string; chip?: string; tone?: Tone; at?: number; who?: string; client?: Client | null }
