import { expect, test } from "vitest"
import { DEFAULT_SETTINGS, withPrimary } from "./store"

// The primary changed (Settings → Agents, or the first pick under a project's box): what was the primary is kept,
// newest first and once each, so Settings → Agents can offer it again (the e2e's Kimi, 11-14).

test("a new primary keeps the one before it, newest first, once each, and the first pick keeps none", () => {
  let s = withPrimary({ ...DEFAULT_SETTINGS }, "kimi")
  expect(s.chatOn).toBe("kimi")
  expect(s.pastPrimaries).toBeUndefined()
  s = withPrimary(s, "a-scout")
  expect(s.pastPrimaries).toEqual(["kimi"])
  s = withPrimary(s, "kimi")
  expect(s.chatOn).toBe("kimi")
  expect(s.pastPrimaries).toEqual(["a-scout"])
  // the same one again changes nothing
  expect(withPrimary(s, "kimi").pastPrimaries).toEqual(["a-scout"])
})
