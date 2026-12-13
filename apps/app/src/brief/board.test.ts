import { describe, expect, it } from "vitest"
import { boardText, parseBoard } from "./board"
import { addTask, heldStages, linkBoard, parseBrief, setDeliverable, setFact, setMark, starterBrief } from "./format"

describe("a .board file", () => {
  it("reads its title, line and scenes, and writes them back the same", () => {
    const b = { title: "Walkthrough storyboard", logline: "One loop.", scenes: [{ scene: "The brief", screen: "a cursor types | one line", narration: "It starts with one line.", payoff: "a brief" }] }
    const text = boardText(b)
    expect(text).toContain("| The brief | a cursor types / one line |")
    expect(parseBoard(text)).toEqual({ ...b, scenes: [{ ...b.scenes[0], screen: "a cursor types / one line" }] })
  })
})

describe("the Director's edits to a brief", () => {
  const src = starterBrief("Night market", "A film about a market at midnight.")
  it("fills a fact, marking what it assumed", () => {
    const s = setFact(setFact(src, "believe", "it's worth staying up for"), "voice", "a quiet narrator", true)
    const b = parseBrief(s)
    expect(b.facts.find((f) => f.key === "believe")).toMatchObject({ value: "it's worth staying up for" })
    expect(b.facts.find((f) => f.key === "voice")).toMatchObject({ value: "a quiet narrator", assumed: true })
  })
  it("names the deliverable and its storyboard on the Deliver line", () => {
    const line = parseBrief(src).deliver[0].line
    const s = linkBoard(setDeliverable(src, line, "Trailer", ["60 s", "16:9"]), line, "trailer.board")
    expect(parseBrief(s).deliver[0]).toMatchObject({ name: "Trailer", specs: ["60 s", "16:9"], board: "trailer.board" })
  })
  it("holds every stage after an open #gate", () => {
    let s = addTask(src, "Plan", "Storyboard approved @director #gate")
    s = addTask(s, "Make", "Render it @director")
    const b = parseBrief(s)
    const done = (t: { mark: string }) => t.mark === "done"
    expect([...heldStages(b, done)]).toEqual(["Make"])
    const gate = b.tasks.find((t) => t.tags.includes("gate"))!
    expect([...heldStages(parseBrief(setMark(s, gate.line, "done")), done)]).toEqual([])
  })
})

describe("a task an agent writes as a verb", () => {
  it("keeps the verb for agents and shows the words", () => {
    const t = parseBrief("# P\n\n## Tasks\n- [ ] quieter: the glows @grade → i-forum-1\n- [ ] Retime: not a verb mark\n").tasks
    expect(t[0]).toMatchObject({ verb: "quieter", text: "The glows", agents: ["grade"], item: "i-forum-1" })
    expect(t[1].verb).toBeUndefined()
  })
})
