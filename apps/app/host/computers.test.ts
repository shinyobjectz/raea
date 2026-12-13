import { createServer, type Server } from "node:http"
import { afterAll, beforeAll, expect, test } from "vitest"
import { computers } from "./computers"

// Settings › Computers through this computer's host (11-26): raea-api asked with the device token, the count raea-api's
// own, this machine told once, and merging, undoing and removing passed on as they are
const seen: { method: string; url: string; body: unknown; auth?: string }[] = []
let server: Server
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = ""
    for await (const c of req) raw += c
    seen.push({ method: req.method!, url: req.url!, body: raw ? JSON.parse(raw) : undefined, auth: req.headers.authorization })
    res.setHeader("content-type", "application/json")
    if (req.url === "/v1/devices")
      return res.end(JSON.stringify({ devices: [
        { id: "00000000-0000-4000-8000-000000000001", name: "Mac-mini", online: true, last_seen: 1, current: true, same_as_this: false, node: "n1" },
        { id: "00000000-0000-4000-8000-000000000002", name: "Mac-mini", online: false, last_seen: 0, current: false, same_as_this: true, node: null },
        { id: "00000000-0000-4000-8000-000000000003", name: "raea cloud", kind: "cloud", online: false, last_seen: 0, current: false },
      ] }))
    if (req.url === "/v1/billing") return res.end(JSON.stringify({ account: { plan: "team", kind: "user" }, included: { devices: 10 }, usage: { devices: 1 } }))
    if (req.url === "/v1/devices/merge") return res.end(JSON.stringify({ ids: (JSON.parse(raw) as { ids: string[] }).ids }))
    res.end("{}")
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  process.env.RAEA_API = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  process.env.RAEA_MACHINE_ID = "test-mac"
})
afterAll(() => server.close())

test("the list: raea-api's count, cloud left out, this machine told once", async () => {
  const c = computers(async () => "tok")
  const l = (await c.ask({ op: "list" })) as { state: string; computers: { name: string; counted: boolean; same_as_this: boolean }[] }
  expect(l).toMatchObject({ state: "ok", count: 1, cap: 10, plan: "Studio" })
  expect(l.computers.map((x) => [x.name, x.counted, x.same_as_this])).toEqual([["Mac-mini", true, false], ["Mac-mini", false, true]])
  await c.ask({ op: "list" })
  const told = seen.filter((s) => s.url === "/v1/devices/self")
  expect(told).toHaveLength(1)
  expect((told[0].body as { machine: string }).machine).toMatch(/^[0-9a-f]{64}$/)
  expect(seen.every((s) => s.auth === "Bearer tok")).toBe(true)
})

test("merge and undo go to raea-api with the ids; a bad id is refused here", async () => {
  const c = computers(async () => "tok")
  const id = "00000000-0000-4000-8000-000000000002"
  expect(await c.ask({ op: "merge", ids: [id, "nope"] })).toEqual({ ids: [id] })
  await c.ask({ op: "unmerge", ids: [id] })
  expect(seen.filter((s) => s.url === "/v1/devices/merge").map((s) => s.body)).toEqual([{ ids: [id] }, { ids: [id], undo: true }])
  await expect(c.ask({ op: "remove", id: "nope" })).rejects.toThrow("which computer?")
})

test("signed out, there's nothing to list", async () => {
  expect(await computers(async () => null).ask({ op: "list" })).toEqual({ state: "signed-out" })
})
