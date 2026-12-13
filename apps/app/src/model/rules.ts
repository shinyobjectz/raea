import type { About, Agent, Feed, Item, Project, TestItem, World } from "./types"
import { isWithin } from "./tree"
import { STATUSES, type Status } from "./types"

/** The items an item replaces, oldest first, ending with the item itself. */
export function versionChain(item: Item, byId: Map<string, Item>): Item[] {
  const chain: Item[] = [item]
  const seen = new Set([item.id])
  let at = item
  while (at.replaces) {
    const prev = byId.get(at.replaces)
    if (!prev || seen.has(prev.id)) break
    chain.unshift(prev)
    seen.add(prev.id)
    at = prev
  }
  return chain
}

/** An item's version number: its place in the version chain, counted from 1. Never stored. */
export function versionNumber(item: Item, byId: Map<string, Item>): number {
  return versionChain(item, byId).length
}

/** Items no later version replaces: what the feed shows. */
export function heads(items: Item[]): Item[] {
  const replaced = new Set(items.flatMap((i) => (i.replaces ? [i.replaces] : [])))
  return items.filter((i) => !replaced.has(i.id))
}

export function statusRank(s: Status): number {
  return STATUSES.indexOf(s)
}

export function isStatus(s: string): s is Status {
  return (STATUSES as readonly string[]).includes(s)
}

/** One feed row of test runs: repeat runs with the same result fold into it. */
export interface TestRow {
  suite: string
  /** runs folded into this row, oldest first */
  runs: TestItem[]
  latest: TestItem
  passed: number
  total: number
}

function failures(t: TestItem): string {
  return t.checks
    .filter((c) => !c.pass)
    .map((c) => c.id)
    .sort()
    .join(",")
}

/** Folds test runs per suite: a run joins the row before it unless its result changed (a check starts failing, or is
 *  fixed), in which case it opens a new row. */
export function foldTestRuns(tests: TestItem[]): TestRow[] {
  const bySuite = new Map<string, TestItem[]>()
  for (const t of tests) bySuite.set(t.suite, [...(bySuite.get(t.suite) ?? []), t])
  const rows: TestRow[] = []
  for (const [suite, runs] of bySuite) {
    runs.sort((a, b) => a.when.localeCompare(b.when))
    let row: TestRow | undefined
    for (const run of runs) {
      if (row && failures(row.latest) === failures(run)) {
        row.runs.push(run)
        row.latest = run
      } else {
        row = { suite, runs: [run], latest: run, passed: 0, total: 0 }
        rows.push(row)
      }
      row.passed = run.checks.filter((c) => c.pass).length
      row.total = run.checks.length
    }
  }
  return rows
}

export type FeedEntry = { kind: "item"; item: Item; when: string } | { kind: "tests"; row: TestRow; when: string }

/** Home's feed (project "*") is every channel's; any other feed is its own channel's and its subprojects' (tree.ts: a
 *  parent's feed takes in everything below it). */
export const HOME = "*"
export const inProject = (feed: Feed, item: Item, projects: readonly Pick<Project, "id" | "parent">[] = []) =>
  feed.project === HOME || item.project === feed.project || (!!item.project && isWithin(item.project, feed.project, projects))

/** A feed's entries, newest first: the head of each version chain, and test runs folded into rows. */
export function feedEntries(world: World, feed: Feed): FeedEntry[] {
  const inFeed = world.items.filter((i) => inProject(feed, i, world.projects) && (!feed.types || feed.types.includes(i.type)))
  const tests = inFeed.filter((i): i is TestItem => i.type === "test")
  const entries: FeedEntry[] = [
    ...heads(inFeed.filter((i) => i.type !== "test")).map((item) => ({ kind: "item" as const, item, when: item.when })),
    ...foldTestRuns(tests).map((row) => ({ kind: "tests" as const, row, when: row.latest.when })),
  ]
  return entries.sort((a, b) => b.when.localeCompare(a.when))
}

/** A named thing an item is about, as one key: the composition, and the Sequence when there is one. */
export function aboutKey(a: About): string {
  return a.sequence ? `${a.composition} › ${a.sequence}` : a.composition
}

/** The agent behind an item, from the connection it was posted on. */
export function authorOf(item: Item, world: World): Agent | undefined {
  // a session outside raea names itself (docs/agents.feature A3b), over any connection it borrowed
  if (item.by?.name) return posterAgent(item.by)
  const conn = world.connections.find((c) => c.id === item.connection)
  return conn && world.agents.find((a) => a.id === conn.agent)
}

/** An outside poster as an author: its name, role and colour, with no session in raea behind it (its id says so). */
export function posterAgent(by: NonNullable<Item["by"]>): Agent {
  const hue = by.hue ?? [...by.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8
  return { id: `by:${by.name}`, name: by.name, role: by.role ?? "", hue }
}

/** What an agent is doing, as the feed sees it: working (its ACP connection has a run going), waiting (it asked the
 *  person something, an artifact still posted with no answer), or idle. Working wins over waiting. */
export type AgentState = "working" | "waiting" | "idle"

/** One session's own state, for its row in the sidebar (Shane 11-09: chats "just keep running always even when the
 *  agent isnt running"): working only while that session's turn runs, waiting while something it posted asks the
 *  person, else idle. Every chat on one provider is the same member, so the member's state (agentState) would turn
 *  every chat's mark whenever any one of them works. */
export function sessionState(world: World, items: Item[], conn: string): AgentState {
  if (world.connections.find((c) => c.id === conn)?.working) return "working"
  const asked = items.some((i) => (i.type === "artifact" || i.type === "ask" || i.type === "board") && i.status === "posted" && i.connection === conn)
  return asked ? "waiting" : "idle"
}

export function agentState(world: World, items: Item[], agent: string): AgentState {
  if (world.connections.some((c) => c.agent === agent && c.working)) return "working"
  return askingAgents(world, items).has(agent) ? "waiting" : "idle"
}

// the agents with an ask, an artifact or a board still posted, by the items they're read from and how many connections
// there were then (a connection made later may be an asker's): an agent's mark is on every card, each asking this
const asking = new WeakMap<Item[], { connections: number; agents: ReadonlySet<string> }>()
function askingAgents(world: World, items: Item[]): ReadonlySet<string> {
  const had = asking.get(items)
  if (had && had.connections === world.connections.length) return had.agents
  const agentOf = new Map(world.connections.map((c) => [c.id, c.agent]))
  const agents = new Set<string>()
  for (const i of items) if ((i.type === "artifact" || i.type === "ask" || i.type === "board") && i.status === "posted" && i.connection) {
    const a = agentOf.get(i.connection)
    if (a) agents.add(a)
  }
  asking.set(items, { connections: world.connections.length, agents })
  return agents
}

/** agentState as it was before the cache (rules.test.ts checks the two agree) */
export function agentStateUncached(world: World, items: Item[], agent: string): AgentState {
  if (world.connections.some((c) => c.agent === agent && c.working)) return "working"
  const asked = items.some((i) => (i.type === "artifact" || i.type === "ask" || i.type === "board") && i.status === "posted" && world.connections.find((c) => c.id === i.connection)?.agent === agent)
  return asked ? "waiting" : "idle"
}

/** Projects that link a library. */
export function linkedBy(world: World, library: string): string[] {
  return world.projects.filter((p) => p.libraries.includes(library)).map((p) => p.id)
}

/** Parts can be picked only in frames raea rendered. */
export function canPick(item: Item): boolean {
  return item.media.length > 0 && item.media.every((m) => m.raeaMade)
}

/** A test passes when no check fails, or, for a critique, when no P0 or P1 is left (P2 and P3 go to polish). */
export const passes = (t: TestItem) => t.checks.every((c) => c.pass || c.rank === "P2" || c.rank === "P3")

/** A critique's open findings by rank, "1 P1 · 2 P2", or "" when it ranks none (a plain test run). */
export function rankSummary(t: TestItem): string {
  return (["P0", "P1", "P2", "P3"] as const)
    .map((p) => [p, t.checks.filter((c) => !c.pass && c.rank === p).length] as const)
    .filter(([, n]) => n)
    .map(([p, n]) => `${n} ${p}`)
    .join(" · ")
}
