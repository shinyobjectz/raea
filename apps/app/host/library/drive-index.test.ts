import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { dressHit, driveFolder, pullPicked } from "./drive-index.ts"
import { askIndex, type FastIndex } from "./fast.ts"

// A fake Google Drive for drive.file: a file's metadata (with a thumbnailLink on this same fake, or on another host),
// its thumbnail at the size asked (=sN), its bytes (alt=media), all to the picker's token only.
const TOKEN = "ya29.picked"
const asked: string[] = []
let server: Server
let base = ""
const pic = Buffer.alloc(4096, 7)
const files: Record<string, { name: string; mimeType: string; thumb?: string; modifiedTime: string }> = {}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "", "http://x")
    asked.push(`${url.pathname}${url.search}`)
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end()
    const t = /^\/thumb\/(\w+)=s(\d+)$/.exec(url.pathname)
    if (t) return res.writeHead(200, { "content-type": t[1].startsWith("png") ? "image/png" : "image/jpeg" }).end(Buffer.concat([pic, Buffer.from(t[2])]))
    const m = /^\/drive\/v3\/files\/([\w-]+)$/.exec(url.pathname)
    const f = m && files[m[1]]
    if (!f) return res.writeHead(404).end('{"error":{"code":404}}')
    if (url.searchParams.get("alt") === "media") return res.writeHead(200, { "content-type": f.mimeType, "content-length": String(pic.length) }).end(pic)
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: m[1], name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, thumbnailLink: f.thumb }))
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.RAEA_GOOGLE_APIS = base
  Object.assign(files, {
    "f-beach": { name: "beach.heic", mimeType: "image/heic", thumb: `${base}/thumb/jpgbeach=s220`, modifiedTime: "2026-11-01T00:00:00Z" },
    "f-dog": { name: "dog.mov", mimeType: "video/quicktime", thumb: `${base}/thumb/pngdog=s220`, modifiedTime: "2026-11-02T00:00:00Z" },
    "f-raw": { name: "scan.tif", mimeType: "image/tiff", modifiedTime: "2026-11-03T00:00:00Z" },
    "f-new": { name: "fresh.mp4", mimeType: "video/mp4", modifiedTime: "2026-11-04T00:00:00Z" },
    "f-away": { name: "away.mp4", mimeType: "video/mp4", thumb: "https://evil.example/thumb=s220", modifiedTime: "2026-11-04T00:00:00Z" },
    "f-doc": { name: "plan.pdf", mimeType: "application/pdf", thumb: `${base}/thumb/jpgdoc=s220`, modifiedTime: "2026-11-04T00:00:00Z" },
    "f-dir": { name: "Holiday", mimeType: "application/vnd.google-apps.folder", modifiedTime: "2026-11-04T00:00:00Z" },
    "f-shut": { name: "shut.mov", mimeType: "video/quicktime", thumb: `${base}/shut/x=s220`, modifiedTime: "2026-11-04T00:00:00Z" },
  })
})
afterAll(() => {
  server.close()
  delete process.env.RAEA_GOOGLE_APIS
})

const cloud = (log: string[] = []) => ({
  call: async <T>(method: string, p: string): Promise<T> => {
    log.push(`${method} ${p}`)
    if (p === "/v1/connections/c-1/token") return { access_token: TOKEN, expires_at: null } as T
    if (p === "/v1/connections/c-1/picks/s-1") return { files: Object.entries(files).map(([id, f]) => ({ id, name: f.name, mimeType: f.mimeType })) } as T
    if (p === "/v1/connections") return { connections: [{ id: "c-1", provider: "drive", name: "someone@example.com", broken: null }, { id: "y-1", provider: "youtube", name: "Octo", broken: null }] } as T
    throw new Error(`no ${p}`)
  },
  signedIn: async () => true,
})
const picked = (ids: string[]) => ids.map((id) => ({ id, name: files[id]?.name ?? id, mimeType: files[id]?.mimeType ?? "" }))

describe("Google Drive in the Index", () => {
  it("keeps Drive's thumbnail of each picked picture and video, makes one from a picture Drive has none of, and leaves out the rest", async () => {
    const home = path.join(mkdtempSync(path.join(tmpdir(), "raea-gdrive-")), "fast")
    const made: string[] = []
    const sips = async (from: string, to: string) => (made.push(path.basename(from)), copyFileSync(from, to))
    asked.length = 0
    const p = await pullPicked(cloud(), home, "c-1", picked(["f-beach", "f-dog", "f-raw", "f-new", "f-away", "f-doc", "f-dir", "f-shut", "f-gone", "../x"]), { sips, platform: "darwin" })
    const folder = driveFolder(home, "c-1")
    expect(p.folder).toBe(folder)
    expect(p.added).toBe(3)
    // Drive's thumbnails at 512 px, a jpeg and a png as Drive sent them; the TIFF Drive had no picture of made small here
    expect(readdirSync(folder).sort()).toEqual(["drive.json", "f-beach.jpg", "f-dog.png", "f-raw.jpg"])
    expect(asked).toContain("/thumb/jpgbeach=s512")
    expect(readFileSync(path.join(folder, "f-beach.jpg")).subarray(pic.length).toString()).toBe("512")
    expect(made).toEqual([".f-raw.original"])
    expect(asked).toContain("/drive/v3/files/f-raw?alt=media&supportsAllDrives=true")
    // a video Drive hasn't pictured, a thumbnail on another host (the token goes only to Google's), a document, a file
    // Drive won't show raea, a bad id: each left out and said
    expect(Object.fromEntries(p.skipped.map((s) => [s.name, s.why]))).toEqual({
      "fresh.mp4": "Google Drive hasn't made a picture of this video yet",
      "away.mp4": "Google Drive hasn't made a picture of this video yet",
      "plan.pdf": "not a picture or a video",
      Holiday: "a folder: open it in the Picker and pick what's in it",
      "shut.mov": "Google Drive's picture of it didn't come (404)",
      "f-gone": "Google Drive won't let raea read it: pick it again",
      "../x": "not a Google Drive file",
    })
    expect(asked.some((a) => a.includes("evil"))).toBe(false)
    expect(asked.filter((a) => a.includes("alt=media"))).toHaveLength(1)

    // a hit on a kept thumbnail is named as the file is in Drive and opens there; any other hit is as it was
    const hit = dressHit(home, { item: 1, locator: path.join(folder, "f-dog.png"), name: "f-dog.png" })
    expect(hit).toMatchObject({ name: "dog.mov", web: "https://drive.google.com/file/d/f-dog/view" })
    expect(dressHit(home, { item: 2, locator: "/Users/you/Pictures/cat.jpg", name: "cat.jpg" })).toEqual({ item: 2, locator: "/Users/you/Pictures/cat.jpg", name: "cat.jpg" })

    // picked again: the same versions are kept, not fetched again
    asked.length = 0
    const again = await pullPicked(cloud(), home, "c-1", picked(["f-beach", "f-dog"]), { sips, platform: "darwin" })
    expect(again).toMatchObject({ added: 0, kept: 2 })
    expect(asked.some((a) => a.startsWith("/thumb/"))).toBe(false)
  })

  it("the page's asks: Drives connected, a pick collected into the index, a hit opening in Drive, and its folder going with its source", async () => {
    const home = path.join(mkdtempSync(path.join(tmpdir(), "raea-gdrive-")), "fast")
    const folder = driveFolder(home, "c-1")
    const ixAsked: Record<string, unknown>[] = []
    const ix = {
      running: true,
      ask: async (b: Record<string, unknown>) => {
        ixAsked.push(b)
        if (b.op === "add") return { ok: true, root: b.path }
        if (b.op === "status") return { sources: [{ id: "ixd-1", kind: "folder", root: folder }], home }
        if (b.op === "remove") return { ok: true, source: b.source, removed: 3 }
        if (b.op === "search") return { hits: [{ item: 4, score: 0.2, t: 0, source: "ixd-1", kind: "picture", name: "f-beach.jpg", locator: path.join(folder, "f-beach.jpg") }] }
        return {}
      },
    } as unknown as FastIndex
    const log: string[] = []
    const ran: { bin: string; args: string[] }[] = []
    const o = { home, cloud: cloud(log), platform: "darwin" as const, run: async (c: { bin: string; args: string[] }) => void ran.push(c) }

    expect(await askIndex({ op: "drive" }, ix, o)).toEqual({ signedIn: true, connections: [{ id: "c-1", name: "someone@example.com" }] })
    expect(await askIndex({ op: "drive" }, ix, { ...o, cloud: { ...cloud(), signedIn: async () => false } })).toEqual({ signedIn: false, connections: [] })
    const r = await askIndex({ op: "drive-picked", connection: "c-1", state: "s-1" }, ix, o)
    // (the TIFF Drive has no picture of fails sips here: its bytes are a stand-in, and it is said, not thrown)
    expect(r).toMatchObject({ files: 8, added: 2, root: folder })
    expect(ixAsked).toContainEqual({ op: "add", path: folder })
    expect(log).toEqual(["GET /v1/connections", "GET /v1/connections/c-1/picks/s-1", "GET /v1/connections/c-1/token"])

    // a search's hit on it says its Drive name and page; pressing it opens the page, not Finder
    const s = await askIndex({ op: "search", q: "beach" }, ix, o)
    expect((s.hits as { name: string; web?: string }[])[0]).toMatchObject({ name: "beach.heic", web: "https://drive.google.com/file/d/f-beach/view" })
    const prev = process.env.RAEA_NO_OPEN
    delete process.env.RAEA_NO_OPEN
    expect(await askIndex({ op: "reveal", locator: path.join(folder, "f-beach.jpg") }, ix, o)).toEqual({ opened: true, web: "https://drive.google.com/file/d/f-beach/view" })
    if (prev !== undefined) process.env.RAEA_NO_OPEN = prev
    expect(ran).toEqual([{ bin: "/usr/bin/open", args: ["https://drive.google.com/file/d/f-beach/view"] }])
    // status says where Drive's thumbnails are kept, so the page shows that source as Google Drive
    expect((await askIndex({ op: "status" }, ix, o)).drive).toBe(realpathSync(path.dirname(folder)))

    // off: the source out of the index and its thumbnails deleted (raea's own, kept only for the index)
    expect(existsSync(folder)).toBe(true)
    await askIndex({ op: "remove", source: "ixd-1" }, ix, o)
    expect(ixAsked).toContainEqual({ op: "remove", source: "ixd-1" })
    expect(existsSync(folder)).toBe(false)
  })
})
