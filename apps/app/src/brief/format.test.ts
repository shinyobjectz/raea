import { describe, expect, it } from "vitest"
import ides from "./briefs/p-ides.brief?raw"
import { addTask, check, confirmFact, heldStages, latest, parseBrief, setMark, starterBrief } from "./format"

const ctx = {
  agents: ["Director", "Boards", "Grade", "Score", "Checker"].map((name) => ({ id: name.toLowerCase(), name })),
  items: [
    { id: "i-forum-1", status: "done" },
    { id: "i-forum-2", status: "posted", replaces: "i-forum-1" },
    { id: "i-plan", status: "seen" },
  ],
}

describe("parseBrief", () => {
  const b = parseBrief(ides)
  it("reads the head: title, logline, facts", () => {
    expect(b.title).toBe("The Ides of March")
    expect(b.logline).toMatch(/^A ninety-second trailer/)
    expect(b.facts.map((f) => f.key)).toEqual(["for", "due", "audience", "believe", "mode", "voice", "sound"])
  })
  it("reads tasks with their stage, agents, link, tags and due", () => {
    expect(b.stages).toEqual(["Act one", "The cut", "Sound"])
    const theme = b.tasks.find((t) => t.text === "Senate theme, final mix")!
    expect(theme).toMatchObject({ agents: ["score"], item: "i-theme-1", due: "11-01", stage: "Sound", mark: "todo" })
    expect(b.tasks.find((t) => t.tags.includes("gate"))?.text).toBe("raea check passes on act one")
    expect(b.tasks.filter((t) => t.mark === "done")).toHaveLength(2)
  })
  it("reads deliverables, references, agents and prose", () => {
    expect(b.deliver[0]).toMatchObject({ name: "Trailer", specs: ["90 s", "16:9", "with sound"], item: "i-hero" })
    expect(b.references[0]).toMatchObject({ target: "./refs/forum-sketch.jpg", note: "fire is the only warm thing in frame" })
    expect(b.agents.map((a) => a.name)).toEqual(["boards", "grade", "score", "checker"])
    expect(b.prose[0].heading).toBe("Goal")
    expect(b.diagnostics).toEqual([])
  })
  it("turns what it can't read into diagnostics on their lines", () => {
    const bad = parseBrief("no title here\n## Tasks\n- [*] what\nloose words\n")
    expect(bad.diagnostics.map((d) => [d.line, d.severity])).toEqual([
      [0, "warning"],
      [2, "error"],
      [3, "warning"],
      [0, "error"],
    ])
  })
})

describe("check", () => {
  it("names agents that aren't connected once, with a fix, and links that go nowhere", () => {
    const b = parseBrief("# P\n## Tasks\n- [ ] a @ghost\n- [ ] b @ghost → i-nope\n")
    const d = check(b, ctx)
    expect(d.filter((x) => x.fix?.kind === "make-agent")).toHaveLength(1)
    expect(d.find((x) => x.severity === "error")?.message).toMatch(/i-nope/)
  })
  it("warns when a task is marked done but its newest version isn't", () => {
    const d = check(parseBrief("# P\n## Tasks\n- [x] forum @grade → i-forum-1\n"), ctx)
    expect(d.map((x) => x.message)).toContain("marked done, but its item is posted")
  })
  it("follows versions to the newest", () => expect(latest("i-forum-1", ctx.items)).toBe("i-forum-2"))
})

describe("shaping: what the work can't start without", () => {
  it("reads audience, believe, the modes, an assumed fact and the look", () => {
    const b = parseBrief(ides)
    expect(b.modes).toEqual(["story"])
    expect(b.facts.find((f) => f.key === "voice")).toMatchObject({ value: "one low, unhurried narrator", assumed: true })
    expect(b.facts.find((f) => f.key === "believe")?.assumed).toBeUndefined()
    expect(b.look?.text).toMatch(/^Painted 3D/)
    expect(b.deliver[0]).toMatchObject({ name: "Trailer", specs: ["90 s", "16:9", "with sound"], board: "trailer.board", item: "i-hero" })
  })
  it("reads a mixed mode and warns on one raea has no guide for", () => {
    expect(parseBrief("# P\nmode: story, pitch\n").modes).toEqual(["story", "pitch"])
    expect(parseBrief("# P\nmode: opera\n").diagnostics[0].message).toMatch(/no guide for the mode "opera"/)
  })
  it("asks for believe, mode and a storyboard", () => {
    const d = check(parseBrief("# P\n\n## Deliver\n- Cut · 30 s · 9:16\n- Poster · 4K\n"), ctx)
    expect(d.map((x) => x.message).filter((m) => /^no (believe|mode)\b/.test(m))).toEqual([expect.stringMatching(/^no believe/), expect.stringMatching(/^no mode/)])
    const story = check(parseBrief("# P\nbelieve: x\nmode: story\n\n## Deliver\n- Cut · 30 s · 9:16\n- Poster · 4K\n- Board cut · 30 s · 9:16 · cut.board\n"), ctx)
    expect(story.map((x) => x.message)).toEqual(["Cut has no storyboard (· name.board)"])
  })
  it("confirms an assumed fact, keeping or replacing its value", () => {
    const line = parseBrief(ides).facts.find((f) => f.key === "voice")!.line
    const kept = parseBrief(confirmFact(ides, line)).facts.find((f) => f.key === "voice")!
    expect([kept.value, kept.assumed]).toEqual(["one low, unhurried narrator", undefined])
    expect(parseBrief(confirmFact(ides, line, "two voices")).facts.find((f) => f.key === "voice")?.value).toBe("two voices")
  })
})

describe("edits written back", () => {
  it("changes one task's mark and nothing else", () => {
    const b = parseBrief(ides)
    const t = b.tasks.find((x) => x.text === "Foley for the fire")!
    const out = setMark(ides, t.line, "done")
    expect(parseBrief(out).tasks.find((x) => x.line === t.line)?.mark).toBe("done")
    expect(out.split("\n").filter((l, i) => l !== ides.split("\n")[i])).toHaveLength(1)
  })
  it("adds a task at the end of its stage, or makes the stage", () => {
    const into = parseBrief(addTask(ides, "Sound", "Mix the drums @score"))
    expect(into.tasks.filter((t) => t.stage === "Sound").at(-1)?.text).toBe("Mix the drums")
    const fresh = parseBrief(addTask(ides, "Release", "Upload it"))
    expect(fresh.stages.at(-1)).toBe("Release")
    expect(fresh.agents).toHaveLength(4)
    const none = parseBrief(addTask("# P\n", "", "First thing"))
    expect(none.tasks[0].text).toBe("First thing")
  })
  it("starts a project with a brief that reads clean, and no tasks: they're plan.ts's (raea docs/plan.feature PL8b)", () => {
    const b = parseBrief(starterBrief("Night market", "A short film about a market that opens at midnight."))
    expect(b.title).toBe("Night market")
    expect(b.diagnostics).toEqual([])
    expect(b.tasks).toHaveLength(0)
  })
})

describe("board marks", () => {
  it("reads and writes making and to-review marks, and rewrites a task from its fields", async () => {
    const { setMark, setTask } = await import("./format")
    const src = "# P\n\n## Tasks\n- [ ] Cut the hook @cutter #hook due 11-08 → i-1\n"
    expect(parseBrief(setMark(src, 3, "making")).tasks[0].mark).toBe("making")
    expect(parseBrief(setMark(src, 3, "review")).tasks[0].mark).toBe("review")
    const t = parseBrief(src).tasks[0]
    const next = setTask(src, 3, { ...t, text: "Cut two hooks", agents: ["cutter", "sound"], due: undefined })
    expect(next.split("\n")[3]).toBe("- [ ] Cut two hooks @cutter @sound #hook → i-1")
  })
})

describe("the to-do list's edits (src/feed/TodoPanel.tsx)", () => {
  const src = "# P\n\n## Tasks\n### One\n- [ ] A\n- [x] B @grade\n### Two\n- [ ] C\n\n## Agents\n- Grade\n"
  const words = (s: string) => parseBrief(s).tasks.map((t) => `${t.stage}:${t.text}`)
  it("removes a task's line and nothing else", async () => {
    const { removeTask } = await import("./format")
    const b = parseBrief(src).tasks.find((t) => t.text === "B")!
    expect(words(removeTask(src, b.line))).toEqual(["One:A", "Two:C"])
    // a line that isn't a task is left alone
    expect(removeTask(src, 0)).toBe(src)
  })
  it("moves a task before another, or to the end, taking the stage it lands in", async () => {
    const { moveTask } = await import("./format")
    const at = (text: string) => parseBrief(src).tasks.find((t) => t.text === text)!.line
    expect(words(moveTask(src, at("C"), at("A")))).toEqual(["One:C", "One:A", "One:B"])
    expect(words(moveTask(src, at("A"), at("C")))).toEqual(["One:B", "Two:A", "Two:C"])
    expect(words(moveTask(src, at("A"), null))).toEqual(["One:B", "Two:C", "Two:A"])
    expect(moveTask(src, at("A"), at("A"))).toBe(src)
    // the rest of the brief is as it was
    expect(moveTask(src, at("A"), null)).toContain("## Agents\n- Grade")
  })
})

describe("a brief's gates", () => {
  const src = starterBrief("Night market", "A film about a market at midnight.")
  it("holds every stage after an open #gate", () => {
    let s = addTask(src, "Plan", "Storyboard approved @raea #gate")
    s = addTask(s, "Make", "Render it @raea")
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
