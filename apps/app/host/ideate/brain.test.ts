// Ideate's brain on the person's own AI (brain.ts): what an ACP agent is sent for each chat completion asked of it,
// and its words split into what's said and the calls it makes.
import { describe, expect, test } from "vitest"
import { allow, asFunction, changed, plan, protocol, Said, unseen, type Ask, type Msg, type Tool } from "./brain.ts"
import { researchBriefFn, workflowReviseFn } from "../../../../zoo/fns.ts"
import { say } from "../../../../zoo/prompts.ts"
import { request, type Fn } from "../../../../zoo/providers/fns.ts"

const tools: Tool[] = [
  { type: "function", function: { name: "write_section", description: "Write a section\n of the brief", parameters: { type: "object", properties: { heading: { type: "string" } } } } },
  { type: "function", function: { name: "workspace", description: "Look in the workspace", parameters: { type: "object" } } },
]
const system = "You are Ideate.\nThe brief so far:\n(empty)"
const user = (content: string): Msg => ({ role: "user", content })
const ask = (rest: Msg[], more: Partial<Ask> = {}, sys = system): Ask => ({ messages: [{ role: "system", content: sys }, ...rest], tools, ...more })

describe("what the agent is sent", () => {
  test("a conversation's first ask: how to call, Ideate's instructions, then the person's words", () => {
    const p = plan(undefined, ask([user("a launch film for the Ridge 2")]))
    expect(p.fresh).toBe(true)
    expect(p.text).toContain('<call name="NAME">')
    expect(p.text).toContain("- write_section {")
    expect(p.text).toContain("Write a section of the brief")
    expect(p.text.indexOf("You are Ideate.")).toBeGreaterThan(p.text.indexOf("- workspace"))
    expect(p.text.endsWith("The person says: a launch film for the Ridge 2")).toBe(true)
    expect(p.next).toEqual({ users: ["a launch film for the Ridge 2"], tail: 1, system, tools: "write_section,workspace" })
  })

  test("a later round of the same turn: only what its calls gave, under their names", () => {
    const first = plan(undefined, ask([user("have we worked with Altura?")]))
    const round2 = ask([
      user("have we worked with Altura?"),
      { role: "assistant", content: "Let me look.", tool_calls: [{ id: "c1", function: { name: "workspace", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c1", content: "2 projects: Ridge 1 launch, winter socials" },
    ])
    const p = plan(first.next, round2)
    expect(p.fresh).toBe(false)
    expect(p.text).toBe("[what workspace gave] 2 projects: Ridge 1 launch, winter socials")
    expect(p.next.tail).toBe(3)
    // the round after one that only acted: told to speak, with nothing new to send
    const said = [...round2.messages!.slice(1), { role: "assistant", content: "" } as Msg]
    expect(plan(p.next, ask(said, { tool_choice: "none" })).text).toBe(say("ideate.words_only"))
  })

  test("the next turn: the person's new words, and the lines of the instructions that changed", () => {
    const first = plan(undefined, ask([user("a launch film")]))
    const now = "You are Ideate.\nThe brief so far:\n## Audience\nWeekend runners"
    const p = plan(first.next, ask([user("a launch film"), { role: "assistant", content: "Who is it for?" }, user("weekend runners")], {}, now))
    expect(p.fresh).toBe(false)
    expect(p.text).toContain("These lines no longer hold:\n(empty)")
    expect(p.text).toContain("These lines are new:\n## Audience\nWeekend runners")
    expect(p.text.endsWith("The person says: weekend runners")).toBe(true)
    expect(p.text).not.toContain("You are Ideate.")
    expect(p.next.users).toEqual(["a launch film", "weekend runners"])
  })

  test("another conversation starts afresh, told what was said before", () => {
    const first = plan(undefined, ask([user("a launch film")]))
    const other = ask([user("a podcast intro"), { role: "assistant", content: "How long?" }, user("ten seconds")])
    const p = plan(first.next, other)
    expect(p.fresh).toBe(true)
    expect(p.text).toContain("The conversation so far:\nThe person says: a podcast intro\nYou said: How long?")
    expect(p.text.endsWith("The person says: ten seconds")).toBe(true)
  })

  test("a note that isn't the person speaking goes as it is", () => {
    expect(plan(undefined, ask([user("[They dropped in: logo.png]")])).text.endsWith("[They dropped in: logo.png]")).toBe(true)
  })
})

test("which of the person's messages are new", () => {
  expect(unseen([], ["a"])).toBe(1)
  expect(unseen(["a"], ["a"])).toBe(0)
  expect(unseen(["a"], ["a", "b"])).toBe(1)
  // the same words twice are two messages
  expect(unseen(["a", "yes"], ["a", "yes", "yes"])).toBe(1)
  // the page sends only the recent end of a long conversation
  expect(unseen(["a", "b", "c"], ["b", "c", "d"])).toBe(1)
  expect(unseen(["a", "b"], ["x", "y"])).toBeUndefined()
})

test("the instructions' changed lines, or all of them when most changed", () => {
  expect(changed("a\nb\nc", "a\nb\nc")).toBe("")
  expect(changed("a\nb\nc\nd\ne\nf", "a\nb\nc\nd\ne\ng")).toBe("The session changed. In your instructions:\nThese lines no longer hold:\nf\nThese lines are new:\ng")
  expect(changed("a", "wholly different\nlines here")).toContain("in full")
})

describe("what it writes, split into words and calls", () => {
  test("words are said as they come; a call is taken whole, however it's cut up", () => {
    const s = new Said()
    const all = { say: "", calls: [] as { name: string; args: string }[] }
    for (const chunk of ["Got it. ", "Writing that", " down.\n\n<ca", 'll name="write_', 'section">{"heading":"Aud', 'ience"}</call>\n<call name="workspace">{}</call>']) {
      const r = s.push(chunk)
      all.say += r.say
      all.calls.push(...r.calls)
    }
    expect(all.say.trim()).toBe("Got it. Writing that down.")
    expect(all.calls).toEqual([{ name: "write_section", args: '{"heading":"Audience"}' }, { name: "workspace", args: "{}" }])
    expect(s.end()).toBe("")
  })

  test("a less-than sign that starts no call is said", () => {
    const s = new Said()
    expect(s.push("under 5 < 10 and <b>bold</b>").say).toBe("under 5 < 10 and <b>bold</b>")
  })

  test("a call it never finished is not said", () => {
    const s = new Said()
    expect(s.push('Okay. <call name="x">{"a":').say).toBe("Okay. ")
    expect(s.end()).toBe("")
  })
})

test("the protocol names every call with its schema", () => {
  const p = protocol(tools)
  expect(p).toContain('- workspace {"type":"object"}')
  expect(p).toContain("never use a shell")
})

test("a look-up may search, fetch and read, once each time, and nothing else", () => {
  const options = [{ optionId: "always", kind: "allow_always" }, { optionId: "once", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }]
  for (const kind of ["fetch", "search", "read", "think"]) expect(allow({ toolCall: { kind }, options })).toEqual({ outcome: { outcome: "selected", optionId: "once" } })
  for (const kind of ["edit", "delete", "move", "execute", "other", undefined]) expect(allow({ toolCall: { kind }, options })).toEqual({ outcome: { outcome: "cancelled" } })
  // an agent that offers no "once" isn't given "always"
  expect(allow({ toolCall: { kind: "fetch" }, options: [options[0]!] })).toEqual({ outcome: { outcome: "cancelled" } })
})

test("a look-up is asked as research.brief, and an ask that is already a zoo function goes as it is", () => {
  const rendered = <I, O>(fn: Fn<I, O>) => {
    const [system, user] = (request(fn, fn.example) as { messages: { content: string }[] }).messages
    return `${system!.content}\n\n${user!.content}`
  }
  expect(asFunction(rendered(workflowReviseFn))).toBe(true)
  expect(asFunction(rendered(researchBriefFn))).toBe(true)
  expect(asFunction("What length and shape do TikTok in-feed ads run at?")).toBe(false)
})
