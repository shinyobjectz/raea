// Tags: the only organization inside a channel (docs/organize.md). A plan task's tags are the card's (its own and
// the ones its stage heading gives it, as tags are inherited); an item carries its own tags plus those of every task
// linked to it or to an earlier version of it. A feed or board with tags shows only work carrying one of them.
import type { Plan } from "@raea/task"
import type { Feed, Item } from "./types"

/** A plan's tag as the feed writes tags: lower case, words joined by dashes (a plan's tags have _ where a dash was). */
export const feedTag = (t: string) => t.toLowerCase().replace(/_/g, "-")

/** A task's tags as the feed has them: its own and the ones it inherits. */
const tagsOf = (t: { tags: string[]; inherited?: string[] }) => [...new Set([...t.tags, ...(t.inherited ?? [])].map(feedTag))]

/** The tags every item carries, by item id, from the items' own and the plans' tasks (by project). */
export function itemTags(items: Item[], plans: Readonly<Record<string, Plan | undefined>>): Map<string, string[]> {
  const byId = new Map(items.map((i) => [i.id, i]))
  const fromTasks = new Map<string, Set<string>>()
  for (const plan of Object.values(plans)) {
    for (const t of plan?.tasks ?? []) {
      const tags = tagsOf(t)
      if (!t.item || !tags.length) continue
      const set = fromTasks.get(t.item) ?? new Set()
      tags.forEach((x) => set.add(x))
      fromTasks.set(t.item, set)
    }
  }
  const out = new Map<string, string[]>()
  for (const item of items) {
    const tags = new Set((item.tags ?? []).map((x) => x.toLowerCase()))
    // a task linked to any version in the item's chain tags every later version too
    const seen = new Set<string>()
    for (let at: Item | undefined = item; at && !seen.has(at.id); at = at.replaces ? byId.get(at.replaces) : undefined) {
      seen.add(at.id)
      fromTasks.get(at.id)?.forEach((x) => tags.add(x))
    }
    out.set(item.id, [...tags])
  }
  return out
}

/** Whether work with these tags belongs in the view. Gates (#gate) are the Director's, not a topic. */
export function inView(feed: Feed, tags: string[]): boolean {
  if (!feed.tags?.length) return true
  return feed.tags.some((t) => tags.includes(t.toLowerCase()))
}

export const taskInView = (feed: Feed, t: { tags: string[]; inherited?: string[] }) => inView(feed, tagsOf(t))

/** A tag as written after #: lower case, words joined by dashes. */
export const tagOf = (words: string) =>
  words
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
