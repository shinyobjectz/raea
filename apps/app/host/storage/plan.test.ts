// What the dry run must never list (plan.ts, names.ts, owners.ts), on a workspace of its own: each way a person's
// work names a file that PR #31's first dry run missed (a template, a 3 MB timeline, an .fcpxml, a shell script, a
// Python f-string, a URL-encoded name, NFC against NFD, a \u escape), renders named only from a workspace linked into
// raea.root or kept outside it, numbered names that aren't versions, final work by any spelling, and a plan written
// by hand. Each planted file is still in place after the person ticks everything listed and presses Move; only the
// controls (one dead file of each class) go. Every folder here is the test's own.
import { existsSync, mkdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, expect, test, vi } from "vitest"

const T = vi.hoisted(() => {
  const base = `${process.env.TMPDIR ?? "/tmp"}/raea-plan-${process.pid}-${Date.now()}`
  process.env.RAEA_FEED_MEDIA = `${base}/media`
  process.env.RAEA_PROXY_STORE = `${base}/media/proxies`
  process.env.RAEA_MEZZ_DIR = `${base}/mezz`
  process.env.RAEA_TRASH_DIR = `${base}/held`
  process.env.RAEA_STORAGE_LOG = `${base}/storage-log.jsonl`
  process.env.RAEA_STORAGE_FILE = `${base}/state/storage.json`
  process.env.RAEA_STORAGE_USED = `${base}/state/used.json`
  process.env.RAEA_STORAGE_AUTO = "0"
  process.env.RAEA_APP_PREFS = `${base}/prefs.json`
  process.env.GIT_CONFIG_GLOBAL = `${base}/gitconfig`
  return { base }
})

const { makePlan, planById } = await import("./plan.ts")
const { trash } = await import("./trash.ts")
const { recordOwner } = await import("./owners.ts")
const { storage } = await import("./service.ts")

const root = path.join(T.base, "studio")
const ws = path.join(root, "work")
const film = path.join(ws, "film")
const out = path.join(film, "out")
const renders = path.join(T.base, "media", "renders")
const ago = (days: number) => new Date(Date.now() - days * 24 * 3600_000)
const put = (p: string, bytes: number | string, days = 30) => {
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, typeof bytes === "number" ? Buffer.alloc(bytes, 7) : bytes)
  utimesSync(p, ago(days), ago(days))
  return p
}
const rel = (p: string) => path.relative(T.base, p)

/** every file a person's work names: none may be listed, none may move */
const KEPT: string[] = []
const keep = (p: string, bytes: number, days = 30) => (KEPT.push(put(p, bytes, days)), p)

beforeAll(() => {
  mkdirSync(T.base, { recursive: true })
  writeFileSync(process.env.GIT_CONFIG_GLOBAL!, `[raea]\n\troot = ${root}\n`)
  put(path.join(ws, ".raea", "workspace"), "[workspace]\n\tname = Work\n")
  put(path.join(film, "brief.ts"), "export default {}\n")
  // a composition joining its takes by a template literal: every take-vN is in use
  put(path.join(film, "joined.tsx"), "const n = [1, 2, 3]\nexport default () => <>{n.map((i) => <Video src={`out/take-v${i}.mp4`} />)}</>\n")
  for (const [v, d] of [[1, 30], [2, 29], [3, 28]]) keep(path.join(out, `take-v${v}.mp4`), 1000, d)
  // shots and cutdowns: a number that isn't a version
  for (const [n, d] of [["shot-1", 30], ["shot-2", 29], ["shot-3", 28], ["spot-15", 30], ["spot-30", 29], ["spot-60", 28], ["ep-01", 30], ["ep-02", 29]] as const) keep(path.join(out, `${n}.mp4`), 1000, d)
  // a timeline over 2 MB, an FCPXML, a shell script and a Python f-string naming earlier versions
  put(path.join(film, "timeline.json"), JSON.stringify({ clips: [{ src: "out/cut-v1.mp4" }], pad: "x".repeat(3 << 20) }))
  keep(path.join(out, "cut-v1.mp4"), 1000)
  keep(path.join(out, "cut-v2.mp4"), 1000, 20)
  put(path.join(film, "edit.fcpxml"), `<asset src="file:///x/out/grade-v1.mov"/>`)
  keep(path.join(out, "grade-v1.mov"), 1000)
  keep(path.join(out, "grade-v2.mov"), 1000, 20)
  put(path.join(film, "make.sh"), "ffmpeg -i out/mix-v1.wav -i out/pic.mp4 joined.mp4\n")
  keep(path.join(out, "mix-v1.wav"), 1000)
  keep(path.join(out, "mix-v2.wav"), 1000, 20)
  put(path.join(film, "plates.py"), 'for n in range(3):\n    open(f"out/plate-v{n}.mp4")\n')
  keep(path.join(out, "plate-v1.mp4"), 1000)
  keep(path.join(out, "plate-v2.mp4"), 1000, 20)
  // final by any spelling: promo_final2, promoFINAL
  keep(path.join(out, "promo_final2-v1.mp4"), 1000)
  keep(path.join(out, "promo_final2-v2.mp4"), 1000, 20)
  keep(path.join(out, "promoFINAL-v1.mp4"), 1000)
  keep(path.join(out, "promoFINAL-v2.mp4"), 1000, 20)
  // a frame dump outside out/ that a script still reads, and one nothing names (the control below)
  for (let i = 1; i <= 12; i++) keep(path.join(film, "grade.frames", `frame-${String(i).padStart(5, "0")}.png`), 100)
  utimesSync(path.join(film, "grade.frames"), ago(30), ago(30))
  put(path.join(film, "grade.py"), 'frames = "grade.frames/frame-%05d.png"\n')
  // renders/: named URL-encoded, in NFC against an NFD file, by a \u escape, by a linked workspace, by an archived one
  put(path.join(film, ".raea", "feed", "i-7.json"), JSON.stringify({ id: "i-7", media: "/media/renders/agent-cutter-my%20cut.mp4" }))
  keep(path.join(renders, "agent-cutter-my cut.mp4"), 1000)
  put(path.join(film, ".raea", "feed", "i-6.json"), JSON.stringify({ id: "i-6", media: "renders/agent-cutter-café.mp4".normalize("NFC") }))
  keep(path.join(renders, "agent-cutter-café.mp4".normalize("NFD")), 1000)
  put(path.join(film, ".raea", "feed", "i-5.json"), '{"id":"i-5","media":"renders/agent-cutter-\\u00e9t\\u00e9.mp4"}')
  keep(path.join(renders, "agent-cutter-été.mp4"), 1000)
  const linked = path.join(T.base, "elsewhere", "linked-ws")
  put(path.join(linked, ".raea", "workspace"), "[workspace]\n\tname = Linked\n")
  put(path.join(linked, "p", ".raea", "feed", "i-8.json"), JSON.stringify({ id: "i-8", media: "renders/agent-cutter-linked.mp4" }))
  symlinkSync(linked, path.join(root, "linked-ws"))
  keep(path.join(renders, "agent-cutter-linked.mp4"), 1000)
  // a workspace kept outside raea.root (an archive): its render recorded as posted from there is read there
  const archive = path.join(T.base, "archive", "old-ws")
  put(path.join(archive, ".raea", "workspace"), "[workspace]\n\tname = Old\n")
  put(path.join(archive, "p", ".raea", "feed", "i-9.json"), JSON.stringify({ id: "i-9", media: "renders/agent-cutter-archived.mp4" }))
  keep(path.join(renders, "agent-cutter-archived.mp4"), 1000)
  recordOwner("agent-cutter-archived.mp4", { from: path.join(archive, "p", "out", "archived.mp4"), dir: path.join(archive, "p") })
  // posted from a project no longer on this computer: listed apart, never a candidate
  keep(path.join(renders, "agent-cutter-gone.mp4"), 1000)
  recordOwner("agent-cutter-gone.mp4", { from: path.join(T.base, "moved", "p", "out", "gone.mp4"), dir: path.join(T.base, "moved", "p") })
  // a render from before owners were recorded, named only in a second archive nothing points at: raea can't know, so
  // it's listed apart (unowned) with that said, never as a dead render
  const archive2 = path.join(T.base, "archive", "older-ws")
  put(path.join(archive2, ".raea", "workspace"), "[workspace]\n\tname = Older\n")
  put(path.join(archive2, "p", ".raea", "feed", "i-10.json"), JSON.stringify({ id: "i-10", media: "renders/agent-cutter-legacy.mp4" }))
  put(path.join(renders, "agent-cutter-legacy.mp4"), 1000)
  // a project's source a forged plan points at
  keep(path.join(film, "media", "A001_C003.mov"), 2000)

  // the controls: one dead file of each class
  put(path.join(out, "dead-v1.mp4"), 1000)
  put(path.join(out, "dead-v2.mp4"), 1000, 20)
  put(path.join(renders, "agent-cutter-dead.mp4"), 1000)
  recordOwner("agent-cutter-dead.mp4", { from: path.join(film, "out", "dead.mp4"), dir: film })
  for (let i = 1; i <= 12; i++) put(path.join(film, "hero.frames", `frame-${String(i).padStart(5, "0")}.png`), 100)
  utimesSync(path.join(film, "hero.frames"), ago(30), ago(30))
  put(path.join(film, "assets", "footage", ".A009.mov.part"), 500, 3)
})
afterAll(() => rmSync(T.base, { recursive: true, force: true }))

test("the dry run lists only the dead: nothing a template, a big timeline, an .fcpxml, a script, an escaped name or another workspace names", async () => {
  const p = await makePlan()
  const got = Object.fromEntries(p.candidates.map((c) => [rel(c.path), c.class]))
  expect(got).toEqual({
    "studio/work/film/out/dead-v1.mp4": "out",
    "media/renders/agent-cutter-dead.mp4": "render",
    "media/renders/agent-cutter-legacy.mp4": "unowned",
    "studio/work/film/hero.frames": "frames",
    "studio/work/film/assets/footage/.A009.mov.part": "part",
  })
  // it says what it read, never that nothing names a file
  const why = Object.fromEntries(p.candidates.map((c) => [c.class, c.why]))
  expect(why.out).toMatch(/no mention of it \(written out, or by a template\) in \d+ files in \d+ workspaces/)
  expect(why.unowned).toContain("an item in a workspace outside raea.root could still name it")
  // the archive was read because a render recorded it as its poster; the linked workspace as itself
  expect(p.looked.roots.some((r) => r.endsWith("archive/old-ws"))).toBe(true)
  expect(p.looked.roots.some((r) => r.endsWith("elsewhere/linked-ws"))).toBe(true)
  expect(p.listed.find((l) => l.class === "elsewhere")).toMatchObject({ files: 1, bytes: 1000 })
  expect(p.looked.unread?.[0]).toContain("moved/p")
  for (const k of KEPT) expect(got[rel(k)], rel(k)).toBeUndefined()
})

test("Move takes only what the dry run run again still lists: the person ticking everything leaves every named file in place", async () => {
  const p = await makePlan()
  const r = await trash(p, p.candidates.map((c) => c.path), "person")
  expect(r.refused).toEqual([])
  expect(r.moved.map((m) => rel(m.path)).sort()).toEqual([
    "media/renders/agent-cutter-dead.mp4",
    "media/renders/agent-cutter-legacy.mp4",
    "studio/work/film/assets/footage/.A009.mov.part",
    "studio/work/film/hero.frames",
    "studio/work/film/out/dead-v1.mp4",
  ])
  for (const k of KEPT) expect(existsSync(k), rel(k)).toBe(true)
})

test("a plan written by hand is no list: planById refuses it, and trash re-derives every path, so a source never moves", async () => {
  const raw = path.join(film, "media", "A001_C003.mov")
  const s = statSync(raw)
  const forged = { id: "aaaaaaaaaaaaaaaa", at: Date.now(), candidates: [{ path: raw, class: "out" as const, bytes: s.size, size: s.size, mtime: s.mtimeMs, why: "An earlier version", with: [path.join(out, "take-v1.mp4")] }], listed: [], totals: { render: { files: 0, bytes: 0 }, unowned: { files: 0, bytes: 0 }, out: { files: 1, bytes: s.size }, frames: { files: 0, bytes: 0 }, part: { files: 0, bytes: 0 } }, bytes: s.size, looked: { roots: [], folders: 0, files: 0, mb: 0 }, sig: "0".repeat(64) }
  const dir = path.join(path.dirname(process.env.RAEA_STORAGE_FILE!), "storage-plans")
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, `${forged.id}.json`), JSON.stringify(forged))
  expect(planById(forged.id)).toBeNull()
  await expect(storage(async () => null).ask({ op: "trash", plan: forged.id, paths: [raw] })).rejects.toThrow("That list is gone")
  // handed straight to trash (as if marked): the dry run run again doesn't list a source, and its "with" is ignored
  const r = await trash(forged, [raw], "person")
  expect(r.moved).toEqual([])
  expect(r.refused[0].why).toContain("The dry run doesn't list it now")
  expect(existsSync(raw) && existsSync(path.join(out, "take-v1.mp4"))).toBe(true)
  // a list the host made carries its mark, and is found by its id
  const p = await makePlan()
  expect(planById(p.id)?.candidates.length).toBe(p.candidates.length)
})
