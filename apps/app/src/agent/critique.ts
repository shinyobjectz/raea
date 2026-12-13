// Critiques and polish (docs/craft-system.md, phase 5; `raea guide critique`). An agent's render is measured by
// `raea check`, judged by the decision model and written up on the feed's host (POST /host/critique); the result is a test
// item whose checks are the findings ranked P0-P3. Each new critique of the same piece replaces the last, so a gate
// linked to it follows the newest. Polish revises the composition from the latest critique's open issues
// (POST /host/make), posts the next version and critiques that.
import { deliver } from "@/acp/session"
import type { PlanEdit } from "@raea/task"
import { latest } from "@/brief/format"
import { world } from "@/model/data"
import { passes } from "@/model/rules"
import type { Agent, Check, Comment, Item, PlayItem, TestItem, WatchItem } from "@/model/types"
import { editPlan, planOf } from "@/plan/plans"

export interface CritiqueDeps {
  items: () => Item[]
  brief: () => string
  setBrief: (src: string) => void
  updateItem: (id: string, f: (i: Item) => Item) => void
  addItem: (item: Item) => void
  setWorking: (agent: string, on?: string) => void
  /** the project's review agent, when there is one: the critique's findings become its comments on the render */
  reviewer?: (project: string) => Agent
}

async function host<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(await res.text())
  return (await res.json()) as T
}

const agentOf = (item: Item) => {
  const conn = world.connections.find((c) => c.id === item.connection)
  return conn && world.agents.find((a) => a.id === conn.agent)
}

/** an agent's render can be critiqued (critiqueItem): one a connection made, of a video or a game */
export const canCritique = (item: Item) => !!agentOf(item) && ((item.type === "watch" && item.media.some((m) => m.kind === "video")) || (item.type === "play" && !!item.source))

/** the first version of a piece: critiques of every version share its suite */
function root(item: Item, items: Item[]): Item {
  let cur = item
  for (let guard = 0; guard < 50 && cur.replaces; guard++) cur = items.find((i) => i.id === cur.replaces) ?? cur
  return cur
}
export const suiteOf = (item: Item, items: Item[]) => `critique: ${root(item, items).title}`

/** The newest critique of a piece (of any of its versions). */
export function latestCritique(item: Item, items: Item[]): TestItem | undefined {
  const suite = suiteOf(item, items)
  const runs = items.filter((i): i is TestItem => i.type === "test" && i.suite === suite)
  const first = runs.find((r) => !r.replaces || !runs.some((x) => x.id === r.replaces))
  const id = first && latest(first.id, runs)
  return runs.find((r) => r.id === id)
}

/** The gate for a piece, in the project's plan: the task "<title> passes check and critique", held by the agent
 *  that made it, tagged gate and pointing at the newest critique (its ITEM), in the stage of its render task. */
function gate(project: string, item: Item, items: Item[], critique: string, agent: string): PlanEdit[] {
  const plan = planOf(project)
  const name = root(item, items).title
  const existing = plan.tasks.find((t) => t.tags.includes("gate") && /passes check and critique/i.test(t.text) && t.text.startsWith(name))
  if (existing) return [{ op: "set", ref: existing.ref, item: critique }]
  const ids = new Set([item.id, root(item, items).id])
  const stage = plan.tasks.find((t) => t.item && ids.has(t.item))?.stage || [...plan.entries].reverse().find((e) => !e.state)?.text
  return [{ op: "add", title: `${name} passes check and critique`, ...(stage && { under: stage }), agents: [agent], tags: ["gate"], item: critique }]
}

/** Posts a critique of a render, or of a game played live: a test item made at once, filled in when the host answers. */
export async function critiqueItem(d: CritiqueDeps, item: WatchItem | PlayItem, after?: { previous: { tsx: string; causes: string[] }; gamed: string[] }): Promise<TestItem | undefined> {
  const agent = agentOf(item)
  const video = item.type === "watch" ? item.media.find((m) => m.kind === "video") : undefined
  const game = item.type === "play" ? item.source : undefined
  if (!agent || !(video || game)) return
  const items = d.items()
  const prev = latestCritique(item, items)
  const id = `i-critique-${Date.now().toString(36)}`
  const test: TestItem = {
    id,
    type: "test",
    title: `Critique of ${item.title}`,
    project: item.project,
    status: "making",
    suite: suiteOf(item, items),
    of: item.id,
    ...(prev ? { replaces: prev.id } : {}),
    about: item.about,
    when: new Date().toISOString(),
    notes: [],
    media: [],
    component: { template: "results" },
    connection: item.connection,
    checks: [],
  }
  d.addItem(test)
  try {
    editPlan(item.project, gate(item.project, item, items, id, agent.id)).catch((e: Error) => console.warn(`the gate wasn't written to the plan: ${e.message}`))
  } catch (e) {
    console.warn(`no gate for ${item.title}: ${(e as Error).message}`)
  }
  d.setWorking(agent.id, `Critiquing ${item.title}`)
  const what = game ? `raea play ${game}` : `raea check ${video!.path}`
  deliver(item.connection, { sessionUpdate: "tool_call", toolCallId: `check-${id}`, title: what, kind: "execute", status: "in_progress", rawInput: game ? { game } : { video: video!.path } })
  try {
    const board = items.find((i) => i.type === "board" && i.project === item.project && i.status === "done")
    const out = await host<{ findings: Check[]; strongest?: string; note?: string }>("/host/critique", {
      project: item.project,
      brief: d.brief(),
      title: item.title,
      // a game is played live by the host and measured (host/playcheck.ts), never a video in its place
      ...(game && item.type === "play" ? { game, controls: item.controls, ...after } : { media: video!.path }),
      board: board?.type === "board" ? board.text : undefined,
    })
    const done: TestItem = { ...test, status: "posted", checks: out.findings, strongest: out.strongest }
    d.updateItem(id, () => done)
    const open = out.findings.filter((c) => !c.pass)
    // the findings also go into the render's review, as the review agent's comments at their moments
    const critic = d.reviewer?.(item.project)
    if (critic) {
      const by = { kind: "agent" as const, agent: critic.id }
      const comments: Comment[] = open.map((c, n) => ({
        id: `cm-${id}-${n}`,
        text: (c.fix ? `${c.name}. ${c.fix}` : c.name).replace(/^\p{Ll}/u, (x) => x.toUpperCase()),
        author: by,
        when: new Date().toISOString(),
        ...(typeof c.at === "number" ? { pin: { kind: "time" as const, t: c.at } } : {}),
        ...(c.rank ? { rank: c.rank } : {}),
      }))
      // a new critique of the same render replaces the critic's open comments; resolved ones and people's stay
      d.updateItem(item.id, (i) => ({ ...i, comments: [...(i.comments ?? []).filter((x) => x.author.kind !== "agent" || x.author.agent !== critic.id || x.resolved), ...comments] }))
    }
    deliver(
      item.connection,
      { sessionUpdate: "tool_call_update", toolCallId: `check-${id}`, status: "completed", rawOutput: { findings: open.map((c) => `${c.rank} ${c.name}`) } },
      { sessionUpdate: "tool_call", toolCallId: `post-${id}`, title: `feed_post ${test.title}`, kind: "other", status: "completed", rawInput: { type: "test", of: item.id }, rawOutput: { item: id } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: out.note ?? (passes(done) ? `${item.title} passes.` : `${item.title} has ${open.length} things to fix.`) } },
    )
    return done
  } catch (e) {
    d.updateItem(id, (i) => ({ ...i, status: "seen", checks: [{ id: "error", name: `The critique didn't run: ${(e as Error).message.slice(0, 200)}`, pass: false }] }) as Item)
    deliver(item.connection, { sessionUpdate: "tool_call_update", toolCallId: `check-${id}`, status: "failed" })
  } finally {
    d.setWorking(agent.id)
  }
}

/** Polish: the composition revised from the latest critique's open issues, rendered as the next version, and critiqued. */
export async function polish(d: CritiqueDeps, item: WatchItem): Promise<WatchItem | undefined> {
  const agent = agentOf(item)
  const critique = latestCritique(item, d.items())
  if (!agent || !item.source || !critique) return
  const issues = critique.checks.filter((c) => !c.pass)
  d.setWorking(agent.id, `Polishing ${item.title}`)
  let next: WatchItem
  try {
    const out = await host<{ tsx: string; thought?: string; fixed: string[]; kept: { id: string; why: string }[]; reply?: string; render: { media: string; duration: number } }>("/host/make", {
      op: "revise",
      project: item.project,
      brief: d.brief(),
      tsx: item.source,
      issues,
      strongest: critique.strongest,
    })
    const n = d.items().filter((i) => i.type === "watch" && suiteOf(i, d.items()) === suiteOf(item, d.items())).length + 1
    next = {
      ...item,
      id: `${root(item, d.items()).id}-v${n}`,
      title: `${root(item, d.items()).title}, v${n}`,
      status: "posted",
      replaces: item.id,
      when: new Date().toISOString(),
      notes: [],
      source: out.tsx,
      duration: out.render.duration,
      media: [{ ...item.media.find((m) => m.kind === "video")!, path: out.render.media }],
    }
    d.addItem(next)
    deliver(
      item.connection,
      ...(out.thought ? [{ sessionUpdate: "agent_thought_chunk" as const, content: { type: "text" as const, text: out.thought } }] : []),
      { sessionUpdate: "tool_call", toolCallId: `post-${next.id}`, title: `feed_post ${next.title}`, kind: "other", status: "completed", rawInput: { type: "watch", replaces: item.id, fixed: out.fixed, kept: out.kept }, rawOutput: { item: next.id } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: out.reply ?? `Posted ${next.title}.` } },
    )
  } finally {
    d.setWorking(agent.id)
  }
  await critiqueItem(d, next)
  return next
}

/** A game's polish: revised from its play critique's P1s (one round), checked by a live play, posted as the next
 *  version and played and critiqued again. Its P2s (clef's weak) stay for the person. */
export async function polishPlay(d: CritiqueDeps, item: PlayItem): Promise<PlayItem | undefined> {
  const agent = agentOf(item)
  const critique = latestCritique(item, d.items())
  if (!agent || !item.source || !critique) return
  const issues = critique.checks.filter((c) => !c.pass && (c.rank === "P0" || c.rank === "P1"))
  if (!issues.length) return
  d.setWorking(agent.id, `Polishing ${item.title}`)
  let next: PlayItem
  let gamed: string[] = []
  try {
    const out = await host<{ tsx: string; thought?: string; fixed: string[]; gamed: string[]; reply?: string; play: { controls: PlayItem["controls"] } }>("/host/make", {
      op: "revise-play",
      project: item.project,
      brief: d.brief(),
      tsx: item.source,
      issues,
    })
    const n = d.items().filter((i) => i.type === "play" && suiteOf(i, d.items()) === suiteOf(item, d.items())).length + 1
    next = {
      ...item,
      id: `${root(item, d.items()).id}-v${n}`,
      title: `${root(item, d.items()).title}, v${n}`,
      status: "posted",
      replaces: item.id,
      when: new Date().toISOString(),
      notes: [],
      source: out.tsx,
      controls: out.play.controls.length ? out.play.controls : item.controls,
    }
    gamed = out.gamed
    d.addItem(next)
    deliver(
      item.connection,
      ...(out.thought ? [{ sessionUpdate: "agent_thought_chunk" as const, content: { type: "text" as const, text: out.thought } }] : []),
      { sessionUpdate: "tool_call", toolCallId: `post-${next.id}`, title: `feed_post ${next.title}`, kind: "other", status: "completed", rawInput: { type: "play", replaces: item.id, fixed: out.fixed }, rawOutput: { item: next.id } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: out.reply ?? `Posted ${next.title}.` } },
    )
  } finally {
    d.setWorking(agent.id)
  }
  // its critique looks at what changed for the player since this version, and carries what the polish gamed
  await critiqueItem(d, next, { previous: { tsx: item.source, causes: issues.map((c) => c.cause ?? c.name) }, gamed })
  return next
}
