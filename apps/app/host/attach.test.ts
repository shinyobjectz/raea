// A file attached in the composer lands in the project's attachments/ folder, posted as it is or (from raea's window)
// as base64, and the page reads it back from there, and only from there.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { attach, attachment } from "./attach.ts"

const home = mkdtempSync(path.join(tmpdir(), "raea-attach-"))
const project = path.join(home, "projects/launch")
const dirOf = async (_w: string, p: string) => (p === "launch" ? project : null)
let server: Server
let base = ""

beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://t")
    if (u.pathname === "/host/attach")
      return void attach(req, dirOf).then(
        (r) => res.end(JSON.stringify(r)),
        (e: Error) => ((res.statusCode = 500), res.end(e.message)),
      )
    void attachment(req, res, dirOf)
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  rmSync(home, { recursive: true, force: true })
})

const q = (o: Record<string, string>) => new URLSearchParams({ workspace: "Internal", project: "launch", ...o })

describe("attachments", () => {
  it("writes a posted file, and a base64 one as its bytes, each under a free name", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])
    const a = (await (await fetch(`${base}/host/attach?${q({ name: "board.png" })}`, { method: "POST", body: png })).json()) as { path: string; name: string }
    expect(a).toEqual({ path: path.join(project, "attachments/board.png"), name: "board.png" })
    expect(readFileSync(a.path)).toEqual(png)
    const b = (await (await fetch(`${base}/host/attach?${q({ name: "board.png", encoding: "base64" })}`, { method: "POST", body: png.toString("base64") })).json()) as { path: string; name: string }
    expect(b.name).toBe("board-2.png")
    expect(readFileSync(b.path)).toEqual(png)
  })

  it("writes a file dropped on the project's Source into assets/, and nowhere but there or attachments/", async () => {
    const wav = Buffer.from("RIFF0000WAVE")
    const a = (await (await fetch(`${base}/host/attach?${q({ name: "bed.wav", into: "assets" })}`, { method: "POST", body: wav })).json()) as { path: string; name: string }
    expect(a).toEqual({ path: path.join(project, "assets/bed.wav"), name: "bed.wav" })
    expect(readFileSync(a.path)).toEqual(wav)
    for (const into of ["out", "..", "assets/../.."]) {
      const r = await fetch(`${base}/host/attach?${q({ name: "x.wav", into })}`, { method: "POST", body: wav })
      expect(r.status).toBe(500)
      expect(await r.text()).toContain("can't be written into")
    }
  })

  it("serves a project's attachment with its type, and nothing outside attachments/", async () => {
    const r = await fetch(`${base}/host/attachment?${q({ name: "board.png" })}`)
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("image/png")
    expect(Buffer.from(await r.arrayBuffer())[1]).toBe(0x50)
    writeFileSync(path.join(project, "brief.ts"), "secret")
    for (const name of ["../brief.ts", "..", "", ".hidden"]) expect((await fetch(`${base}/host/attachment?${q({ name })}`)).status).toBe(404)
    expect((await fetch(`${base}/host/attachment?${q({ name: "board.png", project: "elsewhere" })}`)).status).toBe(404)
  })
})
