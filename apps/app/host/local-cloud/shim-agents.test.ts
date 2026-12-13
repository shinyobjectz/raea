import { expect, test, vi } from "vitest"
import { Agent } from "./shim-agents"

// a bot deleted from its account ends with the SDK's destroy (bot.ts wipe): on the Mac it threw "this.destroy is not a
// function" and the deleted agent's conversations and notes stayed on disk
test("destroy empties the object's storage", async () => {
  const deleteAll = vi.fn(async () => {})
  const a = new Agent({ id: { name: "bot-1", toString: () => "bot-1" }, storage: { sql: { exec: () => ({ toArray: () => [] }) }, deleteAll } }, {})
  await a.destroy()
  expect(deleteAll).toHaveBeenCalledOnce()
})
