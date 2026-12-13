import { expect, test } from "vitest"
import type { SessionUpdate } from "./protocol"
import { recap } from "./session"

test("a reopened session's recap has the person's words, the agent's replies joined from their chunks, and its tools", () => {
  const t = (sessionUpdate: string, text: string) => ({ sessionUpdate, content: { type: "text", text } }) as unknown as SessionUpdate
  const out = recap([
    t("user_message_chunk", "cut a 6 s teaser"),
    t("agent_thought_chunk", "thinking"),
    t("agent_message_chunk", "On "),
    t("agent_message_chunk", "it."),
    { sessionUpdate: "tool_call", toolCallId: "t1", title: "feed_post Teaser" } as unknown as SessionUpdate,
  ])
  expect(out).toContain("Person: cut a 6 s teaser\nYou: On it.\nTool: feed_post Teaser")
  expect(out).not.toContain("thinking")
  expect(out).toMatch(/Carry on from there\.$/)
})
