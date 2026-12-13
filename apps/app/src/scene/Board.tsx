// A scene item with several entries, laid out as a board (raea docs/scene-feed.feature SF1): a storyboard's shots in
// order, or a grid of props and characters. Each tile is the entry's still, its name and how many comments are open
// in it; a click opens it in the inspector. Nothing else is on a tile until it is pointed at.
import Box from "~icons/solar/box-minimalistic-linear"
import { cn } from "@/lib/cn"
import type { SceneItem } from "@/model/types"
import { HostImg } from "@/preview/HostImg"
import { posterUrl } from "./host"
import { spaceComments } from "./Pins"

export function Board({ item, onOpen, compact }: { item: SceneItem; onOpen?: (entry: string) => void; /** a feed card's preview: a few tiles, no words */ compact?: boolean }) {
  const entries = compact ? item.entries.slice(0, 4) : item.entries
  const more = item.entries.length - entries.length
  // shots read in order; things are told apart by name
  const numbered = item.entries.every((e) => (e.kind ?? "scene") === "scene")
  return (
    <div className={cn("grid gap-3", compact ? (entries.length > 1 ? "grid-cols-2 gap-1.5" : "grid-cols-1") : "grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] content-start overflow-y-auto p-6")} data-testid={compact ? "scene-card-board" : "scene-board"}>
      {entries.map((e, i) => {
        const open = compact ? 0 : spaceComments(item, e.id).filter((c) => !c.resolved).length
        const Tile = onOpen ? "button" : "div"
        return (
          <Tile key={e.id} {...(onOpen ? { type: "button" as const, onClick: () => onOpen(e.id) } : {})} className={cn("group/tile flex min-w-0 flex-col text-left", onOpen && "outline-none")} data-testid={`${compact ? "scene-card-entry" : "scene-entry"}-${e.id}`}>
            <span className={cn("pointer-events-none relative block aspect-video overflow-hidden rounded-lg bg-stage ring-1 ring-line transition-shadow duration-150", onOpen && "group-hover/tile:ring-line-strong group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-accent")}>
              <span className="absolute inset-0 grid place-items-center text-ink-4">
                <Box className="size-5" />
              </span>
              <HostImg src={posterUrl(e.file)} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
              {compact && more > 0 && i === entries.length - 1 && <span className="absolute inset-0 grid place-items-center bg-stage/70 font-mono text-xs text-ink-2">+{more}</span>}
              {open > 0 && <span className="tabular absolute top-1.5 right-1.5 rounded-full bg-overlay/90 px-1.5 font-mono text-2xs leading-4 text-ink ring-1 ring-line-strong" aria-label={`${open} open comments`}>{open}</span>}
            </span>
            {!compact && (
              <span className="pointer-events-none mt-1.5 flex min-w-0 items-baseline gap-2 px-0.5">
                {numbered && <span className="tabular shrink-0 font-mono text-2xs text-ink-4">{i + 1}</span>}
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{e.title}</span>
                {/* (no "prop" or "model" tag, 11-16: the picture above shows what it is, and it opens to its own view) */}
              </span>
            )}
          </Tile>
        )
      })}
    </div>
  )
}
