import { beforeEach, describe, expect, it, vi } from "vitest"

const toPoster = vi.fn(async () => {})
const askAgent = vi.fn()
vi.mock("@/agent/notes", () => ({ toPoster }))
vi.mock("@/chat/ask", () => ({ askAgent }))

const item = (more: object) => ({ id: "i1", title: "Reel", project: "p-reel", type: "watch", ...more }) as never

describe("a sitting's edits are told to whoever made the film", () => {
  beforeEach(() => (toPoster.mockClear(), askAgent.mockClear()))

  it("its poster's inbox, while the session outside raea that posted it is open", async () => {
    const { tellAgent } = await import("./tell")
    await tellAgent(item({ by: { name: "Claude", inbox: "claude-code-1234abcd" } }), "the edits")
    expect(toPoster).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }), "the edits")
    expect(askAgent).not.toHaveBeenCalled()
  })

  it("else a new chat, with the edits as its words", async () => {
    const { tellAgent } = await import("./tell")
    await tellAgent(item({ connection: "" }), "the edits")
    await tellAgent(item({ by: { name: "Claude", inbox: "claude-code-1234abcd", gone: true } }), "more edits")
    expect(askAgent.mock.calls).toEqual([["the edits"], ["more edits"]])
    expect(toPoster).not.toHaveBeenCalled()
  })
})
