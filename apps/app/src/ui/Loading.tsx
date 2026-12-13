// The one loading state: the shapes of what's coming, where it will be, never a spinner in the middle of the page or a
// page that says it's empty while it's still being read (Shane 11-11: "it takes a second to load a feed or on
// startup"). Shapes wait a beat before they show, so a fast read never flashes them, then breathe slowly; with reduced
// motion they sit still. Settings' sections have their own rows of these (settings/ui.tsx Skeleton).
import { type CSSProperties, useEffect, useState } from "react"
import RaeaLockup from "~icons/brand/raea-lockup"
import { cn } from "@/lib/cn"

/** True once `ms` have passed since the component mounted: what's quick never shows its loading state. */
export function useAfter(ms = 160): boolean {
  const [on, setOn] = useState(ms <= 0)
  useEffect(() => {
    if (ms <= 0) return
    const t = setTimeout(() => setOn(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  return on
}

/** One shape: a line of text, an icon, a picture. */
export function Bone({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={cn("block rounded-sm bg-raised motion-safe:animate-pulse", className)} style={style} />
}

/** A feed card's shape (feed/cards.tsx ItemCard): the type icon and title, the status and age, the picture, the agent. */
function CardBone({ tall }: { tall: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-ground">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2.5">
        <Bone className="size-4 rounded" />
        <Bone className="h-3 w-[38%]" />
        <Bone className="ml-auto size-3.5 rounded-full" />
        <Bone className="h-2.5 w-6" />
      </div>
      <div className="px-3">
        {/* the padding-bottom box: raea's window gives an aspect-ratio box with nothing in it no height */}
        <div className="relative w-full" style={{ paddingBottom: tall ? "56.25%" : "18%" }}>
          <Bone className="absolute inset-0 rounded-lg" />
        </div>
      </div>
      <div className="flex items-center gap-2 px-4 pt-2.5 pb-3">
        <Bone className="size-2 rounded-[2px]" />
        <Bone className="h-2.5 w-16" />
      </div>
    </div>
  )
}

/** A feed being read: its cards' shapes, after a beat. */
export function FeedBones({ n = 3, testid = "feed-loading" }: { n?: number; testid?: string }) {
  const shown = useAfter()
  return (
    <div className={cn("flex flex-col gap-3 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")} aria-busy="true" aria-label="Loading the feed" data-testid={testid}>
      {Array.from({ length: n }, (_, i) => (
        <CardBone key={i} tall={i % 3 !== 1} />
      ))}
    </div>
  )
}

/** A grid of files being read (a library): each tile's picture and name, in the grid the files will fill. */
export function TileBones({ n = 12, testid = "tiles-loading" }: { n?: number; testid?: string }) {
  const shown = useAfter()
  return (
    <div
      className={cn("grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-2 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")}
      aria-busy="true"
      aria-label="Loading files"
      data-testid={testid}
    >
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="p-1.5">
          <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
            <Bone className="absolute inset-0 rounded-md" />
          </div>
          <Bone className="mt-2.5 h-2.5" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  )
}

/** More of a feed still being read under what's shown (the Inbox while some projects are still coming in). */
export function MoreReading({ label }: { label: string }) {
  const shown = useAfter(400)
  if (!shown) return null
  return (
    <p className="flex items-center justify-center gap-2 py-3 text-2xs text-ink-4" aria-live="polite" data-testid="feed-reading">
      <span aria-hidden className="size-1.5 rounded-full bg-ink-4 motion-safe:animate-pulse" />
      {label}
    </p>
  )
}

/** A feed still being found (a project's, reloaded before the listing of this computer is in): its header's strip and its
 *  cards' shapes where the feed will draw. */
export function FeedWaiting() {
  return (
    <div className="flex h-dvh flex-col" data-testid="feed-waiting">
      <div data-drag-region className="h-12 shrink-0 border-b border-line" />
      <div className="mx-auto w-full max-w-[720px] px-6 pt-10">
        <FeedBones n={2} testid="feed-waiting-cards" />
      </div>
    </div>
  )
}

/** The window while raea starts: the sidebar and a feed's shapes where they'll be, so the app arrives in place instead
 *  of after a blank screen. */
export function ShellBones() {
  const shown = useAfter(120)
  return (
    <div className="flex h-dvh bg-ground" aria-busy="true" aria-label="raea is starting" data-testid="onb-waiting">
      <div className="flex w-60 shrink-0 flex-col border-r border-line bg-side">
        <div data-drag-region className="flex h-12 shrink-0 items-center px-4">
          <RaeaLockup role="img" aria-label="raea" className="h-[18px] w-[50px] text-ink" />
        </div>
        <div className={cn("space-y-3 px-4 pt-2 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")}>
          <Bone className="h-6 w-full rounded-md" />
          {[56, 44, 52, 48].map((w, i) => (
            <div key={i} className="flex items-center gap-2.5">
              <Bone className="size-4 rounded" />
              <Bone className="h-2.5" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div data-drag-region className="h-12 shrink-0 border-b border-line" />
        <div className="mx-auto w-full max-w-[720px] px-6 pt-10">
          {shown && <FeedBones n={2} testid="start-loading" />}
        </div>
      </div>
    </div>
  )
}
