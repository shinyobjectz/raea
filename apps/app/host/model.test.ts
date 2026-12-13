import { afterEach, describe, expect, it, vi } from "vitest"
import { request, schemaErrors } from "../../../zoo/providers/fns.ts"
import { gameReviseFn, noteAnswerFn, noteClassifyFn, pieceReviseFn, tasteProposeFn, type TasteProposeOut } from "../../../zoo/fns.ts"
import { APP_FNS, misses, rows } from "./evals/fns.ts"
import { keys } from "./keys.ts"
import { reviseInput } from "./make.ts"
import { ask, NoModelKey } from "./model.ts"
import { answerInput, classifyInput, VERBS } from "./notes.ts"
import { gameInput, PLAY_RULES } from "./revise-play.ts"
import { type Correction, FORMS, proposalOf, proposeInput } from "./taste.ts"

// The app's model calls are zoo functions (zoo/fns/<id>/) asked on the person's OpenRouter key. Nothing here asks a
// model: fetch is stubbed where a call is made at all.
describe("a model call", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("is off without the person's OpenRouter key, and says so; nothing is sent", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const err = await ask(noteClassifyFn, classifyInput("tone it down", undefined, "Hello (watch)"), { what: "Reading a note", keys: keys(new Map()) }).catch((e) => e)
    expect(err).toBeInstanceOf(NoModelKey)
    expect(err.status).toBe(409)
    expect(err.message).toBe("Reading a note is off: raea asks a Claude model for it on your OpenRouter key, and none is set. Add one in Settings › Your AI.")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("goes to OpenRouter on the person's key, on the function's Claude model", async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: '{"verb":"quieter","part":""}' }, finish_reason: "stop" }], usage: {} }), { status: 200 }))
    vi.stubGlobal("fetch", fetch)
    const { out, version } = await ask(noteClassifyFn, classifyInput("tone it down", undefined, "Hello (watch)"), { what: "Reading a note", keys: keys(new Map([["openrouter", "sk-or-v1-0123456789abcdef"]])) })
    expect(out).toEqual({ verb: "quieter", part: "" })
    expect(version).toBe(noteClassifyFn.version)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-or-v1-0123456789abcdef")
    expect(JSON.parse(String(init.body)).model).toMatch(/^anthropic\/claude-/)
  })
})

describe("each caller and its function agree", () => {
  it("every app function asks a Claude model", () => {
    for (const fn of APP_FNS) expect(fn.model, fn.id).toMatch(/^anthropic\/claude-/)
  })

  it("note.classify: the moves sent are the moves its answer can name", () => {
    expect(request(noteClassifyFn, classifyInput("tone it down", "title", "Hello (watch)"))).toBeTruthy()
    expect((noteClassifyFn.outSchema.properties as { verb: { enum: string[] } }).verb.enum).toEqual(Object.keys(VERBS))
  })

  it("note.answer: the controls go in with their values, and the values come back by id", () => {
    const a = { project: "p", brief: "", role: "motion designer", item: "Hello (watch)", note: { verb: "quieter", words: "less glow" }, controls: [{ id: "glow", label: "Glow", min: 0, max: 1, default: 0.5 }], values: { glow: 0.8 } }
    const input = answerInput(a, "context", "guide")
    expect(input.controls).toEqual([{ id: "glow", label: "Glow", min: 0, max: 1, now: 0.8 }])
    expect(request(noteAnswerFn, input)).toBeTruthy()
  })

  it("taste.propose: the forms, files and axes it can answer are the ones the loop keeps", () => {
    const c = (id: string, said: string): Correction => ({ id, when: "2026-10-24T10:00:00Z", project: "p", item: "i", kind: "watch", by: "note", said, settled: undefined })
    const open = [c("c-1", "move the caption up"), c("c-2", "the caption is too low")]
    const axes = [{ name: "dark", words: "murky" }]
    expect(request(tasteProposeFn, proposeInput(open, { motion: ["Always"] }, axes))).toBeTruthy()
    expect(proposeInput(open, {}, axes).forms).toBe(FORMS)
    const out: TasteProposeOut = { repeats: true, of: ["c-1", "gone"], line: " Captions sit high. ", file: "ui", section: "Always", check: "text-above 62%", axis: "dark", ask: "Twice now. Keep it?" }
    expect(schemaErrors(out, tasteProposeFn.outSchema)).toEqual([])
    expect(proposalOf(out, open, open[1], axes)).toEqual({ line: "Captions sit high.", file: "motion", section: "Always", check: "text-above 62%", axis: "dark", ask: "Twice now. Keep it?", of: ["c-1", "c-2"] })
    expect(proposalOf({ ...out, repeats: false }, open, open[1], axes)).toBeUndefined()
    expect(proposalOf({ ...out, check: "", axis: "" }, open, open[1], axes)).not.toHaveProperty("axis")
  })

  it("piece.revise: an issue goes in with only the fields the critique set", () => {
    const input = reviseInput({ tsx: "/x/hello.tsx", issues: [{ id: "p-1", name: "too dim", rank: "P1", at: undefined, fix: undefined }] }, { context: "c", source: "registerRoot()", transcript: "", parts: "", guide: "g" })
    expect(input.issues).toEqual([{ id: "p-1", name: "too dim", rank: "P1" }])
    expect(request(pieceReviseFn, input)).toBeTruthy()
  })

  it("game.revise: only P0s and P1s go, by cause, and the play rules it names are the ones gamedBy holds", () => {
    const input = gameInput({ tsx: "/x/catch.tsx", issues: [{ id: "m-answers", name: "no answer (0.0%)", rank: "P1" }, { id: "w", name: "weak", rank: "P2" }] }, "c", "registerRoot()")
    expect(input.issues).toEqual([{ id: "m-answers", said: "no answer" }])
    expect(request(gameReviseFn, input)).toBeTruthy()
    for (const rule of PLAY_RULES) expect(gameReviseFn.system).toContain(rule)
  })
})

describe("the eval sets", () => {
  it("every function has 5 to 20 rows, each input its schema's, split three ways", () => {
    for (const fn of APP_FNS) {
      const all = rows(fn.id)
      expect(all.length, fn.id).toBeGreaterThanOrEqual(5)
      expect(all.length, fn.id).toBeLessThanOrEqual(20)
      expect(new Set(all.map((r) => r.id)).size, fn.id).toBe(all.length)
      expect(new Set(all.map((r) => r.split)), fn.id).toEqual(new Set(["train", "val", "test"]))
      for (const r of all) expect(() => request(fn, r.input), `${fn.id} ${r.id}`).not.toThrow()
    }
  })

  it("note.classify's rows send the moves the caller sends", () => {
    for (const r of rows(noteClassifyFn.id)) expect(r.input.moves).toEqual(VERBS)
  })

  it("an answer is held to a row's expect", () => {
    const want = { verb: "quieter", values: [{ id: "glow", value: { $lt: 0.8 } }], source: { $re: "registerRoot" } }
    expect(misses(want, { verb: "quieter", values: [{ id: "speed", value: 1 }, { id: "glow", value: 0.4 }], source: "registerRoot(A)" })).toEqual([])
    expect(misses(want, { verb: "bolder", values: [{ id: "glow", value: 0.9 }], source: "" })).toEqual(['$.verb: "bolder", not "quieter"', '$.values: nothing like {"id":"glow","value":{"$lt":0.8}}', "$.source: doesn't match /registerRoot/"])
  })
})
