import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { keys } from "./keys.ts"
import { measure } from "./library/scan.ts"
import { yourAI } from "./onboard-ai.ts"

// Onboarding's quick extras (raea docs/onboarding.feature OB2, OB4): a made.app key is checked against made.app before
// it's kept, and a footage folder is measured in moments so a big one is read after onboarding, not during it.

const made = (status: number, body: unknown = { data: [{ id: "a" }, { id: "b" }] }) =>
  (async (url: string, init?: RequestInit) => {
    expect(url).toBe("https://www.made.app/api/v1/models")
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer made_sk_4f9a2c7e1b8d3f6a0c5e9b2d")
    return Response.json(body, { status })
  }) as typeof fetch

test("a made.app key made.app accepts is kept, trimmed, with its model count", async () => {
  const store = new Map<string, string>()
  const ai = yourAI({ keys: keys(store), fetch: made(200) })
  expect(await ai.images()).toMatchObject({ made: false })
  expect(await ai.madeKey("  made_sk_4f9a2c7e1b8d3f6a0c5e9b2d \n")).toEqual({ ok: true, models: 2 })
  expect(await ai.images()).toMatchObject({ made: true })
})

test("a key made.app refuses is not kept, and says so", async () => {
  const ai = yourAI({ keys: keys(new Map()), fetch: made(401) })
  await expect(ai.madeKey("made_sk_4f9a2c7e1b8d3f6a0c5e9b2d")).rejects.toThrow("didn't accept that key")
  expect(await ai.images()).toMatchObject({ made: false })
})

test("a footage folder is measured: a small one completely, a big one stopped early", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "footage-"))
  mkdirSync(path.join(dir, "day 1"))
  for (const f of ["a.mov", "day 1/b.mp4", "notes.txt", ".hidden.mov"]) writeFileSync(path.join(dir, f), "1234")
  expect(await measure(dir)).toEqual({ files: 2, bytes: 8, done: true })
  for (let i = 0; i < 30; i++) writeFileSync(path.join(dir, `c${i}.mp4`), "")
  expect(await measure(dir, { max: 10 })).toMatchObject({ files: 10, done: false })
})

// made.app has no sign-in raea can use (its OAuth tokens open only its MCP server, never the API raea gen calls), so
// pictures sign in through OpenRouter (Shane 11-14: "maybe add openrouter and fal as other image options"): its key
// lands where Your AI's OpenRouter keeps one, and images() says how the sign-in is going
test("Sign in with OpenRouter for images: waiting, then its key kept as Your AI's OpenRouter key", async () => {
  const store = new Map<string, string>()
  let finish: (key: string) => void = () => {}
  const signIn = (async () => ({ url: "https://openrouter.ai/auth?callback_url=x", done: new Promise<string>((ok) => (finish = ok)), cancel: () => {} })) as never
  const ai = yourAI({ keys: keys(store), signIn, plugins: { accounts: async () => [], ask: async () => ({}) } as never })
  expect(await ai.images()).toMatchObject({ made: false, openrouter: false, fal: false, signin: null })
  expect(await ai.openRouterStart()).toEqual({ url: "https://openrouter.ai/auth?callback_url=x" })
  expect(await ai.images()).toMatchObject({ openrouter: false, signin: { state: "waiting" } })
  finish("sk-or-v1-fromsignin")
  await expect.poll(async () => (await ai.images()).signin).toEqual({ state: "signed-in" })
  expect(await ai.images()).toMatchObject({ openrouter: true })
  expect(await keys(store).get("openrouter")).toBe("sk-or-v1-fromsignin")
})

test("an OpenRouter sign-in that fails says why, and keeps nothing", async () => {
  const store = new Map<string, string>()
  const signIn = (async () => ({ url: "https://openrouter.ai/auth", done: Promise.reject(new Error("OpenRouter didn't answer")), cancel: () => {} })) as never
  const ai = yourAI({ keys: keys(store), signIn, plugins: { accounts: async () => [], ask: async () => ({}) } as never })
  await ai.openRouterStart()
  await expect.poll(async () => (await ai.images()).signin).toEqual({ state: "failed", error: "OpenRouter didn't answer" })
  expect(await ai.images()).toMatchObject({ openrouter: false })
})

// fal: a key, tried against fal's pricing API (free, needs the key) before it's added as a Plugins account, so FAL_KEY
// lands in ~/.raea/env where raea gen reads it. Every real fal key has a colon ("<key id>:<secret>")
const FAL = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0:9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d"
const falAt = (status: number) =>
  (async (url: string, init?: RequestInit) => {
    expect(url).toBe("https://api.fal.ai/v1/models/pricing?endpoint_id=fal-ai/nano-banana-2")
    expect(new Headers(init?.headers).get("authorization")).toBe(`Key ${FAL}`)
    return Response.json({}, { status })
  }) as typeof fetch

test("a fal key fal accepts is added as a Plugins account, trimmed", async () => {
  const asked: unknown[] = []
  let added = false
  const plugins = { accounts: async () => (added ? [{ plugin: "fal", active: true }] : []), ask: async (b: unknown) => (asked.push(b), (added = true), {}) }
  const ai = yourAI({ keys: keys(new Map()), fetch: falAt(200), plugins: plugins as never })
  expect(await ai.images()).toMatchObject({ fal: false })
  expect(await ai.falKey(`  ${FAL}\n`)).toEqual({ ok: true })
  expect(asked).toEqual([{ op: "add", plugin: "fal", fields: { FAL_KEY: FAL } }])
  expect(await ai.images()).toMatchObject({ fal: true })
})

test("a fal key fal refuses, or fal out of reach, keeps nothing and says so", async () => {
  const asked: unknown[] = []
  const plugins = { accounts: async () => [], ask: async (b: unknown) => (asked.push(b), {}) }
  await expect(yourAI({ keys: keys(new Map()), fetch: falAt(401), plugins: plugins as never }).falKey(FAL)).rejects.toThrow("fal didn't accept that key")
  const down = (async () => {
    throw new TypeError("fetch failed")
  }) as typeof fetch
  await expect(yourAI({ keys: keys(new Map()), fetch: down, plugins: plugins as never }).falKey(FAL)).rejects.toThrow("fal couldn't be reached")
  expect(asked).toEqual([])
})
