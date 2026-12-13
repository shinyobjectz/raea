import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { backup, backups, lastBackup, listed, restore, restoreIfAsked, skipped } from "./backup.ts"

// raea's storage stood in for: files by hash, held in memory; an allowance; the backups pointer (one a device)
function stand(o: { allowance?: number; pointer?: boolean } = {}) {
  const blobs = new Map<string, Buffer>()
  const puts: string[] = []
  let pointer: Record<string, unknown> | null = null
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on("data", (c: Buffer) => chunks.push(c)).on("end", () => {
      const body = Buffer.concat(chunks)
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const json = (v: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v))
      const url = req.url!
      if (url === "/v1/storage/usage") return json({ used: [...blobs.values()].reduce((n, b) => n + b.length, 0), uploading: 0, allowance: o.allowance ?? 1e12 })
      if (url === "/v1/storage/uploads") {
        const { sha256 } = JSON.parse(body.toString()) as { sha256: string }
        return json(blobs.has(sha256) ? { exists: true } : { url: `${base}/put/${sha256}` })
      }
      if (url === "/v1/storage/uploads/complete") return json({})
      if (url.startsWith("/put/")) {
        const sha = url.slice(5)
        expect(createHash("sha256").update(body).digest("hex")).toBe(sha)
        blobs.set(sha, body)
        puts.push(sha)
        return res.writeHead(200, { etag: "e" }).end()
      }
      if (url.startsWith("/v1/storage/blobs/")) return blobs.has(url.slice(18)) ? json({ url: `${base}/get/${url.slice(18)}`, size: blobs.get(url.slice(18))!.length }) : json({}, 404)
      if (url.startsWith("/get/")) return res.writeHead(200).end(blobs.get(url.slice(5)))
      if (url === "/v1/storage/backups") {
        if (o.pointer === false) return json({}, 404)
        if (req.method === "POST") return (pointer = { device: "d1", ...(JSON.parse(body.toString()) as object), at: 1 }), json(pointer)
        return json({ backups: pointer ? [{ ...pointer, manifest: pointer.sha256 }] : [] })
      }
      json({}, 404)
    })
  })
  return new Promise<{ api: string; blobs: typeof blobs; puts: string[]; close: () => void }>((ok) => server.listen(0, "127.0.0.1", () => ok({ api: `http://127.0.0.1:${(server.address() as { port: number }).port}`, blobs, puts, close: () => server.close() })))
}

// a work folder as the app's own raea cloud leaves one
function workspace() {
  const home = mkdtempSync(path.join(os.tmpdir(), "raea-work-"))
  for (const d of ["files/bots/b1", "account", "agents/claude-acp"]) mkdirSync(path.join(home, d), { recursive: true })
  writeFileSync(path.join(home, "files/bots/b1/file-aaaa"), Buffer.alloc(5000, 7))
  writeFileSync(path.join(home, "files/bots/b1/file-aaaa.r2meta.json"), '{"size":5000}')
  writeFileSync(path.join(home, "files/bots/b1/file-copy"), Buffer.alloc(5000, 7)) // the same bytes twice: one upload
  writeFileSync(path.join(home, "key"), "this computer's own secret")
  writeFileSync(path.join(home, "agents/claude-acp/spawn.json"), "{}")
  writeFileSync(path.join(home, "shown.json"), "{}")
  const db = new DatabaseSync(path.join(home, "account/a.sqlite"))
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE projects (name TEXT); INSERT INTO projects VALUES ('Alder'), ('Birch')")
  return { home, db }
}

let s: Awaited<ReturnType<typeof stand>>
let stateFile: string
beforeEach(async () => {
  s = await stand()
  stateFile = path.join(mkdtempSync(path.join(os.tmpdir(), "raea-backup-state-")), "state.json")
})
afterEach(() => s.close())

describe("a local workspace's backup", () => {
  it("leaves out this computer's key, its agents' registrations and a database's journals", () => {
    const { home, db } = workspace()
    expect(listed(home)).toEqual(["account/a.sqlite", "files/bots/b1/file-aaaa", "files/bots/b1/file-aaaa.r2meta.json", "files/bots/b1/file-copy", "shown.json"])
    expect(["key", "agents/x/spawn.json", "bot/a.sqlite-wal", "files/x.part"].every(skipped)).toBe(true)
    db.close()
  })

  it("sends every file once by its hash, a database as one whole copy while it is open, and lists the backup", async () => {
    const { home, db } = workspace()
    const last = await backup({ api: s.api, token: "t", home, name: "test Mac", stateFile })
    // five files, four different contents, and the manifest
    expect(last).toMatchObject({ files: 5, listed: true })
    expect(s.puts.length).toBe(5)
    expect(lastBackup(stateFile)?.manifest).toBe(last.manifest)
    expect(await backups({ api: s.api, token: "t" })).toMatchObject([{ manifest: last.manifest, files: 5, name: "test Mac" }])
    // nothing of the key went anywhere
    expect([...s.blobs.values()].some((b) => b.includes("own secret"))).toBe(false)
    db.close()
  })

  it("reads and sends only what changed the second time", async () => {
    const { home, db } = workspace()
    await backup({ api: s.api, token: "t", home, stateFile })
    const before = s.puts.length
    writeFileSync(path.join(home, "files/bots/b1/file-new"), "a new render")
    db.exec("INSERT INTO projects VALUES ('Halcyon')")
    const last = await backup({ api: s.api, token: "t", home, stateFile })
    // the new file, the database's new copy and the new manifest; the 5000-byte files are not sent again
    expect(s.puts.length - before).toBe(3)
    expect(last.files).toBe(6)
    db.close()
  })

  it("comes back on another computer the same, checked file by file, and becomes the work folder at the next start", async () => {
    const { home, db } = workspace()
    const last = await backup({ api: s.api, token: "t", home, stateFile })
    db.close()
    const newHome = path.join(mkdtempSync(path.join(os.tmpdir(), "raea-new-")), "local-cloud")
    mkdirSync(newHome, { recursive: true })
    writeFileSync(path.join(newHome, "fresh-install.txt"), "what the new computer had")
    const into = `${newHome}.restoring`
    const got = await restore({ api: s.api, token: "t", manifest: last.manifest, into })
    expect(got.files).toBe(5)
    expect(readFileSync(path.join(into, "files/bots/b1/file-aaaa")).equals(Buffer.alloc(5000, 7))).toBe(true)
    const back = new DatabaseSync(path.join(into, "account/a.sqlite"))
    expect(back.prepare("SELECT name FROM projects ORDER BY name").all().map((r) => r.name)).toEqual(["Alder", "Birch"])
    back.close()
    expect(existsSync(path.join(into, "key"))).toBe(false)
    // a second restore into a folder with things in it is refused
    await expect(restore({ api: s.api, token: "t", manifest: last.manifest, into })).rejects.toThrow(/empty folder/)

    // the swap, as the host makes it when it next starts
    const prefs = path.join(mkdtempSync(path.join(os.tmpdir(), "raea-prefs-")), "prefs.json")
    process.env.RAEA_APP_PREFS = prefs
    process.env.RAEA_LOCAL_HOME = newHome
    try {
      writeFileSync(prefs, JSON.stringify({ workRestoreNext: into }))
      const said: string[] = []
      restoreIfAsked((l) => said.push(l), process.env, 42)
      expect(existsSync(path.join(newHome, "files/bots/b1/file-aaaa"))).toBe(true)
      // what was there is kept beside it
      expect(readFileSync(path.join(`${newHome}.before-restore-42`, "fresh-install.txt"), "utf8")).toBe("what the new computer had")
      expect(existsSync(into)).toBe(false)
      expect(said.join()).toMatch(/restored backup/)
      // asked once: a second start changes nothing
      restoreIfAsked(() => {}, process.env, 43)
      expect(readdirSync(path.dirname(newHome)).sort()).toEqual(["local-cloud", "local-cloud.before-restore-42"])
    } finally {
      delete process.env.RAEA_APP_PREFS
      delete process.env.RAEA_LOCAL_HOME
    }
  })

  it("refuses a file that came back different, and a manifest that names a path outside the folder", async () => {
    const { home, db } = workspace()
    const last = await backup({ api: s.api, token: "t", home, stateFile })
    db.close()
    const m = JSON.parse(s.blobs.get(last.manifest)!.toString()) as { files: { path: string; sha256: string }[] }
    const victim = m.files.find((f) => f.path === "shown.json")!
    s.blobs.set(victim.sha256, Buffer.from("tampered"))
    await expect(restore({ api: s.api, token: "t", manifest: last.manifest, into: path.join(mkdtempSync(path.join(os.tmpdir(), "raea-r-")), "x") })).rejects.toThrow(/came back different/)
    const evil = Buffer.from(JSON.stringify({ v: 1, made_at: 1, name: "x", files: [{ path: "../../outside", size: 1, sha256: victim.sha256 }] }))
    s.blobs.set("e".repeat(64), evil)
    await expect(restore({ api: s.api, token: "t", manifest: "e".repeat(64), into: path.join(mkdtempSync(path.join(os.tmpdir(), "raea-r-")), "x") })).rejects.toThrow(/won't write/)
  })

  it("says so before reading anything when the plan has no storage, and still backs up against an API without the pointer", async () => {
    const { home, db } = workspace()
    const none = await stand({ allowance: 0 })
    await expect(backup({ api: none.api, token: "t", home, stateFile })).rejects.toThrow(/nowhere to back up to/)
    expect(none.puts.length).toBe(0)
    none.close()
    const old = await stand({ pointer: false })
    expect((await backup({ api: old.api, token: "t", home, stateFile })).listed).toBe(false)
    expect(await backups({ api: old.api, token: "t" })).toEqual([])
    old.close()
    db.close()
  })
})
