// When each step of opening a preview happened, from its page's first draw: sent with the stage's own open time
// (PreviewStage's "opened", host/preview/proxies.ts), so "it's slow to open" says which step was slow. A component
// opened in 0.7 s on the stage but 5.5 s after its row was clicked, and nothing said where the rest went.
let at: Record<string, number> = {}

/** A new page opening a preview: its steps are counted from now. */
export function startMarks() {
  at = { page: performance.now() }
}

/** A step reached (only its first time counts). */
export function mark(step: string) {
  if (at.page !== undefined && at[step] === undefined) at[step] = performance.now()
}

/** Each step's time from the page's first draw, ms. */
export function marks(): Record<string, number> {
  const p = at.page
  if (p === undefined) return {}
  return Object.fromEntries(Object.entries(at).map(([k, v]) => [k, Math.round(v - p)]))
}
