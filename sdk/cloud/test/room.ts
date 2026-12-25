// The agent VM's volume kept from filling (server/room.ts): over ROOM_HIGH used, the videos and stills prechecks of the
// threads idle longest go, a day's idle first, until it's under ROOM_LOW; a thread worked in lately keeps everything,
// and nothing but videos and prechecks goes. 12-08, round 79: raea-agent VM-4 full of delivered cuts, client D's render ENOSPC.
// Run: node test/room.ts (prints ok, or FAIL and exits 1)
import { existsSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { lastWorked, makeRoom } from "../server/room.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
const H = 3600_000
const now = Date.now()
const root = mkdtempSync(path.join(tmpdir(), "room-"))
const files: string[] = []
/** a thread last worked `ago` ms before now: an edit, a plan, two cuts of `mb` "MB" (1 byte a MB here), a precheck */
const thread = (name: string, ago: number, mb: number) => {
  const d = path.join(root, name)
  for (const s of ["out/cuts", ".raea-precheck", ".raea-cloud", ".git/logs"]) mkdirSync(path.join(d, s), { recursive: true })
  const put = (p: string, n: number) => (writeFileSync(path.join(d, p), "x".repeat(n)), files.push(path.join(d, p)))
  put("edit.tsx", 1)
  put("out/cuts/a.mp4", mb)
  put("out/cuts/a.render.json", 1)
  put("out/cuts/b.mp4", mb)
  put(".raea-precheck/s.json", 1)
  put(".git/index", 1)
  put(".git/logs/HEAD", 1)
  const t = new Date(now - ago)
  for (const p of ["edit.tsx", "out/cuts/a.mp4", "out/cuts/a.render.json", "out/cuts/b.mp4", "out/cuts", "out", ".git/index", ".git/logs/HEAD", ".git/logs", ".git", ".raea-precheck", "."]) utimesSync(path.join(d, p), t, t)
  // refreshed in every thread: not work
  writeFileSync(path.join(d, ".raea-cloud", "originals.json"), "{}")
  return d
}
const old = thread("resp_old", 50 * H, 30)
const day = thread("resp_day", 26 * H, 20)
const hours = thread("resp_hours", 3 * H, 20)
const live = thread("resp_live", 0.1 * H, 20)

if (Math.abs(lastWorked(old) - (now - 50 * H)) > 2000) fail(`lastWorked reads .raea-cloud's refresh: ${now - lastWorked(old)} ms ago`)

// a volume of 200 "MB" with 10 held by everything else: used = (10 + the files left) / 200
const used = () => (10 + files.filter(existsSync).reduce((a, f) => a + statSync(f).size, 0)) / 200
const before = used()
if (before <= 0.75) fail(`the test volume starts at ${before}`)
const r = makeRoom(root, used, now)
// 1.05 used: old's 61 (0.75) and day's 41 (0.54 < 0.6) go, a day idle; the thread idle 3 hours and the live one keep theirs
if (existsSync(path.join(old, "out/cuts/a.mp4")) || existsSync(path.join(old, ".raea-precheck"))) fail("the oldest thread kept its videos")
if (existsSync(path.join(day, "out/cuts/b.mp4"))) fail("a day-idle thread kept its videos")
if (!existsSync(path.join(hours, "out/cuts/a.mp4"))) fail("a thread idle 3 hours lost its videos while day-idle ones were enough")
if (!existsSync(path.join(live, "out/cuts/a.mp4")) || !existsSync(path.join(live, ".raea-precheck"))) fail("a thread worked in lately lost its videos")
for (const d of [old, day, hours]) for (const f of ["edit.tsx", "out/cuts/a.render.json", ".git/index"]) if (!existsSync(path.join(d, f))) fail(`${path.basename(d)} lost ${f}`)
if (r.used > 0.6) fail(`still ${r.used} used`)
console.log(`ok room made on a full volume: ${r.threads} idle threads' videos went, ${before.toFixed(2)} -> ${r.used.toFixed(2)} used, the live thread kept`)

// under the line: nothing goes
const r2 = makeRoom(root, () => 0.5, now)
if (r2.threads !== 0) fail("room made on a volume under the line")
console.log("ok nothing goes from a volume under the line")

// a day-idle thread isn't enough: the 2-hour tier goes too, never the live one
const more = thread("resp_more", 4 * H, 60)
const r3 = makeRoom(root, used, now)
if (existsSync(path.join(more, "out/cuts/a.mp4"))) fail("a 4-hour idle thread kept its videos with the volume still over the line")
if (!existsSync(path.join(live, "out/cuts/a.mp4"))) fail("the live thread lost its videos")
console.log(`ok threads idle 2 hours go when day-idle ones aren't enough: ${r3.threads} went, ${r3.used.toFixed(2)} used`)
