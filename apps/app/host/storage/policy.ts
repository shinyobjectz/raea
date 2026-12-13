// What leaves this computer when it makes room (raea docs/platform.feature, "I choose where my files live"), decided from
// the files alone so it can be tested without a disk. A file only ever leaves when raea's storage holds it and it's
// unchanged since (safe), when nothing in its project's code names it (in use: a render or an agent reads it from
// disk), and when it wasn't opened lately. Then, by its project's choice: kept here, let go (cloud only), or let go
// oldest-used first while raea's files here are over the slider. A home Mac (keep everything) lets nothing go.

export type Mode = "here" | "cloud" | "slider"

export interface Candidate {
  project: string
  /** the repo's top and the file's path from it */
  top: string
  name: string
  oid: string
  size: number
  /** when it was last opened, or failing that written, in ms */
  used: number
  /** something in the project's code names it */
  inUse: boolean
  /** raea's storage holds it, and it's as committed */
  safe: boolean
}

export interface Budget {
  /** keep everything: this computer is the home copy */
  home: boolean
  /** how much raea's files may take on this computer */
  bytes: number
}

/** opened this recently, a file stays whatever the slider says */
export const RECENT = 3 * 24 * 3600_000

export interface Plan {
  go: Candidate[]
  /** bytes still over the slider once everything that may leave has */
  over: number
}

export function plan(here: Candidate[], modes: Record<string, Mode | undefined>, budget: Budget, now: number): Plan {
  const mode = (c: Candidate) => modes[c.project] ?? "slider"
  const may = (c: Candidate) => c.safe && !c.inUse && now - c.used > RECENT && mode(c) !== "here"
  if (budget.home) return { go: [], over: 0 }
  const go = here.filter((c) => may(c) && mode(c) === "cloud")
  let total = here.reduce((n, c) => n + c.size, 0) - go.reduce((n, c) => n + c.size, 0)
  const rest = here.filter((c) => may(c) && mode(c) === "slider").sort((a, b) => a.used - b.used || b.size - a.size)
  for (const c of rest) {
    if (total <= budget.bytes) break
    go.push(c)
    total -= c.size
  }
  return { go, over: Math.max(0, total - budget.bytes) }
}
