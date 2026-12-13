// Words added at the timeline, drawn over a film as they will be in it (raea docs/timeline.feature TL7c): each text
// clip made here that is on at the playhead, in its style, laid over the player's picture. A film's own captions are
// in its frames already, and a composition's words are drawn by the engine, so neither is drawn here.
import type { CSSProperties, RefObject } from "react"
import { createPortal } from "react-dom"
import { animStyle, type ComboKind, end, type Frames, TEXTS, textStyleOf, type Timeline } from "./sdk"

/** The text clips made at the timeline that are on at `frame`: their words and style. */
export function wordsAt(t: Timeline | undefined, frame: Frames, combos?: ComboKind[]) {
  if (!t) return []
  return t.tracks
    .filter((k) => !k.hidden)
    .flatMap((k) => k.clips.filter((c) => c.kind === "text" && !c.off && /^text-\d+/.test(c.id) && c.start <= frame && frame < end(c)))
    .map((c) => ({ id: c.id, words: c.name ?? "", style: textStyleOf(c.props?.style) ?? TEXTS[0], /** coming in or going out by its own animation (TL7d), moving by its Combo (TL7e) */ anim: animStyle(c, frame - c.start, combos) }))
}

export function WordsOver({ video, t, frame, combos }: { video?: RefObject<HTMLVideoElement | null>; t: Timeline | undefined; frame: Frames; /** the Combos the palette has (TL7e) */ combos?: ComboKind[] }) {
  const v = video?.current
  const on = wordsAt(t, Math.round(frame), combos)
  if (!v?.parentElement || !on.length) return null
  // sizes are the film's own pixels: scaled to the picture as it is drawn here
  const k = v.clientHeight / (v.videoHeight || 1080)
  const scaled = (s: Record<string, string | number>): CSSProperties => ({ ...s, ...(typeof s.fontSize === "number" && { fontSize: s.fontSize * k }) })
  return createPortal(
    <div className="pointer-events-none absolute inset-0" data-testid="words-over">
      {on.map((w) => (
        <div key={w.id} className="absolute inset-0 flex flex-col items-center" style={{ ...(w.style.place === "top" ? { justifyContent: "flex-start", paddingTop: "8%" } : w.style.place === "center" ? { justifyContent: "center" } : { justifyContent: "flex-end", paddingBottom: "12%" }), ...w.anim }} data-testid={`words-anim-${w.id}`}>
          <span style={{ textAlign: "center", ...scaled(w.style.style) }} data-testid={`words-over-${w.id}`} data-style={w.style.kind}>
            {w.words}
          </span>
        </div>
      ))}
    </div>,
    v.parentElement,
  )
}
