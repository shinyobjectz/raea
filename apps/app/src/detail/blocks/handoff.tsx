// One way to comment in a review (11-26, Shane: "we still have two completely different ways of leaving comments").
// In the review's stage (v3/places.tsx mountShown) an item's own view (a picture, a scene, a page) is drawn inside raea
// cloud's review, which has its own composer beside it: Edit or Note, @ someone, the send button. A pin dropped on the
// picture there keeps its dot and its marks here, and its words are written in that composer, never in a second box
// beside the pin. Everywhere else (the item opened on its own) the pin opens InlineComposer as before.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { NoteMark, Pin } from "@/model/types"

type Place = Extract<Pin, { kind: "place" }>

/** what the review hears when a pin is dropped: the pin, and how to hear that it was written or cleared. `taken` is
 *  false when the review has no composer open (it isn't waiting on you): the pin's own box is used then */
export type Handoff = (pin: Place, done: () => void) => { taken: boolean; off: () => void }

export const ReviewPins = createContext<Handoff | null>(null)

/** the review's handoff over window events: `raea:review-pin` with the pin and the item, `raea:review-pin-done` back
 *  (board-simple/review.js) */
export function reviewHandoff(item: string): Handoff {
  return (pin, done) => {
    // (the review sets `taken` while the event is dispatched: dispatchEvent runs its listeners before it returns)
    const detail = { item, pin, taken: false }
    dispatchEvent(new CustomEvent("raea:review-pin", { detail }))
    if (!detail.taken) return { taken: false, off: () => {} }
    const back = () => done()
    addEventListener("raea:review-pin-done", back)
    return { taken: true, off: () => removeEventListener("raea:review-pin-done", back) }
  }
}

/** the pin's composer: handed to the review when the item is in one, else `children` (InlineComposer) */
export function ComposerOr({ pin, marks, done, children }: { pin: Place; marks?: NoteMark[]; done: () => void; children: ReactNode }) {
  const hand = useContext(ReviewPins)
  const [taken, setTaken] = useState(!!hand)
  const said = { ...pin, ...(marks?.length ? { marks } : {}) }
  const key = JSON.stringify(said)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pin is new every render; what it says is the key
  useEffect(() => {
    if (!hand) return
    const h = hand(said, done)
    setTaken(h.taken)
    return h.off
  }, [hand, key])
  return hand && taken ? null : <>{children}</>
}
