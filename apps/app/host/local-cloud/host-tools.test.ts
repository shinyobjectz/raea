import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, folderIn, hostTools, HOST_TOOLS, type Deps } from "./host-tools.ts"

const deps = (): Deps => ({
  storage: vi.fn(async (name: string, _i: Record<string, unknown>, ctx: { cwd: string }) => ({ name, cwd: ctx.cwd })) as unknown as Deps["storage"],
  bug: vi.fn(async () => ({ said: "sent" })) as unknown as Deps["bug"],
})

describe("host tools", () => {
  it("takes only a run's folder under the work folder", () => {
    expect(folderIn("/w", "threads/resp_abc")).toBe("/w/threads/resp_abc")
    expect(folderIn("/w", "threads/../../etc")).toBeNull()
    expect(folderIn("/w", "/etc")).toBeNull()
    expect(folderIn("/w", null)).toBeNull()
  })

  it("lists the four tools, and no ask with the feed's schemas", async () => {
    const r = (await answer({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { cwd: null, agent: "claude" }, deps())) as { result: { tools: { name: string; inputSchema: unknown }[] } }
    expect(r.result.tools.map((t) => t.name)).toEqual([...HOST_TOOLS])
    expect(r.result.tools.every((t) => typeof t.inputSchema === "object")).toBe(true)
  })

  it("answers a call in the run's folder, and refuses one that needs a folder without it", async () => {
    const d = deps()
    const ok = (await answer({ id: 2, method: "tools/call", params: { name: "storage_status", arguments: {} } }, { cwd: "/w/threads/t1", agent: "claude" }, d)) as { result: { content: { text: string }[]; isError?: boolean } }
    expect(ok.result.isError).toBeUndefined()
    expect(ok.result.content[0].text).toContain("/w/threads/t1")
    const no = (await answer({ id: 3, method: "tools/call", params: { name: "storage_plan", arguments: {} } }, { cwd: null, agent: "claude" }, d)) as { result: { isError?: boolean } }
    expect(no.result.isError).toBe(true)
    const bug = (await answer({ id: 4, method: "tools/call", params: { name: "bug_report", arguments: { title: "x" } } }, { cwd: null, agent: "claude" }, d)) as { result: { isError?: boolean } }
    expect(bug.result.isError).toBeUndefined()
    // a model's opinion of the work is no tool here (raea docs/check.feature)
    const asked = (await answer({ id: 6, method: "tools/call", params: { name: "ask", arguments: { file: "out/a.mp4" } } }, { cwd: "/w/threads/t1", agent: "claude" }, d)) as { result: { isError?: boolean } }
    expect(asked.result.isError).toBe(true)
    const other = (await answer({ id: 5, method: "tools/call", params: { name: "feed_post", arguments: {} } }, { cwd: "/w/threads/t1", agent: "claude" }, d)) as { result: { isError?: boolean } }
    expect(other.result.isError).toBe(true)
  })

  describe("over HTTP", () => {
    let server: Server | undefined
    afterEach(() => server?.close())
    const up = async () => {
      const t = hostTools({ work: "/w", agent: () => "claude", token: "k", d: deps() })
      server = createServer((req, res) => {
        if (!t.handle(req, res, req.url ?? "")) res.writeHead(404).end()
      })
      await new Promise<void>((ok) => server!.listen(0, "127.0.0.1", ok))
      return { t, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
    }
    const post = (url: string, token: string, body: unknown) => fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) })

    it("opens only with its key, and reads the folder from the URL", async () => {
      const { t, origin } = await up()
      const { HOST_MCP_URL } = t.env(origin)
      expect((await post(HOST_MCP_URL, "wrong", { id: 1, method: "tools/list" })).status).toBe(401)
      const r = (await (await post(`${HOST_MCP_URL}?folder=threads%2Ft9`, "k", { id: 1, method: "tools/call", params: { name: "storage_status", arguments: {} } })).json()) as { result: { content: { text: string }[] } }
      expect(JSON.parse(r.result.content[0].text)).toEqual({ name: "storage_status", cwd: "/w/threads/t9" })
    })
  })
})
