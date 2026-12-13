import { afterEach, expect, test } from "vitest"
import { agentNamed, calledOf, providerAgent, rememberNames } from "./agents"

// What the person calls an AI (settings.names, Shane 11-14: name your agent in onboarding): its member goes by it, the
// same member renamed in place, an @mention finds it by it, and raea itself is never renamed.

afterEach(() => rememberNames(undefined))

test("an AI goes by the name the person gave it, and by its own when they clear it", () => {
  const a = providerAgent("w-names", "claude-acp", "Claude", 5)
  expect(a.name).toBe("Claude")
  rememberNames({ "claude-acp": "Rae" })
  const b = providerAgent("w-names", "claude-acp", "Claude", 5)
  expect(b).toBe(a)
  expect(b.name).toBe("Rae")
  expect(agentNamed("w-names", "rae")?.id).toBe(a.id)
  rememberNames({ "claude-acp": "   " })
  expect(providerAgent("w-names", "claude-acp", "Claude", 5).name).toBe("Claude")
})

test("raea itself keeps its name", () => {
  rememberNames({ raea: "Bob" })
  expect(calledOf("raea", "raea")).toBe("raea")
})
