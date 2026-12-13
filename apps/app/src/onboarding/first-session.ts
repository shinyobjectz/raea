import type { Item } from "@/model/types"

// The first session after onboarding (raea docs/onboarding.feature OB7): the loop taught once, on the person's own
// item, by hints that state triggers (never a tour), one at a time, each dismissible, and a Getting started list that
// ticks itself. Everything here is read from the world and the route, so it's right after a relaunch too.

export type Hint = "open" | "note" | "versions" | "find"
export type Task = "ai" | "item" | "review" | "note" | "version" | "post" | "footage"

export interface Seen {
  /** the hints dismissed or shown through; each shows until its step is done or it's dismissed */
  dismissed: Hint[]
  /** the first item was opened at least once */
  opened: boolean
}

/** The project's first item and what's happened to it: opened, noted, answered with a version. */
export function loop(items: Item[], project: string | undefined) {
  const mine = project ? items.filter((i) => i.project === project && i.status !== "planned") : []
  const first = mine.filter((i) => !i.replaces).sort((a, b) => a.when.localeCompare(b.when))[0]
  const noted = !!first?.notes.some((n) => n.author.kind === "person")
  const v2 = first ? mine.find((i) => i.replaces === first.id) : undefined
  return { first, noted, v2 }
}

/** The one hint to show now, or none. `open` is the item open in the detail view (#/feed/<feed>/<item>). */
export function hint(items: Item[], project: string | undefined, open: string | null, seen: Seen): Hint | null {
  const { first, noted, v2 } = loop(items, project)
  if (!first) return null
  const show = (h: Hint) => (seen.dismissed.includes(h) ? null : h)
  if (v2) return show("find")
  if (noted) return show("versions")
  if (open === first.id) return show("note")
  return seen.opened ? null : show("open")
}

/** Getting started: each task and whether it's done; the list goes away when the loop's tasks are all done. */
export function tasks(items: Item[], project: string | undefined, o: { agent?: string; opened: boolean; posted: boolean; footage: boolean }) {
  const { first, noted, v2 } = loop(items, project)
  const list: { task: Task; done: boolean; optional?: boolean }[] = [
    { task: "ai", done: !!o.agent },
    { task: "item", done: !!first },
    { task: "review", done: o.opened },
    { task: "note", done: noted },
    { task: "version", done: !!v2 },
    { task: "post", done: o.posted, optional: true },
    { task: "footage", done: o.footage, optional: true },
  ]
  return { list, finished: list.every((t) => t.done || t.optional) }
}
