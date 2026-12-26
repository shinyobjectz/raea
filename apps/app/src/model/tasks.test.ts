// Edit comments as tasks (docs/review.feature R3): marked working and done by agents, by subagents, and from outside.
import { describe, expect, test } from "vitest"
import { asksOf, clipOf, signedTask, statesOf, statusOf } from "./taskChange"
import { answering, markComments, reopened, taskLines, taskState, withTask } from "./tasks"
import type { Comment, CommentTask, Item, NoteStatus } from "./types"

const person = { kind: "person", name: "Shane" } as const
const c = (id: string, more: Partial<Comment> = {}): Comment => ({ id, text: `fix ${id}`, author: person, when: "2026-11-09T00:00:00Z", kind: "edit", ...more })
const item = (comments: Comment[]): Item => ({ id: "i-1", project: "p", type: "watch", title: "Spot", status: "posted", about: [], when: "", notes: [], media: [], component: { template: "review" }, connection: "c", duration: 10, comments }) as unknown as Item

describe("a comment's task", () => {
  test("is queued until it's sent, to do once sent, then whatever the agent marked; a note is no task", () => {
    expect(taskState(c("a"), true)).toBe("queued")
    expect(taskState(c("a", { sent: "n-1" }), true)).toBe("todo")
    expect(taskState(c("a", { sent: "n-1", task: { state: "working", by: "Kimi", at: "" } }), true)).toBe("working")
    expect(taskState(c("a", { kind: "note" }), false)).toBeNull()
  })

  test("an agent marks sent comments working, with its subagent, then done with the version; done stays in view", () => {
    const it = item([c("a", { sent: "n-1" }), c("b", { sent: "n-1" }), c("q")])
    const working = withTask(it, { comments: ["a", "b"], state: "working", by: "Claude", sub: "titles" }, "t1")
    expect(working.comments!.map((x) => x.task?.state)).toEqual(["working", "working", undefined])
    expect(working.comments![0].task).toEqual({ state: "working", by: "Claude", sub: "titles", at: "t1" })
    const done = withTask(working, { comments: ["a"], state: "done", by: "Claude", version: "i-2", note: " bigger title " }, "t2")
    expect(done.comments![0]).toMatchObject({ task: { state: "done", version: "i-2", note: "bigger title" } })
    expect(done.comments![0].resolved).toBeUndefined()
    expect(done.comments![1].task?.state).toBe("working")
  })

  test("what the agent read a comment as (DR5) stays through later marks; new asks take the place of the old and of their corrections", () => {
    const it = item([c("a", { sent: "n-1" })])
    const read = withTask(it, { comments: ["a"], state: "working", by: "Claude", asks: [" warmer by a stop ", "", "keep the blue sky"] }, "t1")
    expect(read.comments![0].task?.asks).toEqual(["warmer by a stop", "keep the blue sky"])
    const fixed: Item = { ...read, comments: read.comments!.map((x) => ({ ...x, task: { ...x.task!, corrections: [{ ask: 2, text: "the sky can go", at: "t2" }] } })) }
    const still = withTask(fixed, { comments: ["a"], state: "working", by: "Claude" }, "t3")
    expect(still.comments![0].task).toMatchObject({ asks: ["warmer by a stop", "keep the blue sky"], corrections: [{ ask: 2, text: "the sky can go" }] })
    const again = withTask(still, { comments: ["a"], state: "working", by: "Claude", asks: ["warmer by a stop", "the sky can go grey"] }, "t4")
    expect(again.comments![0].task?.asks).toEqual(["warmer by a stop", "the sky can go grey"])
    expect(again.comments![0].task?.corrections).toBeUndefined()
    expect(withTask(again, { comments: ["a"], state: "working", by: "Claude", version: "i-2" }, "t5").comments![0].task?.asks).toHaveLength(2)
    expect(asksOf(["x".repeat(500), 3, ...Array(20).fill("y")])).toEqual(["x".repeat(400), ...Array(11).fill("y")])
    expect(asksOf("one")).toBeUndefined()
  })

  test("a note's state, each ask's and a clip to sign (DR6) are kept until restated; another render's clip comes unsigned; done is refused", () => {
    const R1 = "a".repeat(64)
    const R2 = "b".repeat(64)
    const it = item([c("a", { sent: "n-1" })])
    // taken, not restated yet: a state and no asks
    const taken = withTask(it, { comments: ["a"], state: "working", by: "Claude", status: "to restate" }, "t0")
    expect(taken.comments![0].task).toMatchObject({ status: "to restate" })
    expect(taken.comments![0].task?.asks).toBeUndefined()
    const read = withTask(taken, { comments: ["a"], state: "working", by: "Claude", asks: ["warmer", "hold it longer"], status: "to sign", states: ["passing", "to sign"], sign: { ask: 2, clip: "/tmp/hold.mp4", render: R1 } }, "t1")
    expect(read.comments![0].task).toMatchObject({ status: "to sign", states: ["passing", "to sign"], clips: [{ ask: 2, clip: "/tmp/hold.mp4", render: R1 }] })
    // the person signs it (the store's part); the same render posted again keeps the signature, and the states stay
    const signed: Item = { ...read, comments: read.comments!.map((x) => ({ ...x, task: { ...x.task!, clips: x.task!.clips!.map((k) => ({ ...k, signed: { name: "Shane", at: "t2" } })) } })) }
    const same = withTask(signed, { comments: ["a"], state: "working", by: "Claude", sign: { ask: 2, clip: "/tmp/hold-again.mp4", render: R1 } }, "t3")
    expect(same.comments![0].task?.clips?.[0]).toMatchObject({ clip: "/tmp/hold-again.mp4", signed: { name: "Shane", at: "t2" } })
    expect(same.comments![0].task).toMatchObject({ status: "to sign", states: ["passing", "to sign"] })
    // a newer render's clip takes its place, unsigned
    const newer = withTask(same, { comments: ["a"], state: "working", by: "Claude", states: ["passing", "to sign"], sign: { ask: 2, clip: "/tmp/hold-v2.mp4", render: R2 } }, "t4")
    expect(newer.comments![0].task?.clips).toEqual([{ ask: 2, clip: "/tmp/hold-v2.mp4", render: R2 }])
    // the agent never closes a note
    expect(() => withTask(newer, { comments: ["a"], state: "done", by: "Claude", version: "i-2" })).toThrow("a is a note: it closes when the person retires it, not when the agent marks it done")
    // restated: the old asks' states and clips go with them
    const restated = withTask(newer, { comments: ["a"], state: "working", by: "Claude", asks: ["warmer by a stop"] }, "t5")
    expect(restated.comments![0].task).not.toHaveProperty("clips")
    expect(restated.comments![0].task).not.toHaveProperty("states")
    expect(restated.comments![0].task).not.toHaveProperty("status")
  })

  test("signing the last ask waiting on a signature moves the badge on to what's left; one still waiting keeps it", () => {
    const R = "a".repeat(64)
    const at = { at: "t9", name: "Shane" }
    const task = (states: NoteStatus[]): CommentTask => ({ state: "working", by: "Claude", at: "t1", status: "to sign", states, clips: [{ ask: 2, clip: "/c.mp4", render: R }] })
    const one = signedTask(task(["failing", "to sign"]), 2, R, at)
    expect(one.clips).toEqual([{ ask: 2, clip: "/c.mp4", render: R, signed: at }])
    expect(one.states).toEqual(["failing", "signed"])
    expect(one.status).toBe("failing")
    expect(signedTask(task(["passing", "to sign"]), 2, R, at).status).toBe("passing")
    expect(signedTask(task(["signed", "to sign"]), 2, R, at).status).toBe("signed")
    expect(signedTask(task(["to sign", "to sign"]), 2, R, at).status).toBe("to sign")
    // a clip of another render isn't the one signed
    expect(signedTask(task(["passing", "to sign"]), 2, "b".repeat(64), at).clips![0]).not.toHaveProperty("signed")
  })

  test("a note's state, its asks' and a clip are taken as a session sends them, and anything else is refused, saying what it takes", () => {
    expect(statusOf(" to sign ")).toBe("to sign")
    expect(statusOf(undefined)).toBeUndefined()
    expect(() => statusOf("done")).toThrow(/--status is one of to restate, to check, failing, to sign, passing, signed/)
    expect(statesOf("to check, failing")).toEqual(["to check", "failing"])
    expect(statesOf(["passing"])).toEqual(["passing"])
    expect(() => statesOf("passing,green")).toThrow(/"green"/)
    const render = "F".repeat(64)
    expect(clipOf({ ask: "2", clip: " /tmp/c.mp4 ", render, frames: [10, 40] })).toEqual({ ask: 2, clip: "/tmp/c.mp4", render: "f".repeat(64), frames: [10, 40] })
    expect(clipOf({ ask: 1, clip: "/tmp/c.mp4", render, frames: [40, 10] })).not.toHaveProperty("frames")
    expect(() => clipOf({ ask: 0, clip: "/tmp/c.mp4", render })).toThrow(/--sign N/)
    expect(() => clipOf({ ask: 1, clip: "c.mp4", render })).toThrow(/absolute path/)
    expect(() => clipOf({ ask: 1, clip: "/tmp/c.mp4", render: "abc" })).toThrow(/sha256/)
  })

  test("refuses an id that isn't on the item, or a comment the person hasn't sent, naming them", () => {
    const it = item([c("a", { sent: "n-1" }), c("q")])
    expect(() => withTask(it, { comments: ["zz"], state: "done", by: "Kimi" })).toThrow(/no comment zz on i-1; its comments are a, q/)
    expect(() => withTask(it, { comments: ["q"], state: "working", by: "Kimi" })).toThrow(/q isn't sent/)
    expect(() => withTask(it, { comments: [], state: "working", by: "Kimi" })).toThrow(/name the comments/)
  })

  test("reopening a done task makes it an edit to send again; anything else just reopens", () => {
    const back = reopened(c("a", { sent: "n-1", task: { state: "done", by: "Kimi", at: "" }, kind: "note" }))
    expect(back).toMatchObject({ id: "a", kind: "edit", resolved: false })
    expect(back.sent).toBeUndefined()
    expect(back.task).toBeUndefined()
    expect(reopened(c("b", { resolved: true, sent: "n-2" }))).toMatchObject({ resolved: false, sent: "n-2" })
  })

  test("the note's prompt lists each comment's id and place, and how to mark them", () => {
    const it = item([c("a", { sent: "n-1", pin: { kind: "time", t: 3 } }), c("b", { sent: "n-1" })])
    const lines = taskLines(it, ["a", "b"])
    expect(lines).toMatch(/- a \[\S+\]: fix a\n- b: fix b/)
    expect(lines).toMatch(/raea show --on i-1 --working ID/)
    expect(lines).toMatch(/raea show FILE --replaces i-1 --done ID/)
    expect(taskLines(it, undefined)).toBe("")
  })

  test("comments the note already says are named by id against it, not said twice", () => {
    const it = item([c("a", { sent: "n-1", pin: { kind: "time", t: 28 } }), c("b", { sent: "n-1" })])
    const one = taskLines(it, ["a"], "fix a")
    expect(one).toMatch(/^This note is a\./)
    expect(one).not.toContain("fix a")
    const two = taskLines(it, ["a", "b"], "1. [0:28] fix a\n2. fix b", { a: "a picture of its moment: /tmp/a.png" })
    expect(two).toMatch(/^Its notes by number: 1 is a \(a picture of its moment: \/tmp\/a\.png\); 2 is b\./)
    expect(two.match(/fix a/g)).toBeNull()
    // words the note doesn't hold are listed
    expect(taskLines(it, ["a", "b"], "fix a")).toMatch(/- b: fix b/)
  })
})

describe("an agent session's tools", () => {
  test("comment_task marks comments in the session's project and says what it did; a wrong state or item refuses", () => {
    let items = [item([c("a", { sent: "n-1" })])]
    const update = (id: string, f: (i: Item) => Item) => (items = items.map((i) => (i.id === id ? f(i) : i)))
    expect(markComments(items, "p", "Kimi", { item: "i-1", comments: ["a"], state: "working", sub: "grade" }, update)).toEqual({ item: "i-1", comments: ["a"], state: "working" })
    expect(items[0].comments![0].task).toMatchObject({ state: "working", by: "Kimi", sub: "grade" })
    expect(() => markComments(items, "p", "Kimi", { item: "i-1", comments: ["a"], state: "started" }, update)).toThrow(/working" or "done/)
    expect(() => markComments(items, "other", "Kimi", { item: "i-1", comments: ["a"], state: "done" }, update)).toThrow(/no item i-1 in this project/)
  })

  test("feed_post's answers are checked before the post, then marked done with the new version", () => {
    let items = [item([c("a", { sent: "n-1" }), c("b", { sent: "n-1" })])]
    const update = (id: string, f: (i: Item) => Item) => (items = items.map((i) => (i.id === id ? f(i) : i)))
    expect(answering(items, "p", "Kimi", { replaces: "i-1" }, update)).toBeUndefined()
    expect(() => answering(items, "p", "Kimi", { answers: ["a"] }, update)).toThrow(/give replaces too/)
    expect(() => answering(items, "p", "Kimi", { replaces: "i-1", answers: ["nope"] }, update)).toThrow(/no comment nope/)
    answering(items, "p", "Kimi", { replaces: "i-1", answers: ["b"] }, update)!("i-2")
    expect(items[0].comments!.map((x) => x.task?.state ?? null)).toEqual([null, "done"])
    expect(items[0].comments![1].task?.version).toBe("i-2")
  })
})
