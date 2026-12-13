import { expect, test } from "bun:test"
import { answers, ApiError, routes } from "../src/index.ts"

test("the zoo's routes: search and transcribe are answered in the cloud and on each desktop", () => {
  for (const t of ["cloud", "mac", "windows", "linux"] as const) expect(answers("search", t)).toBe(true)
  expect(routes.transcribe.calls).toContain("/v1/words")
})

test("an API refusal keeps its status and code", () => {
  const e = ApiError.from(401, { error: { message: "expired", code: "session_expired" } })
  expect([e.message, e.status, e.code, e instanceof Error]).toEqual(["expired", 401, "session_expired", true])
  expect(ApiError.from(500, null).message).toBe("500")
})
