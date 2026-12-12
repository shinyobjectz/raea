// raea check on a composition (world.ts): the world source's findings as `world.ID`, its --only, and a taste line's
// held loudness over the floor's default (docs/direction.feature DR4)
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { finding } from "raea/check"
import type { Answer } from "../src/source.ts"
import { heldOver, notesOf, worldFacts, worldOf } from "../src/world.ts"

// a source started now and read later (sourceAhead): asked at once, as run.ts starts it before the world source
const ahead = (run: (id: string, args: string[]) => Answer) => (id: string, args: string[]) => {
  const a = run(id, args)
  return () => a
}

const said = (calls: string[][]) => (id: string, args: string[]) => {
  calls.push([id, ...args])
  const f = { ...finding("n1.1", "error", "the rider leaves the frame", "note 1"), where: { file: null, goal: null, frames: [3, 9] as [number, number], seconds: null, about: [] } }
  return { report: { files: ["/p/edit.tsx"], findings: [f], waits: [{ check: "text-read", file: "/p/edit.tsx", says: "a render" }], renders: ["/p/out/edit.mp4"], asks: ["n1.1 notes/1/n1.ts: failing (1 finding)"] } }
}

describe("the world source in raea check", () => {
  test("its findings are world.ID on the composition, and its render is checked next", () => {
    const calls: string[][] = []
    const w = worldOf(["edit.tsx"], "/p", ["--no-render"], undefined, new Set(["floor"]), said(calls))
    expect(calls).toEqual([["world", "/p/edit.tsx", "--no-render"]])
    expect(w.findings.map((x) => [x.source, x.where.file, x.where.frames])).toEqual([["world.n1.1", "edit.tsx", [3, 9]]])
    expect(w.waits).toEqual([{ check: "world.text-read", file: "edit.tsx", says: "a render" }])
    expect([w.files, w.renders]).toEqual([["edit.tsx"], ["out/edit.mp4"]])
  })

  test("--only: a bare id or world.ID is the source's, a goal check's id runs none of it", () => {
    const calls: string[][] = []
    worldOf(["edit.tsx"], "/p", [], ["n1.1", "world.text-read", "floor"], new Set(["floor"]), said(calls))
    expect(calls[0].slice(-2)).toEqual(["--only", "n1.1,text-read"])
    expect(worldOf(["edit.tsx"], "/p", [], ["floor"], new Set(["floor"]), said(calls)).findings).toEqual([])
    expect(calls.length).toBe(1)
  })

  test("a refusal (no rule has the id) breaks the check", () => {
    expect(() => worldOf(["edit.tsx"], "/p", [], ["nope"], new Set(), () => ({ refused: "--only nope: no rule here has that id" }))).toThrow("no rule here")
  })

  test("a taste line's loudness or stillness on a render holds it, not the floor's default, found or passed", () => {
    const at = (source: string, file: string) => ({ ...finding(source, "error", source), where: { file, goal: null, frames: null, seconds: null, about: [] } })
    const xs = [at("floor.loudness", "out/a.mp4"), at("world.loudness", "out/a.mp4"), at("floor.loudness", "out/b.mp4"), at("floor.frozen", "out/a.mp4"), at("floor.frozen", "out/b.mp4")]
    // a.mp4's loudness held and found too loud; its stillness held and passed (still-max is the floor's frozen)
    const held = [{ rule: "loudness", file: "out/a.mp4" }, { rule: "frozen", file: "out/a.mp4" }]
    expect(heldOver(xs, held).map((x) => `${x.source} ${x.where.file}`)).toEqual(["world.loudness out/a.mp4", "floor.loudness out/b.mp4", "floor.frozen out/b.mp4"])
  })
  test("the source's held rules come back with each render from the project's root", () => {
    const w = worldOf(["edit.tsx"], "/p", [], undefined, new Set(), () => ({ report: { files: ["/p/edit.tsx"], findings: [], held: [{ rule: "frozen", file: "/p/out/edit.mp4" }] } }))
    expect(w.held).toEqual([{ rule: "frozen", file: "out/edit.mp4" }])
  })
})

describe("raea check EDIT.tsx --world", () => {
  const quiet = <T>(f: () => T): T => {
    const [log, err] = [console.log, console.error]
    console.log = console.error = () => {}
    try {
      return f()
    } finally {
      ;[console.log, console.error] = [log, err]
    }
  }
  test("the world source's --world, its flags handed on, a render's path made whole", () => {
    const calls: string[][] = []
    const run = (id: string, args: string[]) => {
      calls.push([id, ...args])
      return { report: { facts: { frame: 3, found: [] } }, lines: ["frame 3 (1080x1920 at 30 fps): 0 of 4 entities"] }
    }
    expect(quiet(() => worldFacts(["e.tsx", "--world", "--frames", "3", "--find", "{}", "--render", "out/a.mp4", "--json"], run))).toBe(0)
    expect(calls[0].slice(0, 2)).toEqual(["world", path.resolve("e.tsx")])
    expect(calls[0].slice(2)).toEqual(["--world", "--frames", "3", "--find", "{}", "--render", path.resolve("out/a.mp4")])
  })
  test("no composition, two, a check's flag, or the source refusing: exit 2, never a silent pass", () => {
    const ok = () => ({ report: { facts: {} }, lines: [] })
    expect(quiet(() => worldFacts(["--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "b.tsx", "--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.mp4", "--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "--world", "--at", "render"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "--world"], () => ({ refused: "a.tsx: no such file" })))).toBe(2)
  })
})

describe("the notes source in raea check", () => {
  const said = (calls: string[][]) => (id: string, args: string[]) => {
    calls.push([id, ...args])
    const f = { ...finding("n1.1", "error", "its check passes on the work as it stands, so it isn't measuring the ask", "note n1.1"), where: { file: "notes/1/n1.ts", goal: null, frames: null, seconds: null, about: [] } }
    return { report: { notes: true, files: ["edit.tsx"], findings: [f], waits: [], asks: ["n1.1 notes/1/n1.ts: refused", "1 note: 1 to check"] } }
  }
  // the source where there are no notes: it says so itself (apps/direction notes.rs), raea check never looks for them
  const none = (calls: string[][]) => (id: string, args: string[]) => {
    calls.push([id, ...args])
    return { report: { notes: false, says: "no notes in /p: `raea notes take` writes each one", files: [], findings: [], asks: [] } }
  }

  test("on a composition: asked of the source, whatever the project's root; its findings are notes.ID, its asks said", () => {
    const calls: string[][] = []
    const n = notesOf(["edit.tsx"], "/p", ["--no-render"], undefined, ahead(said(calls)))()
    expect(calls).toEqual([["notes", "/p/edit.tsx", "--no-render"]])
    expect(n.findings.map((x) => [x.source, x.severity, x.where.file])).toEqual([["notes.n1.1", "error", "notes/1/n1.ts"]])
    expect([n.files, n.asks.length]).toEqual([["edit.tsx"], 2])
  })

  test("where the source has no notes it is passed over; a story or an --only of other sources doesn't ask it", () => {
    const calls: string[][] = []
    const n = notesOf(["edit.tsx"], "/p", [], undefined, ahead(none(calls)))()
    expect([n.findings, n.files, n.asks]).toEqual([[], [], []])
    expect(calls).toEqual([["notes", "/p/edit.tsx"]])
    notesOf(["a.story.ts"], "/p", [], undefined, ahead(said(calls)))()
    notesOf(["edit.tsx"], "/p", [], ["world.text-read", "floor"], ahead(said(calls)))()
    notesOf([], "/p", [], undefined, ahead(said(calls)))()
    expect(calls.length).toBe(1)
  })

  test("--only notes runs it on the project with no file, notes.ID one ask; no notes then breaks the check, never passes silently", () => {
    const calls: string[][] = []
    notesOf([], "/p", [], ["notes"], ahead(said(calls)))()
    notesOf(["edit.tsx"], "/p", [], ["notes.n1.2", "floor"], ahead(said(calls)))()
    expect(calls).toEqual([["notes", "/p"], ["notes", "/p/edit.tsx", "--only", "n1.2"]])
    expect(() => notesOf([], "/p", [], ["notes"], ahead(none([])))()).toThrow("--only notes: no notes in /p")
    expect(() => notesOf(["edit.tsx"], "/p", [], ["notes.n1.2"], ahead(() => ({ refused: "--only n1.2: no ask here has that id" })))()).toThrow("no ask here")
  })
})
