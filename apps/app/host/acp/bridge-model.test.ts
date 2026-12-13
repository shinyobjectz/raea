// A chat runs on the model New chat picked (Shane 11-09: "make sure we can pick the model too"): the bridge sets the
// agent's model option once the session is open. resume-agent.ts has one (alpha, beta), as Kimi and Claude do.
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Bridge, type BridgeEvent } from "./bridge.ts"
import { modelsOf, optionsOf } from "./probe.ts"

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "raea-model-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const open = (model?: string, resume?: string, options?: Record<string, string | boolean>) =>
  Bridge.open({
    spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "resume-agent.ts")], env: { RESUME_STORE: path.join(dir, "kept.json"), RESUME_BY: "resume" } },
    cwd: path.join(dir, "work"),
    tools: async () => ({}),
    model,
    resume,
    options,
  })

async function said(b: Bridge, text: string) {
  const out: string[] = []
  const off = b.subscribe((e: BridgeEvent) => {
    if (e.kind === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text") out.push(e.update.content.text)
  })
  await b.prompt([{ type: "text", text }])
  off()
  return out.join("")
}

describe("the model a chat runs on", () => {
  it("is set once the session opens", async () => {
    const b = await open("beta")
    expect(await said(b, "cut a teaser")).toBe(`turn 1 of ${b.session} on beta`)
    expect(b.events.some((e) => e.kind === "notice")).toBe(false)
    b.close()
  })

  it("is the agent's own when none is picked", async () => {
    const b = await open()
    expect(await said(b, "cut a teaser")).toBe(`turn 1 of ${b.session} on alpha`)
    b.close()
  })

  it("one the agent doesn't list: said, and the session runs on its own", async () => {
    const b = await open("gamma")
    expect(b.events.find((e) => e.kind === "notice")).toMatchObject({ text: expect.stringContaining("gamma isn't one of this agent's models") })
    expect(await said(b, "cut a teaser")).toBe(`turn 1 of ${b.session} on alpha`)
    b.close()
  })

  it("a session taken up again is put back on the chat's model", async () => {
    const a = await open("beta")
    await said(a, "cut a teaser")
    a.close()
    // the agent starts again (its sessions open on alpha, as a real one opens on its default) and takes up the session
    const b = await open("beta", a.session)
    expect(b.resumed).toBe(true)
    expect(await said(b, "and a still")).toBe(`turn 2 of ${a.session} on beta`)
    b.close()
  })
})

describe("the AI's other options (raea docs/agents.feature A7)", () => {
  it("a select and a switch are set once the session opens, after the model", async () => {
    const b = await open("beta", undefined, { effort: "max", fast: true })
    expect(await said(b, "cut a teaser")).toBe(`turn 1 of ${b.session} on beta effort max fast`)
    expect(b.events.some((e) => e.kind === "notice")).toBe(false)
    b.close()
  })

  it("an option the AI doesn't have, or a value it doesn't offer, is said and left as the AI has it", async () => {
    const b = await open(undefined, undefined, { effort: "ludicrous", turbo: true, fast: true })
    const notices = b.events.flatMap((e) => (e.kind === "notice" ? [e.text] : []))
    expect(notices).toEqual([expect.stringContaining("Effort can't be ludicrous"), expect.stringContaining('no option "turbo"')])
    expect(await said(b, "cut a teaser")).toBe(`turn 1 of ${b.session} on alpha fast`)
    b.close()
  })

  it("optionsOf reads every option, grouped choices flattened with their group", () => {
    const opts = optionsOf([
      { type: "select", id: "model", name: "Model", category: "model", currentValue: "a", options: [{ group: "g1", name: "Fast ones", options: [{ value: "a", name: "A" }] }] },
      { type: "boolean", id: "fast", name: "Fast mode", category: "model_config", currentValue: false },
    ])
    expect(opts).toEqual([
      { id: "model", name: "Model", category: "model", type: "select", current: "a", choices: [{ value: "a", name: "A", group: "Fast ones" }] },
      { id: "fast", name: "Fast mode", category: "model_config", type: "boolean", current: false },
    ])
  })
})

describe("modelsOf", () => {
  it("reads the select option in category model, groups flattened", () => {
    const m = modelsOf([
      { type: "select", id: "mode", name: "Mode", category: "mode", currentValue: "code", options: [{ value: "code", name: "Code" }] },
      {
        type: "select",
        id: "model",
        name: "Model",
        category: "model",
        currentValue: "k3.1-pro",
        options: [
          { group: "fast", name: "Fast", options: [{ value: "k3.1-pro-highspeed", name: "K3.1 Pro (fast)" }] },
          { group: "best", name: "Best", options: [{ value: "k3.1-pro", name: "K3.1 Pro", description: "the default" }] },
        ],
      },
    ])
    expect(m).toEqual({
      option: "model",
      current: "k3.1-pro",
      options: [
        { value: "k3.1-pro-highspeed", name: "K3.1 Pro (fast)" },
        { value: "k3.1-pro", name: "K3.1 Pro", description: "the default" },
      ],
    })
  })

  it("is undefined for an agent with no model option", () => {
    expect(modelsOf(undefined)).toBeUndefined()
    expect(modelsOf([{ type: "select", id: "mode", name: "Mode", category: "mode", currentValue: "code", options: [{ value: "code", name: "Code" }] }])).toBeUndefined()
  })
})
