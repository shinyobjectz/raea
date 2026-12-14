import { expect, test } from "bun:test"
import { listed, ROWS } from "../src/index.ts"
import { HOLE, listedPath, scan } from "../scan.ts"

const paths = (src: string) => scan(src).map((n) => [n.path.replaceAll(HOLE, "$"), n.methods])

test("a module's API paths: literals, templates with holes, and the method its call says", () => {
  const src = [
    `const a = await api("/v1/projects")`,
    "await api(`/v1/projects/${encodeURIComponent(p.id)}/stop`, { method: \"POST\", body: JSON.stringify({ why }) })",
    "const b = api(v ? `/v1/boards/${v.id}` : \"/v1/boards\", { method: v ? \"PATCH\" : \"POST\" })",
    "x.api(\"/v1/not-a-call\")",
    "post(`/v1/voicebox/sessions/${s.id}/end`, {})",
    "// api(\"/v1/in-a-comment\")",
    "const re = /[\"'`]\\/v1\\/x/g; const c = request(\"/auth/session\")",
    "api(`/v1/agents/${agent ?? (await api(\"/v1/agents/primary\")).id}/triggers`, { method: \"POST\" })",
    "api(`/v1/composio/toolkits${q ? `?q=${q}` : \"\"}`)",
    "api(\"/v1/x\", { ...init })",
  ].join("\n")
  expect(paths(src)).toEqual([
    ["/v1/projects", ["GET"]],
    ["/v1/projects/$/stop", ["POST"]],
    ["/v1/boards/$", null],
    ["/v1/boards", null],
    ["/v1/not-a-call", null],
    ["/v1/voicebox/sessions/$/end", ["POST"]],
    ["/auth/session", ["GET"]],
    ["/v1/agents/$/triggers", ["POST"]],
    ["/v1/composio/toolkits$", ["GET"]],
    ["/v1/x", null],
    ["/v1/agents/primary", null],
  ])
})

test("a named path is the contract's when a route has its segments and method", () => {
  const ok = (path: string, methods: string[] | null = null) => listedPath(ROWS, { path: path.replaceAll("$", HOLE), line: 1, methods })
  expect(ok("/v1/projects/$/stop", ["POST"])).toBe(true)
  expect(ok("/v1/projects/$/stop", ["GET"])).toBe(false)
  expect(ok("/v1/composio/toolkits$")).toBe(true) // a query glued on
  expect(ok("/v1/zernio/accounts/$$", ["DELETE"])).toBe(true)
  expect(ok("/v1/settings/$", ["POST"])).toBe(true) // pause or resume
  expect(ok("/v1/projects?limit=100")).toBe(true)
  expect(ok("/v1/nothing")).toBe(false)
  expect(ok("/v1/projects/$/nothing")).toBe(false)
})

test("a request is the contract's route by its method and path; the literal route over a :name", () => {
  expect(listed("GET", "/v1/libraries/footage")?.[2]).toBe("footage")
  expect(listed("GET", "/v1/libraries/lb-1")?.[1]).toBe("/v1/libraries/:library")
  expect(listed("POST", "https://api.raea.cloud/v1/projects/p-1/stop?x=1")?.[1]).toBe("/v1/projects/:project/stop")
  expect(listed(undefined, "/v1/projects")?.[0]).toBe("GET")
  expect(listed("DELETE", "/v1/projects")).toBeNull()
  expect(listed("GET", "/v1/projects//stop")).toBeNull()
})
