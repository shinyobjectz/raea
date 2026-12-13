// raea's SOP for old video (docs/storage.md) on a workspace of its own: the storage picture by place (usage.ts), the
// dry run (plan.ts), the move to raea's holding folder with each file checked again (trash.ts), Put back, and an
// agent's list waiting for the person's yes (service.ts ask). Nothing here touches a real folder: raea.root, the feed's
// media, the proxy store, the mezz cache and the holding folder are all under this test's own temp folder.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, expect, test, vi } from "vitest"

const T = vi.hoisted(() => {
  // no trailing slash: a TMPDIR ending in / made the paths here "T//raea-sop", which the code under test normalizes
  const base = `${(process.env.TMPDIR ?? "/tmp").replace(/\/+$/, "")}/raea-sop-${process.pid}-${Date.now()}`
  // read when the host's modules load: the feed's media (renders/), and the rest read on each call
  process.env.RAEA_FEED_MEDIA = `${base}/media`
  process.env.RAEA_PROXY_STORE = `${base}/media/proxies`
  process.env.RAEA_MEZZ_DIR = `${base}/mezz`
  process.env.RAEA_TRASH_DIR = `${base}/held`
  process.env.RAEA_LOCAL_CLOUD = `${base}/local-cloud`
  process.env.RAEA_CLOUD_MEDIA = `${base}/cloud-media`
  process.env.RAEA_STORAGE_LOG = `${base}/storage-log.jsonl`
  process.env.RAEA_STORAGE_FILE = `${base}/state/storage.json`
  process.env.RAEA_STORAGE_USED = `${base}/state/used.json`
  process.env.RAEA_STORAGE_AUTO = "0"
  process.env.RAEA_APP_PREFS = `${base}/prefs.json`
  process.env.GIT_CONFIG_GLOBAL = `${base}/gitconfig`
  return { base }
})

const { makePlan } = await import("./plan.ts")
const { trash, restore, readLog } = await import("./trash.ts")
const { usage } = await import("./usage.ts")
const { storage } = await import("./service.ts")
const { recordOwner } = await import("./owners.ts")

const root = path.join(T.base, "studio")
const ws = path.join(root, "work")
const film = path.join(ws, "film")
const renders = path.join(T.base, "media", "renders")
const MONTH = new Date(Date.now() - 30 * 24 * 3600_000)
const old = (p: string) => utimesSync(p, MONTH, MONTH)
const put = (p: string, bytes: number | string, age = true) => {
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, typeof bytes === "number" ? Buffer.alloc(bytes, 7) : bytes)
  if (age) old(p)
  return p
}

beforeAll(() => {
  mkdirSync(T.base, { recursive: true })
  writeFileSync(process.env.GIT_CONFIG_GLOBAL!, `[raea]\n\troot = ${root}\n`)
  put(path.join(ws, ".raea", "workspace"), "[workspace]\n\tname = Work\n")
  put(path.join(film, "brief.ts"), "export default {}\n")
  // the composition names its take and one shot it reuses
  put(path.join(film, "cut.tsx"), `export default () => <><Video src="media/hero.mp4" /><Video src="../out/shot a.mp4" /></>\n`)
  put(path.join(film, "media", "hero.mp4"), 4000)
  // out/: an earlier version nothing names, its newer version, the reused shot (a space in its name), final work
  put(path.join(film, "out", "promo-v1.mp4"), 3000)
  put(path.join(film, "out", "promo-v2.mp4"), 3100)
  utimesSync(path.join(film, "out", "promo-v2.mp4"), new Date(Date.now() - 20 * 24 * 3600_000), new Date(Date.now() - 20 * 24 * 3600_000))
  put(path.join(film, "out", "shot a.mp4"), 2000)
  put(path.join(film, "out", "shot a-v0.mp4"), 1000)
  put(path.join(film, "out", "final-v1.mp4"), 900)
  put(path.join(film, "out", "final-v2.mp4"), 950)
  // a frame dump and a half-written file a render left
  for (let i = 1; i <= 12; i++) put(path.join(film, "out", "look.frames", `frame-${String(i).padStart(5, "0")}.png`), 100)
  old(path.join(film, "out", "look.frames"))
  put(path.join(film, "out", ".promo-v3.part.mp4"), 500)
  // the feed: one item names its post's render and the file it was posted from
  put(path.join(film, ".raea", "feed", "i-1.json"), JSON.stringify({ id: "i-1", type: "watch", media: [{ path: "renders/agent-cutter-promo-2.mp4" }], file: path.join(film, "out", "promo-v2.mp4") }))
  // renders/: a post no item names any more (with its manifest), the named one, one rendered today, a draft
  put(path.join(renders, "agent-cutter-promo.mp4"), 5000)
  put(path.join(renders, "agent-cutter-promo.render.json"), "{}")
  put(path.join(renders, "agent-cutter-promo-2.mp4"), 5000)
  // each post records the project it came from (acp/hub.ts copyIn), so the dry run knows that workspace was read
  for (const n of ["agent-cutter-promo.mp4", "agent-cutter-promo-2.mp4"]) recordOwner(n, { from: path.join(film, "out", "promo.mp4"), dir: film })
  put(path.join(renders, "today.mp4"), 700, false)
  put(path.join(renders, "drafts", "abc.mp4"), 300)
  put(path.join(T.base, "mezz", "0123.mov"), 6000)
  // this computer's own raea cloud (v3: where a local workspace's files are) and a cloud video fetched to play
  put(path.join(T.base, "local-cloud", "files", "bots", "b1", "file-0001"), 8000)
  put(path.join(T.base, "local-cloud", "account", "ws.sqlite"), 250)
  put(path.join(T.base, "cloud-media", "abcd.mp4"), 1200)
})
afterAll(() => rmSync(T.base, { recursive: true, force: true }))

test("the storage picture counts every place raea keeps files, Free and unsaved projects too", async () => {
  const u = await usage(true)
  const at = Object.fromEntries(u.places.map((p) => [p.id, p]))
  // media in the projects' folders: the take, out/'s files and frames (the feed's records are raea's, not counted)
  expect(at.projects.bytes).toBe(4000 + 3000 + 3100 + 2000 + 1000 + 900 + 950 + 12 * 100 + 500)
  expect(at.renders).toMatchObject({ bytes: 5000 + 2 + 5000 + 700, files: 4 })
  expect(at.drafts).toMatchObject({ bytes: 300, files: 1 })
  expect(at.mezz).toMatchObject({ bytes: 6000, files: 1 })
  expect(at.local).toMatchObject({ bytes: 8250, files: 2 })
  expect(at.cloud).toMatchObject({ bytes: 1200, files: 1 })
  expect(u.total).toBe(u.places.reduce((n, p) => n + p.bytes, 0))
})

test("the dry run lists only what nothing names, never a source, final work, the newest version or anything recent", async () => {
  const before = readdirSync(path.join(film, "out")).sort()
  const p = await makePlan()
  const got = Object.fromEntries(p.candidates.map((c) => [path.relative(T.base, c.path), c.class]))
  expect(got).toEqual({
    "media/renders/agent-cutter-promo.mp4": "render",
    "studio/work/film/out/promo-v1.mp4": "out",
    "studio/work/film/out/look.frames": "frames",
    "studio/work/film/out/.promo-v3.part.mp4": "part",
  })
  // the render's manifest goes with it, and is counted with it
  expect(p.candidates.find((c) => c.class === "render")).toMatchObject({ bytes: 5002, with: [path.join(renders, "agent-cutter-promo.render.json")] })
  expect(p.totals.frames).toEqual({ files: 1, bytes: 1200 })
  expect(p.looked.folders).toBe(1)
  // no listed path is named anywhere in the workspace's text
  const text = execFileSync("grep", ["-rh", "--include=*.json", "--include=*.tsx", "--include=*.ts", "", ws], { encoding: "utf8" })
  for (const c of p.candidates) expect(text.includes(path.basename(c.path)), path.basename(c.path)).toBe(false)
  // a dry run moves nothing
  expect(readdirSync(path.join(film, "out")).sort()).toEqual(before)
})

test("moving re-checks each file: one changed since the list or named since stays; the rest go to the holding folder, never unlinked, and come back byte for byte", async () => {
  const p = await makePlan()
  const promo = path.join(film, "out", "promo-v1.mp4")
  const frames = path.join(film, "out", "look.frames")
  const part = path.join(film, "out", ".promo-v3.part.mp4")
  const render = path.join(renders, "agent-cutter-promo.mp4")
  // after the list: promo-v1 is rendered again, and a new item names the old render
  writeFileSync(promo, Buffer.alloc(3333, 1))
  put(path.join(film, ".raea", "feed", "i-2.json"), JSON.stringify({ id: "i-2", media: [{ path: "renders/agent-cutter-promo.mp4" }] }), false)
  const ino = statSync(part).ino
  const r = await trash(p, [promo, frames, part, render, "/etc/hosts"], "person")
  expect(Object.fromEntries(r.refused.map((x) => [path.basename(x.path), x.why]))).toEqual({
    "promo-v1.mp4": "It changed since the list was made.",
    "agent-cutter-promo.mp4": "Something names it now (an item, a note or a source).",
    hosts: "It isn't in that list.",
  })
  expect(r.moved.map((m) => path.basename(m.path)).sort()).toEqual([".promo-v3.part.mp4", "look.frames"])
  expect(existsSync(part) || existsSync(frames)).toBe(false)
  // the same file (its inode) in raea's holding folder: renamed, never copied and unlinked
  const held = r.moved.find((m) => m.path === part)!.to
  expect(held.startsWith(process.env.RAEA_TRASH_DIR!)).toBe(true)
  expect(statSync(held).ino).toBe(ino)
  expect(readLog().filter((l) => l.op === "trash").map((l) => l.by)).toEqual(["person", "person"])
  // Put back
  const back = restore([part, frames])
  expect(back.restored.sort()).toEqual([part, frames].sort())
  expect(readFileSync(part).equals(Buffer.alloc(500, 7))).toBe(true)
  expect(readdirSync(frames)).toHaveLength(12)
})

test("an agent's list moves nothing: it waits for the person, whose press moves it as the agent's, confirmed", async () => {
  const s = storage(async () => null)
  const p = (await s.ask({ op: "plan" })) as Awaited<ReturnType<typeof makePlan>>
  const part = path.join(film, "out", ".promo-v3.part.mp4")
  await expect(s.ask({ op: "ask", plan: p.id, paths: ["/etc/hosts"], agent: "cutter" })).rejects.toThrow("Not in that list")
  const a = (await s.ask({ op: "ask", plan: p.id, paths: [part], agent: "cutter", why: "old renders" })) as { asked: string; files: number }
  expect(a.files).toBe(1)
  expect(existsSync(part)).toBe(true)
  const st = (await s.ask({ op: "status" })) as { asks: { id: string; agent: string; paths: string[] }[] }
  expect(st.asks).toMatchObject([{ id: a.asked, agent: "cutter", paths: [part] }])
  const r = (await s.ask({ op: "trash", plan: p.id, paths: [part], ask: a.asked })) as { moved: unknown[] }
  expect(r.moved).toHaveLength(1)
  expect(readLog().at(-1)).toMatchObject({ op: "trash", path: part, by: "agent cutter, confirmed by the person" })
  expect(((await s.ask({ op: "status" })) as { asks: unknown[] }).asks).toEqual([])
  // and back
  expect(((await s.ask({ op: "restore", paths: [part] })) as { restored: string[] }).restored).toEqual([part])
})
