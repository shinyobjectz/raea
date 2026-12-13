import { Board as SceneBoard } from "@/scene/Board"
import { gradeFilter } from "@/detail/adjust"
import { parseBoard } from "@/brief/board"
import { motion } from "motion/react"
import Pen from "~icons/solar/pen-new-square-linear"
import { lazy, Suspense, type ReactNode } from "react"
import Chat from "~icons/solar/chat-round-line-linear"
import Pass from "~icons/solar/check-circle-linear"
import Fail from "~icons/solar/danger-circle-linear"
import Gamepad from "~icons/solar/gamepad-linear"
import Tag from "~icons/solar/tag-linear"
import { useAspect } from "@/lib/aspect"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { Ago } from "@/lib/ago"
import { usePeaks } from "@/lib/peaks"
import { mediaUrl, world } from "@/model/data"
import { CARD_W, cardFit, cardMedia, useFar } from "./media"
import { authorOf, passes, rankSummary, type TestRow } from "@/model/rules"
import type { About, Item, Project } from "@/model/types"
import { Mark } from "@/ui/Mark"
import { ArtifactFrame } from "@/artifacts/ArtifactFrame"
import { TYPE_ICON } from "@/ui/icons"
import { AgentMark, authorInfo, StatusGlyph, STATUS_LABEL, Tip } from "@/ui/primitives"
import { WatchMedia } from "./WatchMedia"

// Excalidraw is big: loaded only when a whiteboard card is in the feed
const WhiteboardPreview = lazy(() => import("@/whiteboard/Preview").then((m) => ({ default: m.Preview })))

export function aboutLabel(a: About): string {
  const parts = [a.sequence ?? a.composition]
  if (a.range) parts.push(a.range[0] === a.range[1] ? timecode(a.range[0]) : `${timecode(a.range[0])}–${timecode(a.range[1])}`)
  return parts.join(" · ")
}

/** The stage's shared-element id: the card's media grows into the detail view's stage. */
export const stageId = (id: string) => `stage-${id}`

function Waveform({ item, height = 56 }: { item: Item; height?: number }) {
  const peaks = usePeaks(item.media[0] && mediaUrl(item.media[0].path), 120)
  const duration = "duration" in item ? item.duration : 1
  return (
    <div className="relative" style={{ height }}>
      <svg viewBox={`0 0 120 ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        {(peaks ?? Array.from({ length: 120 }, () => 0.08)).map((p, i) => {
          const h = Math.max(1.5, p * (height - 6))
          return <rect key={i} x={i + 0.15} y={(height - h) / 2} width={0.7} height={h} fill="var(--ink-3)" />
        })}
      </svg>
      {item.notes.map((n) =>
        n.pin?.kind === "time" ? (
          <span
            key={n.id}
            className="absolute top-0 bottom-0 w-px"
            style={{ left: `${(n.pin.t / duration) * 100}%`, background: authorInfo(n.author).color }}
          />
        ) : null,
      )}
    </div>
  )
}

/** Where a card's picture sits at its own shape (Shane 11-10: pictures "not maintaining the aspect ratio ... cropped
 *  out"): a wide one fills the card's width, a tall or squarish one stands on a stage 440 high, centred; neither is
 *  ever cropped. Until the file says its shape it's framed 16:9, whole. */
function framing(aspect: number) {
  const tall = aspect < 1.2
  return {
    tall,
    box: tall ? "flex h-[440px] justify-center" : "",
    boxStyle: tall ? undefined : { aspectRatio: String(aspect) },
    media: cn(tall ? "h-full" : "size-full", "object-contain"),
    mediaStyle: tall ? { aspectRatio: String(aspect) } : undefined,
  }
}

/** Where a far card's picture was (media.ts useFar): its height held by a padded box, as the picture held it (raea's
 *  window gives an empty box no height from aspect-ratio, WatchMedia.tsx), so letting it go moves nothing on screen.
 *  A tall picture's stage is 440 high whatever is on it. */
function Held({ tall, aspect }: { tall: boolean; aspect: number }) {
  return tall ? null : <div aria-hidden className="w-full" style={{ paddingBottom: `${100 / aspect}%` }} data-testid="card-media-held" />
}

/** A card's media: static, always. Nothing plays in the feed. */
function CardMedia({ item }: { item: Item }) {
  const m = item.media[0]
  const shape = useAspect(m?.aspect)
  const f = framing(shape.aspect)
  // far off in a long feed: the box, and no picture held (media.ts useFar)
  const far = useFar(item.id)
  if (item.status === "planned" && !m)
    return (
      // nothing to look at yet: a slim placeholder, not a full stage of empty space
      <div className="flex h-10 items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 text-xs text-ink-4">
        <StatusGlyph status="planned" size={12} /> Not started
      </div>
    )
  switch (item.type) {
    case "watch":
      // its poster, and the film scrubbed as the pointer moves across it (WatchMedia.tsx)
      return <WatchMedia item={item} f={f} aspect={shape.aspect} onShape={shape.onLoad} far={far} />
    case "look":
      if (item.component.template === "storyboard")
        return (
          <div className="grid grid-cols-4 gap-1 overflow-hidden rounded-lg">
            {item.media.slice(0, 8).map((s, i) => (
              // every shot at the first one's shape
              <div key={s.path} className="relative bg-stage" style={{ aspectRatio: String(shape.aspect) }}>
                {far ? <Held tall={false} aspect={shape.aspect} /> : <img {...cardMedia(s.path, { w: CARD_W / 4 })} alt="" onLoad={i === 0 ? shape.onLoad : undefined} className="size-full object-contain" loading="lazy" />}
                {i === 7 && item.media.length > 8 && (
                  <span className="absolute inset-0 grid place-items-center bg-stage/70 font-mono text-xs text-ink-2">+{item.media.length - 8}</span>
                )}
              </div>
            ))}
          </div>
        )
      return (
        <div className={cn("overflow-hidden rounded-lg bg-stage", f.box)} style={f.boxStyle}>
          {far ? <Held tall={f.tall} aspect={shape.aspect} /> : <img {...cardMedia(m.path, cardFit(f.tall))} alt="" onLoad={shape.onLoad} className={f.media} style={{ ...f.mediaStyle, filter: gradeFilter(item.component.values ?? {}) }} loading="lazy" />}
        </div>
      )
    case "listen":
      return (
        <div className="flex items-center gap-4 rounded-lg bg-stage px-4 py-3">
          <div className="flex-1">
            <Waveform item={item} />
          </div>
          <span className="tabular font-mono text-2xs text-ink-3">{timecode(item.duration)}</span>
        </div>
      )
    case "play":
      return (
        <div className={cn("relative overflow-hidden rounded-lg bg-stage", f.box)} style={f.boxStyle}>
          {m && far && <Held tall={f.tall} aspect={shape.aspect} />}
          {m && !far && <img {...cardMedia(m.path, cardFit(f.tall))} alt="" onLoad={shape.onLoad} style={f.mediaStyle} className={cn(f.media, "opacity-70")} loading="lazy" />}
          <span className="absolute inset-0 grid place-items-center">
            <span className="flex items-center gap-2 rounded-md bg-stage/80 px-2.5 py-1.5 text-xs text-ink-2">
              <Gamepad className="size-4" />
              Plays live when opened
            </span>
          </span>
        </div>
      )
    case "scene":
      return <SceneBoard item={item} compact />
    case "read":
      return <p className="max-w-[60ch] text-sm text-ink-2">{item.summary}</p>
    case "artifact":
      return (
        <div className="space-y-3">
          <p className="text-sm text-ink-2">{item.ask}</p>
          <div className="pointer-events-none relative aspect-[16/7] overflow-hidden rounded-lg border border-line bg-stage">
            <ArtifactFrame item={item} preview title={`${item.title} preview`} className="absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50 border-0" />
          </div>
        </div>
      )
    case "plugin":
      return (
        <p className="flex items-center gap-2 text-xs text-ink-3" data-testid="plugin-card-body">
          <span className="rounded border border-line px-1.5 py-0.5 font-mono text-2xs text-ink-4">{item.plugin}</span>
          Opens in the plugin's own view
        </p>
      )
    case "ask":
      return (
        <ol className="space-y-1 text-sm text-ink-2">
          {item.questions.map((q) => (
            <li key={q.key} className="truncate">
              {q.ask}
            </li>
          ))}
        </ol>
      )
    case "board":
      return (
        <ol className="space-y-1 text-sm">
          {parseBoard(item.text)
            .scenes.slice(0, 4)
            .map((s, i) => (
              <li key={i} className="flex gap-3 truncate">
                <span className="tabular w-4 shrink-0 font-mono text-2xs leading-5 text-ink-4">{i + 1}</span>
                <span className="shrink-0 text-ink">{s.scene}</span>
                <span className="truncate text-ink-3">{s.narration}</span>
              </li>
            ))}
        </ol>
      )
    case "whiteboard":
      return (
        <Suspense fallback={<div className="aspect-[2/1] rounded-lg bg-stage" />}>
          <WhiteboardPreview item={item} />
        </Suspense>
      )
    case "test":
      return null
  }
}

/** Feed-management extras a card can carry: its "…" menu, and in explain mode the rules that placed it. */
export interface CardExtras {
  /** the agent whose feed this is (the shell's panel): its own cards don't name it */
  own?: string
  menu?: ReactNode
  why?: string[]
  /** the channel it came from, shown where the feed mixes channels (the Inbox) */
  channel?: Project
}

/** Which channel an entry came from, in the Inbox: its mark and name. */
function ChannelBadge({ p }: { p: Project }) {
  return (
    <span className="flex h-5 max-w-36 min-w-0 shrink items-center gap-1 rounded-md border border-line bg-raised px-1.5 text-2xs text-ink-3" data-testid={`channel-badge-${p.id}`}>
      <span className="shrink-0">
        <Mark mark={p.mark} name={p.name} size={12} />
      </span>
      <span className="truncate">{p.name}</span>
    </span>
  )
}

export function ItemCard({ item, version: v, selected, open, onOpen, menu, why, channel, own }: { item: Item; /** its number in its chain (rules.ts versionNumber), read by the feed: a card reads nothing from the store, so it
   *  re-renders only when what it draws changes (docs/shell.md FP3) */ version: number; selected: boolean; open: boolean; onOpen: () => void } & CardExtras) {
  const agent = authorOf(item, world)
  // a type this raea has no icon for (a later raea's) draws as a read rather than as nothing
  const Icon = TYPE_ICON[item.type] ?? TYPE_ICON.read
  const labelled = item.labels?.length ?? 0
  const hasMedia = item.type !== "read" && item.type !== "artifact" && item.type !== "ask" && item.type !== "board"
  // a version the person saved by hand: one line saying what changed; an agent's edit keeps its picture, a preview of it
  if (item.edited?.by === "person") {
    // an edit from the composition pages has no chain in the store: its file name says the version
    const file = item.type === "watch" ? item.source?.match(/-v(\d+)\.tsx$/) : null
    const shown = v > 1 ? v : file ? Number(file[1]) : 0
    return (
      <article
        data-testid={`card-${item.id}`}
        data-item={item.id}
        data-type={item.type}
        data-edited="person"
        data-selected={selected || undefined}
        onClick={onOpen}
        className={cn(
          "group flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-ground px-4 py-2.5 text-xs transition-colors duration-150 hover:border-line-strong",
          selected && "border-line-strong ring-1 ring-accent/60",
        )}
      >
        <Pen className="size-3.5 shrink-0 text-ink-3" aria-hidden />
        {channel && <ChannelBadge p={channel} />}
        <span className="truncate">
          <span className="text-ink-2">You edited </span>
          <span className="font-medium text-ink">{item.title.replace(/, v\d+$/, "")}</span>
          {shown > 1 && <span className="tabular font-mono text-2xs text-ink-3"> → v{shown}</span>}
        </span>
        <span className="hidden truncate text-ink-4 sm:inline">· {item.edited.said}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          <Ago iso={item.when} className="tabular text-2xs text-ink-4" />
          {menu}
        </span>
      </article>
    )
  }
  return (
    <article
      data-testid={`card-${item.id}`}
      data-item={item.id}
      data-type={item.type}
      data-selected={selected || undefined}
      onClick={onOpen}
      className={cn(
        "group rounded-xl border border-line bg-ground transition-colors duration-150 hover:border-line-strong",
        selected && "border-line-strong ring-1 ring-accent/60",
      )}
    >
      <header className="flex items-center gap-2 px-4 pt-3 pb-2.5">
        <Icon className="size-4 shrink-0 text-ink-3" aria-label={item.type} />
        {channel && <ChannelBadge p={channel} />}
        <h2 className="truncate text-sm font-medium">{item.title}</h2>
        {v > 1 && (
          <Tip label={`Version ${v}`}>
            <span className="tabular font-mono text-2xs text-ink-3">v{v}</span>
          </Tip>
        )}
        {item.edited?.by === "agent" && (
          <span className="hidden min-w-0 truncate text-xs text-ink-3 sm:inline" data-edited="agent">
            · {item.edited.said}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          <Tip label={STATUS_LABEL[item.status]}>
            <span>
              <StatusGlyph status={item.status} />
            </span>
          </Tip>
          <Ago iso={item.when} className="tabular w-7 text-right text-2xs text-ink-4" />
          {menu}
        </span>
      </header>
      <motion.div layoutId={open ? undefined : stageId(item.id)} className={cn(hasMedia ? "px-3" : "px-4")} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
        <CardMedia item={item} />
      </motion.div>
      {/* (in an agent's own feed its name isn't said again on every card; a foot with nothing in it isn't drawn) */}
      <footer className="flex items-center gap-2 px-4 pt-2.5 pb-3 text-xs text-ink-3 [&:not(:has(*))]:h-3 [&:not(:has(*))]:p-0">
        {agent && agent.id !== own && (
          <>
            <AgentMark agent={agent} />
            <span className="text-ink-2">{agent.name}</span>
          </>
        )}
        {item.about[0] && <span className="truncate">· {aboutLabel(item.about[0])}</span>}
        {/* how many labels it has, not the tags: a card has no room beside its picture for them (raea docs/callouts.feature CO6a) */}
        {labelled > 0 && (
          <Tip label={`${labelled} label${labelled === 1 ? "" : "s"}: open it to see them`}>
            <span className="tabular ml-auto flex items-center gap-1" data-testid={`card-labels-${item.id}`}>
              <Tag className="size-3.5" aria-label="labels" />
              {labelled}
            </span>
          </Tip>
        )}
        {item.notes.length > 0 && (
          <span className={cn("tabular flex items-center gap-1", !labelled && "ml-auto")}>
            <Chat className="size-3.5" />
            {item.notes.length}
          </span>
        )}
      </footer>
      {why && <Why lines={why} />}
    </article>
  )
}

/** Explain mode: the rules that put an entry where it is. */
function Why({ lines }: { lines: string[] }) {
  return (
    <div data-testid="why" className="flex flex-wrap gap-x-3 gap-y-0.5 border-t border-dashed border-line px-4 py-2 font-mono text-2xs text-ink-4">
      {lines.map((l) => (
        <span key={l}>{l}</span>
      ))}
    </div>
  )
}

/** Test runs: one thin row. Repeat runs fold in; a changed result gets its own row. */
export function TestRowCard({ row, selected, onOpen, menu, why, channel }: { row: TestRow; selected: boolean; onOpen: () => void } & CardExtras) {
  // a critique reads as its verdict and its open findings by rank; a plain run as its count
  const critique = !!row.latest.of || row.latest.checks.some((c) => c.rank)
  const ok = critique ? passes(row.latest) : row.passed === row.total
  const agent = authorOf(row.latest, world)
  const Icon = TYPE_ICON.test
  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`card-${row.latest.id}`}
      data-item={row.latest.id}
      data-type="test"
      data-selected={selected || undefined}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      className={cn(
        "group cursor-pointer rounded-lg border border-line bg-ground text-left text-sm transition-colors duration-150 outline-none hover:border-line-strong",
        selected && "border-line-strong ring-1 ring-accent/60",
      )}
    >
      <div className="flex h-10 items-center gap-3 px-4">
        <Icon className="size-4 shrink-0 text-ink-3" aria-label="test" />
        {channel && <ChannelBadge p={channel} />}
        <span className="truncate text-ink-2">{critique ? row.latest.title : row.suite}</span>
        <span className={cn("tabular flex shrink-0 items-center gap-1.5 text-xs", ok ? "text-pass" : "text-fail")} data-testid="test-result">
          {row.latest.status === "making" ? (
            <span className="text-ink-3">Critiquing…</span>
          ) : (
            <>
              {ok ? <Pass className="size-3.5" /> : <Fail className="size-3.5" />}
              {critique ? [ok ? "Passes" : "Holds", rankSummary(row.latest)].filter(Boolean).join(" · ") : `${row.passed} of ${row.total} passed`}
            </>
          )}
        </span>
        {row.runs.length > 1 && (
          <Tip label={`${row.runs.length} runs with this result`}>
            <span className="tabular font-mono text-2xs text-ink-4">×{row.runs.length}</span>
          </Tip>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          {agent && <AgentMark agent={agent} size={12} />}
          <StatusGlyph status={row.latest.status} />
          <Ago iso={row.latest.when} className="tabular w-7 text-right text-2xs text-ink-4" />
          {menu}
        </span>
      </div>
      {why && <Why lines={why} />}
    </div>
  )
}
