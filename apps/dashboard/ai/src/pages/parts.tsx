// Shared review cards for the Inbox and board feed. Keep media and action hooks stable across redraws.
import { memo, type ReactNode } from "react"
import { Check, Copy, Link2, MessageCircle, MoreHorizontal } from "lucide-react"
import { cn } from "cn"
import { Badge } from "@/components/reui/badge"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

/** markup the page already makes (an agent's portrait, a workflow's icon, a picture's thumbnail), placed as it is */
export const Html = memo(function Html({ html, className }: { html: string; className?: string }) {
  return <span className={cn("contents", className)} dangerouslySetInnerHTML={{ __html: html }} />
}, (a, b) => a.html === b.html && a.className === b.className)

const stamp = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
export function EventTime({ at }: { at?: number }) {
  if (!at || !Number.isFinite(at)) return null
  const date = new Date(at)
  return <time className="ms-auto flex-none whitespace-nowrap text-xs text-muted-foreground tabular-nums" dateTime={date.toISOString()} title={date.toLocaleString()}>{stamp.format(date)}</time>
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
function Tile({ p, className }: { p: Pic; className?: string }) {
  const box = cn("fc-pic relative flex min-w-0 justify-center overflow-hidden rounded-md bg-muted", className)
  return p.kind === "video" ? (
    <div className={box} data-scrub="">
      <video data-src={p.src} data-poster={p.poster} data-thumb-for={p.thumbFor} className={cn("block size-full object-cover", p.thumbFor && "sk")} muted playsInline preload="none" aria-label={p.name} />
      <span className="fc-tc absolute right-1 bottom-1 rounded-sm bg-black/70 px-1 text-[10px] leading-[16px] text-white tabular-nums empty:hidden" />
      <span className="fc-line absolute inset-x-0 bottom-0 h-0.5 bg-white/15 opacity-0 [.at>&]:opacity-100"><i className="block h-full w-0 bg-white/90" /></span>
    </div>
  ) : (
    <div className={box}>
      {p.html ? <Html html={p.html} /> : <img src={p.poster ?? p.src} alt={p.name} loading="lazy" />}
    </div>
  )
}

/** Show each file once. A strip takes only as much space as the clips need. */
export function Media({ pics }: { pics: Pic[] }) {
  if (!pics.length) return null
  const sample = [...pics].sort((a, b) => Number(b.kind === "video") - Number(a.kind === "video")).slice(0, 3)
  return (
    <div className="ib-media">
      {sample.map((p, i) => <Tile key={i + p.src} p={p} />)}
      {pics.length > sample.length ? <span className="preview-count">+{pics.length - sample.length}</span> : null}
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
    <span className="ib-acts flex flex-none items-center gap-1">
      {acts.map((a) => a.main
        ? <Button key={a.act} type="button" size="xs" className="ib-act main" data-act={a.act}>{a.label}</Button>
        : a.act === "ack" ? <Button key={a.act} type="button" variant="ghost" size="xs" data-act={a.act}>{a.label}</Button>
        : <Button key={a.act} type="button" size="icon-xs" variant="ghost" className="ib-act ic text-muted-foreground" data-act={a.act} aria-label={a.label} title={a.label}>{ICON[a.icon ?? "more"] ?? ICON.more}</Button>)}
    </span>
  )
}

/* ---------- state as ReUI's badge ---------- */
export type Tone = "you" | "bad" | "ok" | "run" | "past" | ""
type Variant = "destructive-light" | "success-light" | "info-light" | "outline" | "secondary"
/** Neutral by default. Only outcomes and work in flight get semantic colours. */
export const TONE: Record<string, Variant> = { you: "secondary", bad: "destructive-light", ok: "success-light", run: "info-light", past: "outline" }
export const toneOf = (t?: string): Variant => TONE[t ?? ""] ?? "secondary"

export type Tag = string | { text?: string; title?: string; html?: string }
export interface CardModel {
  title: string; project?: string; at?: number; version?: number; line?: string
  pics: Pic[]; tags: Tag[]; acts: Act[]; client?: Client | null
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

export function CardFrame({ c }: { c: CardModel }) {
  return (
    <div className="ib-frame" data-slot="frame">
      <div className="ib-summary">
        <div className="ib-meta flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <ClientLogo client={c.client} className="size-4" />
          <Dotted>{[c.client?.name, ...c.tags.map(tagOf), c.version && c.version > 1 ? "v" + c.version : null]}</Dotted>
          <EventTime at={c.at} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="ib-title text-base leading-snug font-semibold">{c.title}</h3>
          {c.project ? <p className="ib-project text-sm text-muted-foreground">{c.project}</p> : null}
        </div>
        {c.line && c.line !== c.title && c.line !== c.project ? <p className="ib-detail line-clamp-2 text-sm leading-snug" title={c.line}>{c.line}</p> : null}
        {c.acts.length ? <div className="mt-1 flex items-center"><Acts acts={c.acts} /></div> : null}
      </div>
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
    </div>
  )
}

export interface RowModel { title: string; word?: string; chip?: string; tone?: Tone; at?: number; who?: string; client?: Client | null }
