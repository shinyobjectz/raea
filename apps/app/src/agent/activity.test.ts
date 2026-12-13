import { describe, expect, it, vi } from "vitest"
import type { Connection } from "@/model/types"

// onTurn stood in for: the test drives the turns a session would report
type Turn = (connection: string, busy: boolean, asked: string) => void
const listeners = new Set<Turn>()
vi.mock("@/acp/session", () => ({ onTurn: (fn: Turn) => (listeners.add(fn), () => void listeners.delete(fn)) }))
const turn = (c: string, busy: boolean, asked = "") => listeners.forEach((f) => f(c, busy, asked))

const { trackTurns, turnLabel } = await import("./activity")

describe("trackTurns", () => {
  it("working only while the turn runs, labelled with what was asked", () => {
    const conns: Connection[] = [{ id: "c1", agent: "a1", project: "p1" }]
    let changes = 0
    const stop = trackTurns(() => conns, () => changes++)
    expect(conns[0].working).toBeUndefined()
    turn("c1", true, "Make the 9:16 cut\nwith the new end card")
    expect(conns[0].working?.on).toBe("Make the 9:16 cut with the new end card")
    turn("c1", false)
    expect(conns[0].working).toBeUndefined()
    expect(changes).toBe(2)
    stop()
    turn("c1", true, "after stop")
    expect(conns[0].working).toBeUndefined()
  })

  it("a feed flow's own working state is left to the flow", () => {
    const conns: Connection[] = [{ id: "c1", agent: "a1", project: "p1", working: { since: "x", on: "Storyboarding the cut" } }]
    const stop = trackTurns(() => conns, () => {})
    turn("c1", true, "a prompt inside the flow")
    expect(conns[0].working?.on).toBe("Storyboarding the cut")
    turn("c1", false)
    expect(conns[0].working?.on).toBe("Storyboarding the cut")
    stop()
  })

  it("an unknown connection changes nothing", () => {
    let changes = 0
    const stop = trackTurns(() => [], () => changes++)
    turn("nope", true, "hi")
    expect(changes).toBe(0)
    stop()
  })
})

describe("turnLabel", () => {
  it("one line, cut at 60 characters, never empty", () => {
    expect(turnLabel("")).toBe("Answering")
    expect(turnLabel("x".repeat(80))).toHaveLength(60)
  })
})
