// host/outside.ts: Claude Code's open sessions read from what it already keeps, never from anything a session is asked
// to call (docs/feed-tasks.feature FT3).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { claudeSessions, outsideOpen, sessionFolder, subagentsOf, transcriptUpdate } from "./outside.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-outside-"))
mkdirSync(path.join(dir, "sessions"), { recursive: true })
const project = "/Users/me/Studio/internal/projects/stay"
const places = [{ workspace: "Internal", project: "stay", title: "Stay", dir: project }]
const session = (pid: number, s: Record<string, unknown>, extra = "") =>
  writeFileSync(path.join(dir, "sessions", `${pid}.json`), JSON.stringify({ pid, kind: "interactive", entrypoint: "cli", startedAt: 1794364321240, updatedAt: 1794364999000, ...s }) + extra)
const line = (content: unknown[], more: Record<string, unknown> = {}) => JSON.stringify({ type: "assistant", message: { role: "assistant", content }, ...more })

describe("sessions started outside raea", () => {
  session(101, { sessionId: "aaaaaaaa-1111", cwd: `${project}/shots`, name: "the oil door", status: "busy" })
  session(102, { sessionId: "bbbbbbbb-2222", cwd: "/Users/me/elsewhere", status: "shell" })
  session(103, { sessionId: "cccccccc-3333", cwd: project, status: "busy" })
  session(104, { sessionId: "dddddddd-4444", cwd: project, status: "busy", kind: "sdk" })
  // caught mid-rewrite: the first object is the session, what follows it is the old file's tail
  session(105, { sessionId: "eeeeeeee-5555", cwd: project, status: "idle" }, '"statusUpdatedAt":1}')
  const transcripts = path.join(dir, "projects", `${project}/shots`.replace(/[^a-zA-Z0-9]/g, "-"))
  mkdirSync(transcripts, { recursive: true })
  writeFileSync(
    path.join(transcripts, "aaaaaaaa-1111.jsonl"),
    [
      line([{ type: "text", text: "Blocking the door first." }]),
      line([{ type: "tool_use", name: "TodoWrite", input: { todos: [{ content: "Block the door", status: "completed" }, { content: "Light it", status: "in_progress" }, { content: "Render", status: "pending" }] } }]),
      line([{ type: "text", text: "A subagent's words" }], { isSidechain: true }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } }),
      line([{ type: "text", text: "The door is  blocked;\nlighting it now." }, { type: "tool_use", name: "Edit", input: { file_path: "/x/y/door.tsx" } }]),
      "not json",
    ].join("\n") + "\n",
  )
  const alive = (pid: number) => pid !== 103
  const found = claudeSessions(places, dir, alive)

  it("an open session is one whose file is there, whose process is alive, and that a person runs", () => {
    expect(found.map((s) => s.id)).toEqual(["aaaaaaaa-1111", "bbbbbbbb-2222", "eeeeeeee-5555"])
  })
  it("names it, its inbox as raea show does, where it works and whether it's working", () => {
    const [door, other, torn] = found
    expect(door).toMatchObject({ harness: "Claude Code", name: "the oil door", inbox: "claude-code-aaaaaaaa", projects: ["stay"], state: "working" })
    expect(other).toMatchObject({ name: "Claude Code", projects: [], state: "idle" })
    expect(torn).toMatchObject({ projects: ["stay"], state: "idle" })
  })
  it("its updates are its transcript's last words, the call at hand after them, and its plan; a subagent's lines aren't its own", () => {
    expect(found[0].said).toBe("The door is blocked; lighting it now.")
    expect(found[0].doing).toBe("Edit: door.tsx")
    expect(found[0].todos).toEqual([{ content: "Block the door", status: "completed" }, { content: "Light it", status: "in_progress" }, { content: "Render", status: "pending" }])
    expect(transcriptUpdate(path.join(dir, "nothing.jsonl"))).toEqual({})
  })
})

describe("what an outside session is on, and its subagents", () => {
  const folder = sessionFolder(project, "ffffffff-6666", dir)
  const subs = path.join(folder, "subagents")
  mkdirSync(subs, { recursive: true })
  writeFileSync(`${folder}.jsonl`, [JSON.stringify({ type: "ai-title", aiTitle: "Old title" }), line([{ type: "text", text: "On it." }]), JSON.stringify({ type: "ai-title", aiTitle: "Doorway clipping, phone props" })].join("\n") + "\n")
  const sub = (name: string, meta: Record<string, unknown>, said: unknown[] = []) => {
    writeFileSync(path.join(subs, `agent-${name}.meta.json`), JSON.stringify(meta))
    writeFileSync(path.join(subs, `agent-${name}.jsonl`), said.map((c) => line(c as unknown[], { isSidechain: true })).join("\n") + "\n")
  }
  sub("a1", { description: "Mixed media for the funeral", agentType: "fork", finished: false }, [[{ type: "tool_use", name: "Read", input: { file_path: "/x/pyre.tsx" } }]])
  sub("a2", { description: "Find the yaw bug", agentType: "general-purpose", finished: true })
  sub("a3", { description: "Old", finished: true })
  sub("a4", { description: "Older", finished: true })
  sub("a5", { description: "Oldest", finished: true })
  session(106, { sessionId: "ffffffff-6666", cwd: project, status: "busy" })
  const s = claudeSessions(places, dir, () => true).find((x) => x.id === "ffffffff-6666")!

  it("its topic is the newest title Claude Code keeps for it, or the one it was renamed to", () => {
    expect(s.topic).toBe("Doorway clipping, phone props")
    writeFileSync(path.join(folder, "custom-title.json"), JSON.stringify({ customTitle: "Floor three" }))
    expect(claudeSessions(places, dir, () => true).find((x) => x.id === "ffffffff-6666")!.topic).toBe("Floor three")
  })
  it("its subagents: each one running with the call it is on, then the last three done, and how many are done", () => {
    expect(s.subagents?.[0]).toEqual({ id: "a1", what: "Mixed media for the funeral", type: "fork", running: true, doing: "Read: pyre.tsx" })
    expect(s.subagents).toHaveLength(4)
    expect(s.subagents?.slice(1).every((a) => !a.running)).toBe(true)
    expect(s.subagentsDone).toBe(4)
    // one that never said it finished and hasn't written in a while has stopped
    expect(subagentsOf(folder, Date.now() + 11 * 60_000).subagents?.every((a) => !a.running)).toBe(true)
  })
  it("a session's open while its terminal has it", () => {
    expect(outsideOpen("ffffffff-6666", dir, () => true)).toBe(true)
    expect(outsideOpen("ffffffff-6666", dir, () => false)).toBe(false)
    expect(outsideOpen("99999999-0000", dir, () => true)).toBe(false)
  })
})

// Shane 11-14: a chat raea started showed twice in the feed, as its own reply with its tool calls and again as a session
// from outside ("Claude Code in projects/p-new-…"), since Claude Code under raea's ACP agent says it's interactive too.
// A session whose process raea's host started, at any depth, is raea's own.
describe("a session raea started is not from outside", () => {
  it("is skipped when its process descends from raea's host; a person's own stays", async () => {
    const { spawn, execFileSync } = await import("node:child_process")
    const { raeaStarted } = await import("./outside.ts")
    // a shell this test started, which starts one more: the inner one is two levels below this process
    const outer = spawn("sh", ["-c", "sleep 30 & wait"], { stdio: "ignore" })
    try {
      const own = mkdtempSync(path.join(os.tmpdir(), "raea-outside-own-"))
      mkdirSync(path.join(own, "sessions"))
      const at = (pid: number, id: string) => writeFileSync(path.join(own, "sessions", `${pid}.json`), JSON.stringify({ pid, sessionId: id, kind: "interactive", cwd: project, status: "busy", startedAt: 1 }))
      let inner = 0
      for (let i = 0; i < 50 && !inner; i++) {
        await new Promise((ok) => setTimeout(ok, 20))
        try {
          inner = Number(execFileSync("pgrep", ["-P", String(outer.pid)], { encoding: "utf8" }).trim().split("\n")[0]) || 0
        } catch {
          // pgrep finds none yet: its exit is 1
        }
      }
      at(inner, "raea-run")
      at(1, "a-person")
      const ids = claudeSessions(places, own, () => true, raeaStarted()).map((s) => s.id)
      expect(ids).toEqual(["a-person"])
      // nothing to go by (no ps: Windows) leaves every session in
      expect(claudeSessions(places, own, () => true, () => false).map((s) => s.id).sort()).toEqual(["a-person", "raea-run"])
    } finally {
      outer.kill()
    }
  })
})
