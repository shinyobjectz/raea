import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { agentOf, readAgents, removeAgent, writeAgent } from "./agents.ts"

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "raea-agents-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const lighting = { id: "a-lighting-1", name: "Lighting", role: "lights and exposure", hue: 3, instructions: "Key from the left.", launch: { registry: "kimi", command: "", args: [], model: "kimi-code/k3" } }

test("a workspace with no agents folder has no agents: raea ships none (A2a)", () => {
  expect(readAgents(dir)).toEqual([])
})

test("an agent made in the app is kept as agents/<id>.json and reads back with its provider, model and instructions (A6b)", () => {
  writeAgent(dir, { ...lighting, made: "2026-11-12T10:00:00Z" })
  writeAgent(dir, { id: "a-grade-2", name: "Grade", role: "", hue: 1, made: "2026-11-12T09:00:00Z" })
  const saved = JSON.parse(readFileSync(path.join(dir, "agents/a-lighting-1.json"), "utf8"))
  expect(saved.launch.model).toBe("kimi-code/k3")
  expect(readAgents(dir).map((a) => a.id)).toEqual(["a-grade-2", "a-lighting-1"])
  expect(readAgents(dir)[1]).toMatchObject({ name: "Lighting", instructions: "Key from the left.", launch: { registry: "kimi", model: "kimi-code/k3" } })
})

test("a change rewrites the file, and removing it takes it off the list", () => {
  writeAgent(dir, lighting)
  writeAgent(dir, { ...lighting, name: "Lights" })
  expect(readAgents(dir).map((a) => a.name)).toEqual(["Lights"])
  removeAgent(dir, lighting.id)
  expect(readAgents(dir)).toEqual([])
})

test("a file that isn't an agent is skipped, and an id that could leave the folder is refused", () => {
  writeAgent(dir, lighting)
  writeFileSync(path.join(dir, "agents/broken.json"), "{ nope")
  writeFileSync(path.join(dir, "agents/nameless.json"), JSON.stringify({ id: "nameless" }))
  expect(readAgents(dir).map((a) => a.id)).toEqual(["a-lighting-1"])
  expect(() => writeAgent(dir, { ...lighting, id: "../escape" })).toThrow(/id/)
  expect(() => removeAgent(dir, "../escape")).toThrow()
  expect(agentOf({ id: "x", name: "X", hue: 12 })?.hue).toBe(0)
})

test("an agent's look is kept as a collection, an avatar and a tone, and a bad one is dropped (A8, docs/avatars.md)", () => {
  const look = (l: unknown) => agentOf({ id: "x", name: "X", hue: 1, look: l })?.look
  expect(look({ collection: "you/robots", avatar: "bolt", tone: "mint" })).toEqual({ collection: "you/robots", avatar: "bolt", tone: "mint" })
  // before the SDK a look was raea's animal and a tone
  expect(look({ animal: "fox", tone: "tabby" })).toEqual({ avatar: "fox", tone: "tabby" })
  // a collection that isn't owner/name goes (the page draws raea's), a tone that isn't an id goes, the avatar stays
  expect(look({ collection: "../etc", avatar: "bolt", tone: "Not A Tone" })).toEqual({ avatar: "bolt" })
  expect(look({ avatar: "<svg>", tone: "tabby" })).toBeUndefined()
  expect(look("fox")).toBeUndefined()
})
