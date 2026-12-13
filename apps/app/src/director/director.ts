// raea's part in shaping a project (docs/craft-system.md, C and E), posting as raea itself (raea docs/agents.feature
// A2b): it asks two or three questions a round on an ask card, writes the answers into the brief (what it inferred marked assumed), then makes each storyboarded
// deliverable's .board and holds the work behind a :gate: task until the person approves it. Its tasks are the
// project's plan's (raea docs/plan.feature), each under its stage, held by raea and pointing at the card it waits
// on. Its thinking runs on void's host (POST /host/director); everything it makes lands in the feed.
import { useCallback, useEffect, useRef } from "react"
import type { Plan, PlanEdit } from "@raea/task"
import { boardText, type Board } from "@/brief/board"
import { BOARDED, direction, linkBoard, parseBrief, setDeliverable, setDirection, setFact, settledLook } from "@/brief/format"
import type { AskItem, BoardItem, Direction, DirectionDeal, Item, PlayItem, Question, WatchItem } from "@/model/types"
import { openSession } from "@/model/agents"
import { editPlan, planOf } from "@/plan/plans"
import { useStore } from "@/store"
import { myName } from "@/lib/me"

interface Shaped {
  note?: string
  questions?: Question[]
  facts?: Record<string, { value: string; assumed: boolean }>
  deliver?: { name: string; specs: string[] } | null
}

export const SHAPE_TASK = "Shape the brief"
const FACTS = ["audience", "believe", "mode", "voice"]

async function host<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/host/director", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(await res.text())
  return (await res.json()) as T
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "piece"

/** The plan task that waits on an item (its ITEM). */
const waitingOn = (plan: Plan, item: string) => plan.tasks.find((t) => t.item === item)

export function useDirector(project: string) {
  const { briefs, setBrief, addItem, updateItem, director, setWorking, byId, correct, critique } = useStore()
  // the brief as the Director last wrote it: its replies land after renders, so it edits the newest text
  const brief = useRef(briefs[project] ?? "")
  useEffect(() => {
    brief.current = briefs[project] ?? ""
  }, [briefs, project])
  const write = useCallback(
    (f: (src: string) => string) => {
      brief.current = f(brief.current)
      setBrief(project, brief.current)
    },
    [project, setBrief],
  )
  /** Changes to the project's plan, made from it as it is now; a change it can't make is said, not thrown. */
  const plan = useCallback(
    (f: (plan: Plan) => PlanEdit[]) => {
      try {
        const edits = f(planOf(project))
        if (edits.length) editPlan(project, edits).catch((e: Error) => console.warn(`raea's task wasn't written to the plan: ${e.message}`))
      } catch (e) {
        console.warn(`raea's task: ${(e as Error).message}`)
      }
    },
    [project],
  )
  /** A task of raea's own, under its stage (at the plan's top level with none). */
  const raeaTask = useCallback((under: string | undefined, title: string, more: { tags?: string[]; item?: string } = {}): PlanEdit => ({ op: "add", title, ...(under && { under }), agents: [director(project).id], ...more }), [director, project])

  const post = useCallback(
    <T extends Item>(fields: Omit<T, "id" | "project" | "status" | "about" | "when" | "notes" | "media" | "component" | "connection"> & Partial<Pick<T, "notes" | "media" | "component">>, id: string): T => {
      const d = director(project)
      const connection = openSession(d.id, project).id
      const item = { id, project, status: "posted", about: [], when: new Date().toISOString(), notes: [], media: [], component: { template: "default" }, connection, ...fields } as unknown as T
      addItem(item)
      return item
    },
    [addItem, director, project],
  )

  const shapeTask = () => planOf(project).tasks.find((t) => /^shape the brief/i.test(t.text))

  /** Storyboards: one per timed deliverable in a storyboarded mode that has none, each behind a gate. */
  const makeBoards = useCallback(async () => {
    const b = parseBrief(brief.current)
    if (!b.modes.some((m) => BOARDED.includes(m))) return
    for (const d of b.deliver.filter((x) => !x.board)) {
      const file = `${slug(d.name)}.board`
      const d0 = director(project)
      setWorking(d0.id, `Storyboarding ${d.name}`)
      try {
        const out = await host<Board>({ op: "board", project, brief: brief.current, deliverable: [d.name, ...d.specs].join(" · ") })
        const item = post<BoardItem>({ type: "board", title: out.title || `${d.name} storyboard`, file, deliverable: d.name, text: boardText(out) }, `i-board-${slug(d.name)}-${Date.now().toString(36)}`)
        write((src) => linkBoard(src, parseBrief(src).deliver.find((x) => x.name === d.name)!.line, file))
        plan(() => [raeaTask("Plan", `${d.name} storyboard approved`, { tags: ["gate"], item: item.id }), raeaTask("Make", `Render ${d.name}`)])
      } finally {
        setWorking(d0.id)
      }
    }
  }, [director, plan, post, project, raeaTask, setWorking, write])

  /** The deliverable a direction is still open for: a timed one in a storyboarded mode with no board, when the brief
   *  has neither a ## Look nor a ## Direction. A deliverable inside a settled look skips the deal. */
  const openDirection = () => {
    const b = parseBrief(brief.current)
    if (settledLook(b) || direction(b) || !b.modes.some((m) => BOARDED.includes(m))) return undefined
    return b.deliver.find((x) => !x.board)
  }

  /** The directions' pick card: five to seven derived, three dealt by the seed, each with a real raea frame. */
  const pickCard = (deal: DirectionDeal, d: { id: string }, replaces?: string) => {
    const options = deal.dealt.map((i) => deal.directions[i].name)
    const images = Object.fromEntries(deal.dealt.map((i) => [deal.directions[i].name, deal.frames[i]]))
    const item = post<AskItem>(
      {
        type: "ask",
        title: `Pick a direction for ${deal.deliverable}`,
        round: 0,
        questions: [{ key: "direction", ask: `Which direction should ${deal.deliverable} take?`, options, guess: options[0], images }],
        direction: deal,
        ...(replaces ? { replaces } : {}),
      },
      `i-direction-${slug(deal.deliverable)}-${Date.now().toString(36)}`,
    )
    updateItem(item.id, (i) => ({ ...i, notes: [{ id: `n-${item.id}`, text: `Three of the ${deal.directions.length} directions I see for ${deal.deliverable}, each drawn as a real frame. Deal again for a different three.`, author: { kind: "agent", agent: d.id }, when: item.when }] }))
    return item
  }

  const dealDirections = useCallback(async () => {
    const del = openDirection()
    if (!del) return false
    const d = director(project)
    setWorking(d.id, `Finding directions for ${del.name}`)
    try {
      const seed = "1"
      const out = await host<Omit<DirectionDeal, "deliverable">>({ op: "directions", project, brief: brief.current, deliverable: [del.name, ...del.specs].join(" · "), seed })
      const item = pickCard({ ...out, deliverable: del.name }, d)
      plan(() => [raeaTask("Plan", `${del.name} direction picked`, { tags: ["gate"], item: item.id })])
    } finally {
      setWorking(d.id)
    }
    return true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [director, plan, post, project, raeaTask, setWorking])

  /** Deal again: the same directions, the next seed, three again (a new card replacing the last). */
  const dealAgain = useCallback(
    async (ask: AskItem) => {
      const deal = ask.direction!
      const d = director(project)
      const seed = String(Number(deal.seed) + 1)
      setWorking(d.id, `Dealing again for ${deal.deliverable}`)
      try {
        const out = await host<{ dealt: number[]; frames: Record<number, string> }>({ op: "deal", project, brief: brief.current, directions: deal.directions, seed, seen: Object.keys(deal.frames).map(Number) })
        const next = pickCard({ ...deal, seed, dealt: out.dealt, frames: { ...deal.frames, ...out.frames } }, d, ask.id)
        plan((p) => {
          const gate = waitingOn(p, ask.id)
          return gate ? [{ op: "set", ref: gate.ref, item: next.id }] : []
        })
        return next
      } finally {
        setWorking(d.id)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [director, plan, project, setWorking, updateItem],
  )

  /** One round: questions become an ask card the shaping task points at; facts are written into the brief. */
  const round = useCallback(
    async (n: number, answers: { key: string; ask: string; answer: string; kept: boolean }[]) => {
      const d = director(project)
      setWorking(d.id, n === 1 ? "Reading the brief" : "Reading your answers")
      let out: Shaped
      try {
        out = await host<Shaped>({ op: "shape", project, brief: brief.current, round: n, answers })
      } finally {
        setWorking(d.id)
      }
      if (out.questions?.length && n <= 2) {
        const item = post<AskItem>({ type: "ask", title: `Shaping the brief, round ${n}`, round: n, questions: out.questions.slice(0, 3) }, `i-ask-${project}-${n}-${Date.now().toString(36)}`)
        if (out.note) updateItem(item.id, (i) => ({ ...i, notes: [{ id: `n-${item.id}`, text: out.note!, author: { kind: "agent", agent: d.id }, when: item.when }] }))
        plan(() => {
          const t = shapeTask()
          return t ? [{ op: "set", ref: t.ref, item: item.id }] : []
        })
        return
      }
      write((src) => {
        let s = src
        for (const key of FACTS) {
          const f = out.facts?.[key]
          if (f?.value) s = setFact(s, key, f.value, f.assumed)
        }
        const placeholder = parseBrief(s).deliver.find((x) => /^the first thing it makes$/i.test(x.name))
        if (out.deliver?.name && placeholder) s = setDeliverable(s, placeholder.line, out.deliver.name, out.deliver.specs ?? [])
        return s
      })
      // the shaping task is done (one that points at an ask card stands where the card does)
      plan(() => {
        const t = shapeTask()
        return t && !t.item ? [{ op: "state", ref: t.ref, state: "done" }] : []
      })
      // an open look gets its directions first; the storyboard follows the pick
      if (!(await dealDirections())) await makeBoards()
    },
    [dealDirections, director, makeBoards, plan, post, project, setWorking, updateItem, write],
  )

  const shape = useCallback(() => {
    // in the plan's first stage, or at its top level when it has none
    if (!shapeTask())
      plan((p) => {
        const stage = p.entries.find((e) => !e.state)?.text
        return [raeaTask(stage, SHAPE_TASK)]
      })
    return round(1, [])
  }, [plan, raeaTask, round])

  /** The person's pick: written to the brief as ## Direction (or their own words, when they gave them), the gate
   *  opens, and the storyboard is made to follow it. */
  const pick = useCallback(
    async (ask: AskItem, answer: string) => {
      const deal = ask.direction!
      const chosen: Direction | undefined = deal.directions.find((x) => x.name === answer)
      const frame = chosen && Object.entries(deal.frames).find(([i]) => deal.directions[Number(i)] === chosen)?.[1]
      const text = chosen
        ? [
            `${chosen.name}: ${chosen.idea}`,
            "",
            `- palette: ground ${chosen.palette.ground} · ink ${chosen.palette.ink} · accent ${chosen.palette.accent}`,
            `- type: ${chosen.type.display} for headlines, ${chosen.type.text} for small type`,
            `- layout: ${chosen.layout}`,
            ...(chosen.camera ? [`- camera: ${chosen.camera}`] : []),
            ...(frame ? [`- frame: ${frame}`] : []),
          ].join("\n")
        : answer
      updateItem(ask.id, (i) => ({ ...i, status: "done", answers: { direction: answer } }) as Item)
      write((src) => setDirection(src, text))
      plan((p) => {
        const gate = waitingOn(p, ask.id)
        return gate ? [{ op: "state", ref: gate.ref, state: "done" }] : []
      })
      await makeBoards()
    },
    [makeBoards, plan, updateItem, write],
  )

  /** The person's answers to an ask card: sent back, and the next round asked. */
  const answer = useCallback(
    (ask: AskItem, answers: Record<string, string>) => {
      updateItem(ask.id, (i) => ({ ...i, status: "done", answers }) as Item)
      const all = [...byId.values()]
        .filter((i): i is AskItem => i.type === "ask" && i.project === project && i.id !== ask.id && !!i.answers)
        .concat({ ...ask, answers })
        .flatMap((a) => a.questions.map((q) => ({ key: q.key, ask: q.ask, answer: a.answers![q.key] ?? q.guess, kept: (a.answers![q.key] ?? q.guess) === q.guess })))
      return round(ask.round + 1, all)
    },
    [byId, project, round, updateItem],
  )

  /** Approving a storyboard opens its gate; a note asks for the next version, which replaces it. */
  /** The first version: once the board is approved, the Director writes the composition from it and the brief's
   *  direction, raea renders it, it's posted on the deliverable's Render task, and the critique follows. */
  const makeFirst = useCallback(
    async (board: BoardItem) => {
      const d = director(project)
      const del = parseBrief(brief.current).deliver.find((x) => x.name === board.deliverable)
      setWorking(d.id, `Making ${board.deliverable}`)
      let item: WatchItem | PlayItem
      try {
        const res = await fetch("/host/make", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "compose", project, brief: brief.current, deliverable: [board.deliverable, ...(del?.specs ?? [])].join(" · "), board: board.text }),
        })
        if (!res.ok) throw new Error(await res.text())
        const out = (await res.json()) as { tsx: string; reply?: string; render?: { media: string; duration: number }; play?: { controls: PlayItem["controls"] } }
        const id = `i-${slug(board.deliverable)}-${Date.now().toString(36)}`
        const notes = out.reply ? [{ id: `n-${id}`, text: out.reply, author: { kind: "agent" as const, agent: d.id }, when: new Date().toISOString() }] : []
        // a game is posted to play live on the stage, never as a video of it
        item = out.play
          ? post<PlayItem>({ type: "play", title: board.deliverable, game: board.deliverable, controls: out.play.controls, source: out.tsx, media: [], component: { template: "play" }, notes }, id)
          : post<WatchItem>(
              {
                type: "watch",
                title: board.deliverable,
                duration: out.render!.duration,
                source: out.tsx,
                media: [{ library: "l-renders", path: out.render!.media, kind: "video", storage: "local", raeaMade: true }],
                component: { template: "review" },
                notes,
              },
              id,
            )
        plan((p) => {
          const task = p.tasks.find((t) => t.text.startsWith(`Render ${board.deliverable}`))
          return task ? [{ op: "state", ref: task.ref, state: "done", item: item.id }] : []
        })
      } finally {
        setWorking(d.id)
      }
      // a game's critique is a live play on the host (host/playcheck.ts), never the video critique
      critique(item.id)
      return item
    },
    [critique, director, plan, post, project, setWorking],
  )

  const approve = useCallback(
    async (board: BoardItem) => {
      updateItem(board.id, (i) => ({ ...i, status: "done" }))
      return makeFirst(board)
    },
    [makeFirst, updateItem],
  )
  const revise = useCallback(
    async (board: BoardItem, note: string) => {
      const d = director(project)
      updateItem(board.id, (i) => ({ ...i, status: "seen", notes: [...i.notes, { id: `n-${Date.now()}`, text: note, author: { kind: "person", name: myName() }, when: new Date().toISOString() }] }))
      correct(board.id, note)
      setWorking(d.id, `Revising ${board.deliverable}`)
      try {
        const out = await host<Board>({ op: "board", project, brief: brief.current, deliverable: board.deliverable, note, previous: board.text })
        const next = post<BoardItem>({ type: "board", title: out.title || board.title, file: board.file, deliverable: board.deliverable, text: boardText(out), replaces: board.id }, `i-board-${slug(board.deliverable)}-${Date.now().toString(36)}`)
        plan((p) => {
          const gate = waitingOn(p, board.id)
          return gate ? [{ op: "set", ref: gate.ref, item: next.id }] : []
        })
      } finally {
        setWorking(d.id)
      }
    },
    [correct, director, plan, post, project, setWorking, updateItem],
  )

  return { shape, answer, approve, revise, pick, dealAgain, dealDirections, makeFirst }
}
