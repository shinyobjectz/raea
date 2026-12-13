// A text box that grows with what's written (Shane 11-12: "make sure the comment popup expands as you type, right now
// it's a static number of lines"): `min` lines to start, one more for each line written or wrapped, up to `max`, then
// it scrolls. In Chrome the box is measured; raea's window may not measure a textarea's content, so there its lines
// are counted, each `cols` characters wide.
import { type RefObject, useLayoutEffect } from "react"

/** the lines `text` takes in a box `cols` characters wide: its own lines, each wrapped */
export function linesOf(text: string, cols: number): number {
  return text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(1, cols))), 0)
}

export function useGrow(ref: RefObject<HTMLTextAreaElement | null>, text: string, { min = 2, max = 10, cols = 36 } = {}) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.rows = min
    el.style.height = "auto"
    const base = el.clientHeight
    const h = el.scrollHeight
    if (h > 0 && base > 0) {
      const cap = Math.round((base / min) * max)
      el.style.height = `${Math.min(h + (el.offsetHeight - el.clientHeight), cap)}px`
      el.style.overflowY = h > cap ? "auto" : "hidden"
    } else {
      el.style.height = ""
      el.rows = Math.min(max, Math.max(min, linesOf(text, cols)))
    }
  }, [ref, text, min, max, cols])
}
