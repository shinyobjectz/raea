// The renders running now, as raea writes them while they run (raea runtime/encode/src/progress.rs), for the chat's
// meter (the developer, 11-16).
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { rendersIn, rendersNow } from "./renderProgress.ts"

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "raea-renders-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const write = (name: string, r: Record<string, unknown>) => writeFileSync(path.join(dir, name), JSON.stringify(r))
const film = (pid: number, out: string, cwd: string, started: number) => ({ pid, out, cwd, frames: 708, done: 312, started, updated: started + 1000 })

describe("the renders running now", () => {
  it("each one raea says is running, oldest first; one whose process is gone is passed over and taken away", () => {
    write("11-0.json", film(11, "/w/ides/out/forum.mp4", "/w/ides", 2000))
    write("12-0.json", film(12, "/w/ides/out/senate.mp4", "/w/ides", 1000))
    write("13-0.json", film(13, "/w/pong/out/rally.mp4", "/w/pong", 500))
    // half written, and not one at all
    writeFileSync(path.join(dir, "14-0.json.part"), "{")
    write("notes.json", { hello: true })
    const got = rendersNow(dir, (pid) => pid !== 13)
    expect(got.map((r) => [r.pid, r.out, r.done, r.frames])).toEqual([
      [12, "/w/ides/out/senate.mp4", 312, 708],
      [11, "/w/ides/out/forum.mp4", 312, 708],
    ])
    expect(readdirSync(dir).sort()).toEqual(["11-0.json", "12-0.json", "14-0.json.part", "notes.json"])
  })
  it("a project's: run in its folder or writing into it, not another's with a name that starts the same", () => {
    const all = [film(1, "/w/ides/out/a.mp4", "/w/ides", 1), film(2, "/w/ides/out/b.mp4", "/tmp", 2), film(3, "/w/ides-2/c.mp4", "/w/ides-2", 3), film(4, "/elsewhere/d.mp4", "/w/ides/scenes", 4)]
    expect(rendersIn("/w/ides", all).map((r) => r.pid)).toEqual([1, 2, 4])
  })
  it("none when raea has never rendered here", () => {
    expect(rendersNow(path.join(dir, "none"))).toEqual([])
    mkdirSync(path.join(dir, "empty"))
    expect(rendersNow(path.join(dir, "empty"))).toEqual([])
  })
})
