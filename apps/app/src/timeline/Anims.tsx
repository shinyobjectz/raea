// A clip's own animations under the bar (raea docs/timeline.feature TL7d, TL7e; CapCut's Animation tab): In and Out,
// each a kind and how many of its first or last frames it takes, and a Combo, a kind and how many frames one cycle
// takes. A Combo as long as the clip plays once over it, as CapCut's Combo does; a shorter one loops, as its text Loop.
import { usePalette } from "./palette"
import type { Anim, Clip, Op } from "./sdk"

const SIDES = [
  { key: "enter", name: "in", title: "How it comes in over its first frames", frames: "In frames" },
  { key: "exit", name: "out", title: "How it goes out over its last frames", frames: "In frames" },
  { key: "combo", name: "combo", title: "How it moves over its whole length (CapCut's Combo)", frames: "The frames one cycle takes: its own length plays it once, fewer loop it" },
] as const

export function Anims({ clip, run }: { clip: Clip; run: (ops: Op[]) => void }) {
  const { transitions, combos } = usePalette()
  return (
    <>
      {SIDES.map(({ key, name, title, frames }) => {
        const a = clip[key]
        const kinds = key === "combo" ? combos : transitions
        const put = (v: Anim | null) => run([{ op: "set", id: clip.id, set: key === "enter" ? { enter: v } : key === "exit" ? { exit: v } : { combo: v } }])
        // an edge takes half a second to start with; a Combo plays once over the clip
        const fresh = key === "combo" ? clip.length : Math.min(clip.length, 15)
        return (
          <span key={key} className="flex items-center gap-1" data-testid={`anim-${name}`}>
            <span className="text-2xs text-ink-4">{name}</span>
            <select
              value={a?.kind ?? ""}
              onChange={(e) => put(e.target.value ? { kind: e.target.value, length: a?.length ?? fresh } : null)}
              aria-label={`${name} animation`}
              title={title}
              className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink-2 outline-none focus:ring-1 focus:ring-accent"
              data-testid={`anim-${name}-kind`}
            >
              <option value="">none</option>
              {kinds.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.title}
                </option>
              ))}
              {a && !kinds.some((k) => k.kind === a.kind) && <option value={a.kind}>{a.kind}</option>}
            </select>
            {a && (
              <input
                type="number"
                min={1}
                step={1}
                value={a.length}
                onChange={(e) => Number(e.target.value) >= 1 && put({ kind: a.kind, length: Math.round(Number(e.target.value)) })}
                aria-label={`${name} animation, in frames`}
                title={frames}
                className="tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
                data-testid={`anim-${name}-length`}
              />
            )}
          </span>
        )
      })}
    </>
  )
}
