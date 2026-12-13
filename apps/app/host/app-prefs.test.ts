import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { approveAllOn, approveAllSetting, providerPrefs, setProviderPrefs, writePref } from "./app-prefs.ts"
import { layersOn } from "./render-layers.ts"

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-prefs-"))
  process.env.RAEA_APP_PREFS = path.join(dir, "app-prefs.json")
})
afterEach(() => {
  delete process.env.RAEA_APP_PREFS
  rmSync(dir, { recursive: true, force: true })
})

test("Approve everything is on with no prefs file, so no agent ever waits on a permission (Shane 11-09)", () => {
  expect(approveAllOn()).toBe(true)
  expect(approveAllSetting()).toEqual({ on: true })
})

test("turning it off keeps the other settings, and it reads back off", () => {
  writePref("layers", false)
  expect(approveAllSetting(false)).toEqual({ on: false })
  expect(approveAllOn()).toBe(false)
  expect(layersOn()).toBe(false)
  expect(JSON.parse(readFileSync(process.env.RAEA_APP_PREFS!, "utf8"))).toEqual({ layers: false, approveAll: false })
  expect(approveAllSetting(true)).toEqual({ on: true })
})

test("an AI's defaults on this Mac are kept by its id, cleaned, and gone when emptied (A7)", () => {
  writePref("approveAll", false)
  expect(providerPrefs("claude-acp")).toEqual({})
  const kept = setProviderPrefs("claude-acp", { options: { effort: "max", fast: true, bad: 3 }, env: { ANTHROPIC_BASE_URL: "http://x", "not a name": "y" }, extraArgs: ["--verbose", ""] })
  expect(kept).toEqual({ options: { effort: "max", fast: true }, env: { ANTHROPIC_BASE_URL: "http://x" }, extraArgs: ["--verbose"] })
  expect(providerPrefs("claude-acp")).toEqual(kept)
  setProviderPrefs("kimi", { options: { thinking: "max" } })
  setProviderPrefs("claude-acp", {})
  expect(providerPrefs("claude-acp")).toEqual({})
  expect(providerPrefs("kimi")).toEqual({ options: { thinking: "max" } })
  expect(approveAllOn()).toBe(false)
  expect(() => setProviderPrefs("../x", {})).toThrow()
})
