// Comments in a scene's space (raea docs/scene-feed.feature SF3): each is on a point of a part's surface, so its pin
// is drawn where that point is on the picture now, from any camera and at any frame. A region (a patch of bad
// shading, a seam) is a ring about its point; a path is a line through its points. A dropped pin opens the feed's own
// composer beside it, with what kind of problem it marks; a pin reads its thread on hover and opens it on a click,
// as on a render (detail/blocks/Inline.tsx).
import { useMemo, useState } from "react"
import { cn } from "@/lib/cn"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Comment, CommentKind, Pin, SceneIssue, SceneItem, SpacePin } from "@/model/types"
import type { StageControl } from "@/preview/stage"
import { useStore } from "@/store"
import { authorInfo, Tip } from "@/ui/primitives"
import { InlineComposer, PinThread } from "@/detail/blocks/Inline"
import { useDetail } from "@/detail/context"
import { useTime } from "@/detail/clock"
import { add, type Px, through, type Vec3 } from "./math"
import { useLocated } from "./useLocated"
import { ComposerOr } from "@/detail/blocks/handoff"

type Place = Extract<Pin, { kind: "place" }>
export type SpaceComment = Comment & { pin: Place & { space: SpacePin } }

export const ISSUES: { id: SceneIssue; label: string; hint: string }[] = [
  { id: "mesh", label: "Mesh", hint: "The shape itself: a hole, a bad edge, faces the wrong way" },
  { id: "shader", label: "Shader", hint: "How it is shaded: its material, its light, its texture" },
  { id: "clipping", label: "Clipping", hint: "Two things passing through each other, floating or sunk" },
  { id: "artifact", label: "Artifact", hint: "Something in the picture that shouldn't be: flicker, noise, banding" },
]

/** The comments of `item` that are in `entry`'s space (an item with one entry takes those with none named). */
export function spaceComments(item: SceneItem, entry: string): SpaceComment[] {
  const first = item.entries[0]?.id
  return (item.comments ?? []).filter((c): c is SpaceComment => c.pin?.kind === "place" && !!c.pin.space && (c.pin.space.entry ?? first) === entry)
}

/** The points a pin needs placed: its own, three a radius out along the axes (the ring's size from any side), and its
 *  path's. */
function pointsOf(s: SpacePin): Vec3[] {
  const r = s.radius ?? 0
  return [s.point, ...(r ? ([[r, 0, 0], [0, r, 0], [0, 0, r]] as Vec3[]).map((d) => add(s.point, d)) : []), ...(s.path ?? [])]
}

interface Drawn {
  at: Px | null
  /** the ring's radius on the picture, px */
  ring?: number
  path?: Px[]
}

function drawnOf(s: SpacePin, pts: (Px | null)[]): Drawn {
  const at = pts[0] ?? null
  let i = 1
  let ring: number | undefined
  if (s.radius) {
    const out = pts.slice(1, 4).filter((p): p is Px => !!p)
    if (at && out.length) ring = Math.max(...out.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1])))
    i = 4
  }
  const path = s.path ? (pts.slice(i).filter((p): p is Px => !!p) as Px[]) : undefined
  return { at, ring, path }
}

const d = (pts: Px[]) => pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("")

/** The pins of this entry's comments and the one being written, over the picture (`size`: the stage's px). */
export function Pins({ item, entry, stage, live, size, timed }: { item: SceneItem; entry: string; stage: StageControl; live: boolean; size: [number, number]; timed: boolean }) {
  const { draft, setDraft, focus, setFocus } = useDetail()
  const time = useTime()
  const { byId, addComment } = useStore()
  const now = (byId.get(item.id) ?? item) as SceneItem
  const agent = authorOf(item, world)
  const [kind, setKind] = useState<CommentKind>("edit")
  const [peek, setPeek] = useState<string | null>(null)
  const [w, h] = size
  const notes = useMemo(() => spaceComments(now, entry).filter((c) => !c.resolved || focus === c.id), [now, entry, focus])
  const drafting = draft?.kind === "place" && draft.space && (draft.space.entry ?? now.entries[0]?.id) === entry ? (draft as Place & { space: SpacePin }) : undefined
  const all = [...notes.map((c) => c.pin.space), ...(drafting ? [drafting.space] : [])]
  const counts = all.map((s) => pointsOf(s).length)
  const placed = useLocated(stage, live, [], all.flatMap(pointsOf))
  let o = 0
  const drawn = all.map((s, i) => {
    const mine = placed.points.slice(o, o + counts[i])
    o += counts[i]
    return drawnOf(s, mine)
  })
  const pct = (p: Px) => ({ x: p[0] / w, y: p[1] / h })
  const setIssue = (issue: SceneIssue) => drafting && setDraft({ ...drafting, space: { ...drafting.space, issue: drafting.space.issue === issue ? undefined : issue } })

  return (
    <>
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" data-testid="scene-marks">
        {drawn.map((g, i) => {
          const c = notes[i] as SpaceComment | undefined
          const on = !c || focus === c.id || peek === c.id
          const color = c ? authorInfo(c.author).color : "var(--accent)"
          return (
            <g key={c?.id ?? "draft"} opacity={on ? 1 : 0.55}>
              {g.at && g.ring !== undefined && g.ring > 1 && <circle cx={g.at[0]} cy={g.at[1]} r={g.ring} fill={color} fillOpacity={0.12} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray={c ? undefined : "4 3"} data-testid={`scene-region-${c?.id ?? "draft"}`} />}
              {g.path && g.path.length > 1 && <path d={d(through(g.path))} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeDasharray="1 5" data-testid={`scene-path-${c?.id ?? "draft"}`} />}
              {g.path?.map((p, k) => <circle key={k} cx={p[0]} cy={p[1]} r={3} fill={color} vectorEffect="non-scaling-stroke" />)}
            </g>
          )
        })}
      </svg>
      {notes.map((c, i) => {
        const at = drawn[i]?.at
        // before the stage has placed it (or in a browser, where there is none): where it was dropped
        const pos = at ? pct(at) : live ? null : { x: c.pin.x, y: c.pin.y }
        if (!pos || pos.x < -0.05 || pos.x > 1.05 || pos.y < -0.05 || pos.y > 1.05) return null
        const open = focus === c.id
        // a comment made at a moment is of that moment: away from it its pin is there, fainter
        const away = timed && c.pin.t !== undefined && Math.abs(time - c.pin.t) > 0.5
        return (
          <div key={c.id} className="contents" onPointerEnter={() => setPeek(c.id)} onPointerLeave={() => setPeek((p) => (p === c.id ? null : p))}>
            <button
              type="button"
              aria-label={`Comment on ${c.pin.part ?? "the scene"}: ${c.text.split("\n")[0]}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => (e.stopPropagation(), setFocus(open ? null : c.id))}
              className={cn("absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-stage transition-[width,height,opacity] duration-150", open ? "size-4" : "size-3", away && !open && "opacity-45")}
              style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, background: authorInfo(c.author).color, boxShadow: open ? "0 0 0 2px var(--ink)" : undefined }}
              data-testid={`scene-pin-${c.id}`}
              data-issue={c.pin.space.issue ?? ""}
            />
            {(open || (peek === c.id && !drafting)) && <PinThread item={now} c={c} at={pos} open={open} onClose={() => setFocus(null)} />}
          </div>
        )
      })}
      {drafting &&
        (() => {
          const at = drawn[notes.length]?.at
          const pos = at ? pct(at) : { x: drafting.x, y: drafting.y }
          return (
            <>
              <span className="pointer-events-none absolute z-[5] size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-stage bg-accent" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, boxShadow: "0 0 0 2px var(--ink)" }} data-testid="scene-draft-pin" />
              <ComposerOr pin={{ ...drafting, ...pos }} done={() => setDraft(undefined)}>
                <InlineComposer
                  item={now}
                  pin={{ ...drafting, ...pos }}
                  kind={kind}
                  onKind={setKind}
                  tools={
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="What it marks" data-testid="scene-issues">
                      {ISSUES.map((k) => (
                        <Tip key={k.id} label={k.hint} side="bottom">
                        <button
                          type="button"
                          aria-pressed={drafting.space.issue === k.id}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setIssue(k.id)}
                          className={cn("h-5 rounded-sm border px-1.5 text-2xs transition-colors duration-150", drafting.space.issue === k.id ? "border-accent bg-accent/15 text-ink" : "border-line text-ink-3 hover:border-line-strong hover:text-ink")}
                          data-testid={`scene-issue-${k.id}`}
                        >
                          {k.label}
                        </button>
                        </Tip>
                      ))}
                    </div>
                  }
                  onPost={(text, files) => {
                    addComment(item.id, text, drafting, undefined, agent ? kind : "note", files)
                    setDraft(undefined)
                  }}
                  onCancel={() => setDraft(undefined)}
                />
              </ComposerOr>
            </>
          )
        })()}
    </>
  )
}
