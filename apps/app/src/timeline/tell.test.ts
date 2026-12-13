import { beforeEach, describe, expect, it, vi } from "vitest"

const toPoster = vi.fn(async () => {})
const continueTask = vi.fn()
vi.mock("@/agent/notes", () => ({ toPoster }))
vi.mock("@/feed/tasks", () => ({ continueTask }))
vi.mock("@/model/data", () => ({ world: { connections: [{ id: "c1", agent: "a1" }], agents: [{ id: "a1", name: "Editor" }] } }))

const item = (more: object) => ({ id: "i1", title: "Reel", project: "p-reel", type: "watch", ...more }) as never

describe("a sitting's edits are told to whoever made the film", () => {
  beforeEach(() => (toPoster.mockClear(), continueTask.mockClear()))

  it("its poster's inbox, when it was posted from outside raea", async () => {
    const { tellAgent } = await import("./tell")
    await tellAgent(item({ by: { name: "Claude", inbox: "claude-code-1234abcd" }, connection: "c1" }), "the edits")
    expect(toPoster).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }), "the edits")
    expect(continueTask).not.toHaveBeenCalled()
  })

  it("else its agent's session, with the edits as the prompt", async () => {
    const { tellAgent } = await import("./tell")
    await tellAgent(item({ connection: "c1" }), "the edits")
    expect(continueTask).toHaveBeenCalledWith("c1", "p-reel", "Timeline edits on Reel", "Editor", "the edits", expect.stringMatching(/^tl-/))
  })

  it("an item whose agent is gone starts a task for it; with no way to, it says so and the edits stay", async () => {
    const { tellAgent } = await import("./tell")
    const start = vi.fn()
    await tellAgent(item({ connection: "gone" }), "the edits", start)
    expect(start).toHaveBeenCalledWith("Timeline edits on Reel", "the edits")
    expect(continueTask).not.toHaveBeenCalled()
    await expect(tellAgent(item({ connection: "gone" }), "the edits")).rejects.toThrow("no agent to tell")
  })
})
