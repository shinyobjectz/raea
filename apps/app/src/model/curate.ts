import { aboutKey, authorOf, foldTestRuns, heads, inProject, versionChain, type FeedEntry } from "./rules"
import type { Feed, Item, TestItem, World } from "./types"

/** What a person has said about one feed. Kept per viewer, never on the items: an agent can't see or change it. */
export interface FeedRules {
  /** chain roots pinned to the top; a pin follows its chain, so the newest version is what shows */
  pinned: string[]
  /** latest: one entry per version chain (the default); all: every version as its own entry */
  versions: "latest" | "all"
  /** fold repeat test runs with the same result into one row (the default), or one row per run */
  foldTests: boolean
  /** showing up too much: agents or named things whose items stay out of this feed */
  muted: Mute[]
  /** chain roots hidden from this feed, with every later version */
  hidden: string[]
  /** what the feed held each time the person consolidated it (model/consolidate.ts), oldest first */
  summaries: Summary[]
}

/** Everything a feed showed when the person consolidated it (Shane 11-12): one node on its timeline, at `at`, in place
 *  of the entries it holds (their keys, entryKey). A later one holds only what came after; a summary never holds
 *  another. */
export interface Summary {
  id: string
  at: string
  held: string[]
}

export type Mute = { kind: "agent"; agent: string } | { kind: "about"; about: string }

export const DEFAULT_RULES: FeedRules = { pinned: [], versions: "latest", foldTests: true, muted: [], hidden: [], summaries: [] }

/** Why an entry is out of the feed. */
export type HiddenReason =
  | { kind: "hidden" }
  | { kind: "muted-agent"; agent: string }
  | { kind: "muted-about"; about: string }
  | { kind: "older-version"; head: string }
  | { kind: "folded"; into: string }

export interface Curated {
  pinned: FeedEntry[]
  entries: FeedEntry[]
  hidden: { entry: FeedEntry; reason: HiddenReason }[]
  /** per entry id: the rules that put it where it is, for the feed's explain mode */
  why: Map<string, string[]>
}

export const entryKey = (e: FeedEntry) => (e.kind === "item" ? e.item.id : e.row.latest.id)

/** The chain root an item belongs to: what pins and hides are keyed by, so they survive new versions. */
export function rootOf(item: Item, byId: Map<string, Item>): string {
  return versionChain(item, byId)[0].id
}

/** A feed after the person's rules: pins on top, versions consolidated, mutes and hides taken out (and kept, with
 *  their reason, so the feed can show what it hid). Search and status filters apply after this. */
export function curateFeed(world: World, feed: Feed, rules: FeedRules): Curated {
  const byId = new Map(world.items.map((i) => [i.id, i]))
  const inFeed = world.items.filter((i) => inProject(feed, i, world.projects) && (!feed.types || feed.types.includes(i.type)))
  const why = new Map<string, string[]>()
  const hidden: Curated["hidden"] = []
  const note = (id: string, line: string) => why.set(id, [...(why.get(id) ?? []), line])

  // versions: the head of each chain, or every version
  const media = inFeed.filter((i) => i.type !== "test")
  const shownItems = rules.versions === "all" ? media : heads(media)
  if (rules.versions === "latest") {
    const headOf = new Map(shownItems.flatMap((h) => versionChain(h, byId).map((v) => [v.id, h.id] as const)))
    for (const i of media) {
      const head = headOf.get(i.id)
      if (head && head !== i.id) hidden.push({ entry: { kind: "item", item: i, when: i.when }, reason: { kind: "older-version", head } })
    }
    for (const h of shownItems) {
      const n = versionChain(h, byId).length
      if (n > 1) note(h.id, `newest of ${n} versions`)
    }
  }

  // test runs: folded by suite and result, or one row per run
  const tests = inFeed.filter((i): i is TestItem => i.type === "test")
  const rows = rules.foldTests ? foldTestRuns(tests) : tests.flatMap((t) => foldTestRuns([t]))
  for (const r of rows) {
    if (r.runs.length > 1) {
      note(r.latest.id, `${r.runs.length} runs folded: same result each time`)
      for (const run of r.runs.slice(0, -1)) hidden.push({ entry: { kind: "tests", row: { ...r, runs: [run], latest: run }, when: run.when }, reason: { kind: "folded", into: r.latest.id } })
    }
  }

  const all: FeedEntry[] = [
    ...shownItems.map((item) => ({ kind: "item" as const, item, when: item.when })),
    ...rows.map((row) => ({ kind: "tests" as const, row, when: row.latest.when })),
  ].sort((a, b) => b.when.localeCompare(a.when))

  const pinned: FeedEntry[] = []
  const entries: FeedEntry[] = []
  for (const e of all) {
    const item = e.kind === "item" ? e.item : e.row.latest
    const id = entryKey(e)
    const root = rootOf(item, byId)
    const agent = authorOf(item, world)
    const reason = ruleOut(item, root, agent?.id, rules)
    if (reason) {
      hidden.push({ entry: e, reason })
      continue
    }
    if (rules.pinned.includes(root)) {
      note(id, "pinned to the top")
      pinned.push(e)
    } else entries.push(e)
  }
  // pins keep the order they were pinned in
  pinned.sort((a, b) => rules.pinned.indexOf(rootOf(itemOf(a), byId)) - rules.pinned.indexOf(rootOf(itemOf(b), byId)))
  return { pinned, entries, hidden, why }
}

const itemOf = (e: FeedEntry) => (e.kind === "item" ? e.item : e.row.latest)

function ruleOut(item: Item, root: string, agent: string | undefined, rules: FeedRules): HiddenReason | null {
  if (rules.hidden.includes(root)) return { kind: "hidden" }
  for (const m of rules.muted) {
    if (m.kind === "agent" && m.agent === agent) return { kind: "muted-agent", agent: m.agent }
    if (m.kind === "about" && item.about.some((a) => aboutKey(a) === m.about)) return { kind: "muted-about", about: m.about }
  }
  return null
}
