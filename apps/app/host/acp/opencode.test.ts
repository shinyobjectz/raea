import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, expect, it } from "vitest"
import { keys } from "../keys.ts"
import { forgetOpenCodeSignIn, isFreeOpenCodeModel, openCodeEnv, openCodeOwnSignIn, openCodeSignedIn } from "./opencode.ts"

const AGENT = path.join(import.meta.dirname, "fixtures/ai-agent.mjs")
const stand = (mode: string) => async () => ({ command: process.execPath, args: [AGENT, mkdtempSync(path.join(os.tmpdir(), "opencode-")), mode] })
const OR = "sk-or-v1-" + "a".repeat(32)
const FREE = [
  { value: "opencode/big-pickle", name: "opencode/Big Pickle" },
  { value: "opencode/deepseek-v4.1-flash-free", name: "opencode/DeepSeek V4.1 Flash Free" },
]

afterEach(() => forgetOpenCodeSignIn())

it("tells OpenCode's free models from a sign-in of its own (OpenCode Go, Zen, a provider added there)", () => {
  expect(isFreeOpenCodeModel("opencode/big-pickle")).toBe(true)
  expect(isFreeOpenCodeModel("opencode/deepseek-v4.1-flash-free")).toBe(true)
  expect(isFreeOpenCodeModel("opencode-go/gemini-4-argon")).toBe(false)
  expect(isFreeOpenCodeModel("opencode/claude-sonnet-5")).toBe(false)
  expect(openCodeSignedIn({ state: "ready", ms: 1, models: { option: "model", current: "opencode/big-pickle", options: FREE } })).toBe(false)
  const go = [...FREE, { value: "opencode-go/gemini-4-argon", name: "opencode-go/Gemini 4 Argon" }]
  expect(openCodeSignedIn({ state: "ready", ms: 1, models: { option: "model", current: "opencode-go/gemini-4-argon", options: go } })).toBe(true)
  expect(openCodeSignedIn({ state: "login", ms: 1, methods: [] })).toBe(false)
})

it("OpenCode signed in to an account of its own keeps raea's OpenRouter key out of its environment; signed out, it gets it", async () => {
  const k = keys(new Map([["openrouter", OR]]))
  expect(await openCodeOwnSignIn(stand("opencode-go"), 10_000)).toBe(true)
  expect(await openCodeEnv(k, stand("opencode-go"), 10_000)).toEqual({})
  forgetOpenCodeSignIn()
  expect(await openCodeOwnSignIn(stand("opencode"), 10_000)).toBe(false)
  expect(await openCodeEnv(k, stand("opencode"), 10_000)).toEqual({ OPENROUTER_API_KEY: OR })
  expect(await openCodeEnv(keys(new Map()), stand("opencode"), 10_000)).toEqual({})
})
