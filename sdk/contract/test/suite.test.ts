import { expect, test } from "bun:test"
import { listed } from "../src/index.ts"
import { failures, suite } from "../suite.ts"

const json = (body: unknown, status = 200) => Response.json(body, { status })
const noRoute = (req: Request) => json({ error: { message: `no route ${req.method} ${new URL(req.url).pathname}`, code: "no_route" } }, 404)

test("a base that answers each route as the contract says passes; what it gets wrong is named", async () => {
  const good = async (req: Request) => {
    const r = listed(req.method, req.url)
    if (!r) return noRoute(req)
    if (r[3] === "stream") return new Response("data: {}\n\n", { headers: { "content-type": "text/event-stream" } })
    if (r[3] === "bytes") return new Response(new Uint8Array([1]))
    return r[3] === "list" ? json({ object: "list", data: [] }) : json({ id: "x" })
  }
  expect(failures(await suite(good))).toEqual([])
  // a route it doesn't serve, a list without its data, a stream that isn't one, a refusal (which shows a handler)
  const bad = async (req: Request) => {
    const p = new URL(req.url).pathname
    if (p === "/v1/inbox/hide") return noRoute(req)
    if (p === "/v1/boards" && req.method === "GET") return json({ boards: [] })
    if (p === "/v1/projects/probe/watch") return json({})
    if (p === "/v1/clients/probe") return json({ error: { message: "no client probe", code: "not_found" } }, 404)
    return good(req)
  }
  expect(failures(await suite(bad, { only: (r) => ["/v1/inbox/hide", "/v1/boards", "/v1/projects/:project/watch", "/v1/clients/:client"].includes(r[1]) })).sort()).toEqual([
    "GET /v1/boards: answered JSON without a data list",
    "GET /v1/projects/:project/watch: answered application/json;charset=utf-8, not an event stream",
    "POST /v1/inbox/hide: no route: no route POST /v1/inbox/hide",
  ])
  // a base that never answers fails by the deadline, not by hanging
  expect(failures(await suite(() => new Promise(() => {}), { only: (r) => r[1] === "/v1/me" && r[0] === "GET", deadline: 30 }))).toEqual(["GET /v1/me: no answer in 30 ms"])
})
