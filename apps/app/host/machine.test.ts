import { expect, test } from "vitest"
import { machineHash, machineId } from "./machine"

// One computer, one device (11-26): every sign-in from this computer sends the same id, and nothing of the system's own
test("a machine's id is a stable hash, never the system's id itself", async () => {
  expect(machineHash("ABCD-1234")).toBe(machineHash("ABCD-1234"))
  expect(machineHash("ABCD-1234")).not.toBe(machineHash("ABCD-1235"))
  expect(machineHash("ABCD-1234")).toMatch(/^[0-9a-f]{64}$/)
  const id = await machineId()
  expect(id).toMatch(/^[0-9a-f]{64}$/)
  expect(await machineId()).toBe(id)
})
