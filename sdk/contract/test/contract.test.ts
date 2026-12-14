import { expect, test } from "bun:test"
import { answers, ApiError, capabilities, routes } from "../src/index.ts"

test("the zoo's routes: search and transcribe are answered in the cloud and on each desktop", () => {
  for (const t of ["cloud", "mac", "windows", "linux"] as const) expect(answers("search", t)).toBe(true)
  expect(routes.transcribe.calls).toContain("/v1/words")
  expect(capabilities("cloud")).toEqual(Object.keys(routes).filter((c) => routes[c as keyof typeof routes].targets.includes("cloud")))
})

test("an API refusal keeps its status and code", () => {
  const e = ApiError.from(401, { error: { message: "expired", code: "session_expired" } })
  expect([e.message, e.status, e.code, e instanceof Error]).toEqual(["expired", 401, "session_expired", true])
  expect(ApiError.from(500, null).message).toBe("500")
})

test("a group named for a zoo capability holds only routes under its calls; every route is one line of api.ts", () => {
  const { API } = require("../src/api.ts") as typeof import("../src/api.ts")
  for (const [group, rs] of Object.entries(API)) {
    if (!(group in routes)) continue
    const bare = (p: string) => p.replace(/:\w+/g, ":")
    const calls = routes[group as keyof typeof routes].calls.map(bare)
    for (const key of Object.keys(rs)) {
      const path = bare(key.split(" ")[1])
      expect([key, calls.some((c) => path === c || path.startsWith(`${c}/`))]).toEqual([key, true])
    }
  }
  const text = require("node:fs").readFileSync(new URL("../src/api.ts", import.meta.url), "utf8") as string
  const keys = Object.values(API).flatMap((rs) => Object.keys(rs))
  expect(keys.filter((k) => !new RegExp(`^    "${k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}": [a-z]+(<[^\\n]*>)?\\([^\\n]*\\),$`, "m").test(text))).toEqual([])
  expect(new Set(keys).size).toBe(keys.length)
})
