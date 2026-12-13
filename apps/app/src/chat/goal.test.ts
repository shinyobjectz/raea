import { describe, expect, it } from "vitest"
import { goalCheck, goalCommand, goalLine, goalStart, MAX_CHECKS, metIn, newGoal, nextStep } from "./goal"

describe("/goal in a chat (Shane 11-14)", () => {
  it("reads the composer's words: a goal, clear, or alone to resume; anything else isn't /goal", () => {
    expect(goalCommand("/goal the tests pass")).toEqual({ op: "set", text: "the tests pass" })
    expect(goalCommand("  /goal  every shot\nis lit ")).toEqual({ op: "set", text: "every shot\nis lit" })
    expect(goalCommand("/goal clear")).toEqual({ op: "clear" })
    expect(goalCommand("/goal")).toEqual({ op: "resume" })
    expect(goalCommand("/goals")).toBeNull()
    expect(goalCommand("set a /goal")).toBeNull()
  })
  it("a reply's GOAL MET line closes it, however the agent dresses it", () => {
    expect(metIn("Done.\nGOAL MET: 12/12 pass")).toBe("12/12 pass")
    expect(metIn("**GOAL MET:** the render is posted")).toBe("the render is posted")
    expect(metIn("The goal isn't met yet")).toBeNull()
  })
  it("each stop asks for a check until it's met; Stop, a closed session or the cap pauses it", () => {
    const g = newGoal("the tests pass", "2026-11-14T00:00:00Z")
    const one = nextStep(g, { reply: "Fixed two of three.", stopped: false })!
    expect(one.goal.checks).toBe(1)
    expect(one.ask).toBe(goalCheck(one.goal))
    expect(nextStep(one.goal, { reply: "GOAL MET: 3/3", stopped: false })!.goal).toMatchObject({ how: "3/3" })
    expect(nextStep(one.goal, { reply: "", stopped: true })!.goal).toMatchObject({ why: "You stopped it" })
    expect(nextStep(one.goal, { reply: "", stopped: false, closed: "it quit" })!.goal.why).toMatch(/it quit/)
    const capped = nextStep({ ...g, checks: MAX_CHECKS }, { reply: "", stopped: false })!
    expect([capped.ask, !!capped.goal.paused]).toEqual([undefined, true])
    // met or paused, nothing more is asked
    expect(nextStep({ ...g, met: "x" }, { reply: "", stopped: false })).toBeNull()
    expect(nextStep(undefined, { reply: "", stopped: false })).toBeNull()
  })
  it("its turns draw as a line of their own", () => {
    const g = newGoal("the tests pass")
    expect(goalLine(goalStart(g))).toBe("Goal set: the tests pass")
    expect(goalLine(goalCheck({ ...g, checks: 3 }))).toBe("Checking the goal (3): the tests pass")
    expect(goalLine("plan a teaser")).toBeNull()
  })
})
