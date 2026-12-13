// What an agent reads about the rules and the fingerprint before it works (rules-context.ts), and what the app finds
// agents have really done with them in the sessions it keeps (fingerprint-uses.ts).
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { actOf, uses } from "./fingerprint-uses"
import { rulesContext } from "./rules-context"
import type { RulesFile } from "./rules"

const files: RulesFile[] = [
  { level: "project", file: "/w/projects/reel/taste.ts", place: "Reel", title: "Reel: rules", sections: [{ heading: "Captions", rules: [{ section: "Captions", text: "Words never cover the action.", when: "a line is on screen", axis: "caption cover", by: "Claude" }] }] },
  { level: "workspace", file: "/w/taste.ts", place: "Demo", title: "Demo", sections: [], missing: true },
  { level: "yours", file: "/h/taste/taste.ts", kind: "taste", place: "Yours", title: "Taste", sections: [{ heading: "Never", rules: [{ section: "Never", text: "Glow over everything." }] }] },
]

describe("what an agent reads", () => {
  it("is the project's and the workspace's rules with when and what checks them, how to keep them, and the fingerprint", () => {
    const t = rulesContext(files, { name: "me", why: "the account's default", level: "account", mine: true })
    expect(t.startsWith("===== RULES (the raea app: workspace and project) =====\n")).toBe(true)
    expect(t).toContain("PROJECT Reel (/w/projects/reel/taste.ts)\n- [Captions] Words never cover the action. (when a line is on screen; fingerprint axis caption cover; Claude's, waiting for the person to keep it)")
    // the person's own taste is in `raea context` already; a file not made yet isn't listed
    expect(t).not.toContain("Glow over everything.")
    expect(t).not.toContain("WORKSPACE")
    expect(t).not.toContain("rule_check")
    // the fingerprint is context read before making the piece, never a grade on it (raea docs/check.feature)
    expect(t).toContain("Fingerprint: me is what raea has learned of the person's eye for this project (the account's default). Read what it has learned (`raea fingerprint report`)")
    expect(t).not.toContain("raea fingerprint score")
    expect(rulesContext(files, null)).toContain("Fingerprint: none judges this project yet")
  })
})

describe("what agents have done", () => {
  it("is each call that ran a fingerprint verb or a rules tool, counted once by its id, read again only as it grows", () => {
    expect(actOf({ title: "x", rawInput: { command: "antsy run --name s -- raea fingerprint score out/a.mp4 | tail -40" } })).toEqual(["fp:score"])
    expect(actOf({ title: "x", rawInput: { command: 'rg "raea fingerprint score" docs' } })).toEqual([])
    expect(actOf({ title: "mcp__feed__rule_add", rawInput: { text: "x" } })).toEqual(["rules:rule_add"])

    const dir = mkdtempSync(path.join(tmpdir(), "fp-uses-"))
    const line = (o: object) => `${JSON.stringify(o)}\n`
    const score = { sessionUpdate: "tool_call", toolCallId: "a", title: "raea fingerprint score out/a.mp4", rawInput: { command: "raea fingerprint score out/a.mp4" } }
    writeFileSync(path.join(dir, "c-1.jsonl"), line({ sessionUpdate: "agent_message_chunk", content: { text: "about the fingerprint" } }) + line(score) + line({ ...score, sessionUpdate: "tool_call_update" }))
    writeFileSync(path.join(dir, "c-2.jsonl"), line({ sessionUpdate: "tool_call", toolCallId: "b", title: "ls", rawInput: { command: "ls" } }))
    expect(uses(dir)).toMatchObject({ verbs: { score: 1 }, rules: {}, chats: 1 })
    appendFileSync(path.join(dir, "c-2.jsonl"), line({ sessionUpdate: "tool_call", toolCallId: "c", title: "mcp__feed__rule_check", rawInput: { file: "out/a.mp4" } }))
    expect(uses(dir)).toMatchObject({ verbs: { score: 1 }, rules: { rule_check: 1 }, chats: 2 })
  })
})
