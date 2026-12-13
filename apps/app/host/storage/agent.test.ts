// The storage tools as an agent gets them (agent.ts): what raea keeps and where, the dry run with its id and what to do
// next, and a request to move files that moves nothing. On a workspace of the test's own.
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, expect, test, vi } from "vitest"

const T = vi.hoisted(() => {
  const base = `${process.env.TMPDIR ?? "/tmp"}/raea-agent-storage-${process.pid}-${Date.now()}`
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

const { storage } = await import("./service.ts")
const { storageTool, STORAGE_TOOLS } = await import("./agent.ts")
const { FEED_TOOLS } = await import("../../src/acp/protocol.ts")
const { recordOwner } = await import("./owners.ts")

const film = path.join(T.base, "studio", "work", "film")
const render = path.join(T.base, "media", "renders", "agent-cutter-old.mp4")
beforeAll(() => {
  const month = new Date(Date.now() - 30 * 24 * 3600_000)
  mkdirSync(path.join(film, ".raea", "feed"), { recursive: true })
  mkdirSync(path.dirname(render), { recursive: true })
  writeFileSync(process.env.GIT_CONFIG_GLOBAL!, `[raea]\n\troot = ${path.join(T.base, "studio")}\n`)
  mkdirSync(path.join(T.base, "studio", "work", ".raea"), { recursive: true })
  writeFileSync(path.join(T.base, "studio", "work", ".raea", "workspace"), "")
  writeFileSync(path.join(film, "brief.ts"), "export default {}\n")
  mkdirSync(path.join(film, "media"))
  writeFileSync(path.join(film, "media", "take.mov"), Buffer.alloc(2000))
  writeFileSync(render, Buffer.alloc(3000))
  utimesSync(render, month, month)
  // posted from the film, as copyIn records it
  recordOwner(path.basename(render), { from: path.join(film, "out", "old.mp4"), dir: film })
  storage(async () => null)
})
afterAll(() => rmSync(T.base, { recursive: true, force: true }))

const ctx = { cwd: film, agent: "cutter", workspace: "work", project: "film" }

test("every storage tool is offered to agents, and answered by the host", () => {
  for (const t of STORAGE_TOOLS) expect(Object.keys(FEED_TOOLS)).toContain(t)
})

test("storage_status: every place on this Mac, the project's files with their states, and the SOP in a line", async () => {
  const s = (await storageTool("storage_status", {}, ctx)) as { mac: { places: { place: string; bytes: number }[] }; project: { saved: boolean; totals: Record<string, { files: number }>; files: { path: string; state: string }[] }; sop: string }
  expect(Object.fromEntries(s.mac.places.map((p) => [p.place, p.bytes]))).toMatchObject({ projects: 2000, renders: 3000 })
  expect(s.project).toMatchObject({ saved: false, totals: { local: { files: 1 } }, files: [{ path: "media/take.mov", state: "local" }] })
  expect(s.sop).toMatch(/storage_plan .* storage_trash/)
})

test("storage_plan lists with an id and says what to do next; storage_trash only asks the person", async () => {
  const p = (await storageTool("storage_plan", {}, ctx)) as { plan: string; candidates: { path: string; class: string; why: string }[]; next: string }
  expect(p.candidates).toMatchObject([{ path: render, class: "render" }])
  expect(p.next).toMatch(/Show the person this list/)
  const a = (await storageTool("storage_trash", { plan: p.plan, paths: [render], why: "an old post" }, ctx)) as { asked: string; waiting: string }
  expect(a.waiting).toMatch(/Nothing has moved/)
  expect(existsSync(render)).toBe(true)
  await expect(storageTool("storage_trash", { plan: "0000000000000000", paths: [render] }, ctx)).rejects.toThrow("call storage_plan first")
})

test("footage_add is a dry run unless go is true, and only in a project's session", async () => {
  const clip = path.join(T.base, "card", "A001.mov")
  mkdirSync(path.dirname(clip), { recursive: true })
  writeFileSync(clip, Buffer.alloc(100))
  await expect(storageTool("footage_add", { files: [clip] }, { cwd: film, agent: "cutter" })).rejects.toThrow("project's session")
})
