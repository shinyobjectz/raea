// Settings › Models' ChatGPT sign-in (modelsignin.js connectCodex) when ChatGPT refuses Codex's device code because
// the account has device code sign-in off (raea cloud answers it as code device_code_sign_in_off, harness/claude.ts):
// a step that links ChatGPT's Security settings and starts again on Connect again, never codex's terminal words
import { expect, mock, test } from "bun:test"

type Step = { title: string; body?: { text: string; link?: { href: string; label: string } }; ok?: string }
const steps: Step[] = []
const toasts: string[] = []
let answers: unknown[] = []
let calls: { path: string; method?: string }[] = []
let answer: (path: string) => unknown = () => ({})

mock.module("/ui.js", () => ({
  ask: async () => true,
  form: async (o: Step) => (steps.push(o), answers.shift() ?? null),
  choose: async () => "chatgpt",
  flow: (fn: () => Promise<unknown>) => fn(),
  toast: (t: string) => toasts.push(t),
  icon: () => "",
  claudeLogo: () => "",
  geminiLogo: () => "",
}))
mock.module("/app.js", () => ({
  api: async (path: string, init: { method?: string } = {}) => {
    calls.push({ path, method: init.method })
    const r = answer(path)
    if (r instanceof Error) throw r
    return r
  },
}))
mock.module("/modelcost.js", () => ({ sharingWords: () => "", usd: (n: number) => `$${n}`, monthRows: () => "", subscriptionWords: () => "" }))
const { connectCodex, CHATGPT_SECURITY, DEVICE_CODE_OFF } = await import("../modelsignin.js")

/** what raea cloud answers when the agent VM's codex printed ChatGPT's refusal (as recorded 12-14) */
const refused = () => Object.assign(new Error("device code sign-in is off"), { name: "ApiError", status: 400, code: DEVICE_CODE_OFF })
const h = { act: async (fn: () => Promise<void>) => { try { await fn() } catch (e) { toasts.push(`Couldn't: ${(e as Error).message}`) } }, load: () => {} }
const reset = () => ((steps.length = 0), (toasts.length = 0), (calls = []), (answers = []))

test("device code sign-in off: a step linking ChatGPT's Security settings; Connect again starts a fresh sign-in", async () => {
  reset()
  let starts = 0
  answer = (p) => (p === "/v1/settings/models/codex/sign-in" ? (++starts === 1 ? refused() : { id: "a".repeat(24), url: "https://auth.openai.com/codex/device", code: "ABCD-EFGH1" }) : { id: "cl_1" })
  answers = [{}, { label: "" }]
  await connectCodex(h)
  expect(steps[0].title).toBe("Turn on device code sign-in")
  expect(steps[0].body?.link?.href).toBe(CHATGPT_SECURITY)
  expect(CHATGPT_SECURITY).toBe("https://chatgpt.com/#settings/Security")
  expect(steps[0].ok).toBe("Connect again")
  expect(steps[0].body?.text).toContain("press Connect again")
  expect(JSON.stringify(steps)).not.toContain("codex login")
  expect(steps[1].body?.text).toContain("ABCD-EFGH1")
  expect(starts).toBe(2)
  expect(toasts).toContain("Codex connected")
})

test("closing the step ends it; the refusal while waiting shows the same step", async () => {
  reset()
  answer = () => refused()
  await connectCodex(h)
  expect(steps.map((s) => s.title)).toEqual(["Turn on device code sign-in"])
  expect(calls.length).toBe(1)

  reset()
  answer = (p) => (p === "/v1/settings/models/codex/sign-in" ? { id: "b".repeat(24), url: "https://auth.openai.com/codex/device", code: "WXYZ-1234" } : refused())
  answers = [{ label: "" }, null]
  await connectCodex(h)
  expect(steps.map((s) => s.title)).toEqual(["Enter this code on OpenAI's page", "Turn on device code sign-in"])
  expect(toasts).not.toContain("Codex connected")
})

test("any other refusal still says what the server said", async () => {
  reset()
  answer = () => Object.assign(new Error("Codex didn't print a sign-in code: error sending request"), { status: 400, code: null })
  await connectCodex(h)
  expect(steps).toEqual([])
  expect(toasts).toEqual(["Couldn't start the sign-in: Codex didn't print a sign-in code: error sending request"])
})
