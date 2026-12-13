import { describe, expect, it } from "vitest"
import { applyMarks, applyTitles, fromDisk, goneFrom, leftDisk, type Listed } from "./disk"
import type { Feed, Project, Workspace } from "./types"

const have = (projects: Project[] = [], workspaces: Workspace[] = [], feeds: Feed[] = []) => ({ projects, feeds, workspaces, libraries: ["l-stock"] })

describe("the workspaces and projects on this Mac, merged into the page (projects.feature PJ7)", () => {
  const disk: Listed[] = [
    { id: "ws_5e6f7a8b", name: "Internal", projects: [{ id: "p-reel", title: "p-reel" }, { id: "nostalgia", title: "Latchkey" }] },
    { id: "ws_1a2b3c4d", name: "Raea", projects: [{ id: "v0-1-launch", title: "v0.1 launch" }] },
    { id: "ws_c1", name: "cj", projects: [] },
  ]

  it("adds each project it has no channel of, in its workspace, titled by its brief, with an All feed", () => {
    const out = fromDisk(disk, have([{ id: "p-reel", name: "raea reel", libraries: [] }]))
    expect(out.projects).toEqual([
      { id: "nostalgia", name: "Latchkey", libraries: ["l-stock"] },
      { id: "v0-1-launch", name: "v0.1 launch", libraries: ["l-stock"], workspace: "ws_1a2b3c4d" },
    ])
    expect(out.feeds).toEqual([
      { id: "f-nostalgia", project: "nostalgia", name: "All" },
      { id: "f-v0-1-launch", project: "v0-1-launch", name: "All" },
    ])
  })

  it("adds the workspaces it knows by no name, empty ones too; the default one and ones made here are matched by folder", () => {
    const made: Workspace = { id: "w-raea", name: "raea" }
    const out = fromDisk(disk, have([], [made]))
    expect(out.workspaces).toEqual([{ id: "ws_c1", name: "cj" }])
    expect(out.projects.find((p) => p.id === "v0-1-launch")?.workspace).toBe("w-raea")
    expect(fromDisk(disk, have()).workspaces.map((w) => w.name)).toEqual(["Raea", "cj"])
  })

  it("never doubles a channel: a project id two workspaces share is the first's, and a taken feed id gets a number", () => {
    const twice: Listed[] = [
      { id: "ws_a", name: "A", projects: [{ id: "app", title: "App" }] },
      { id: "ws_b", name: "B", projects: [{ id: "app", title: "Other app" }] },
    ]
    const out = fromDisk(twice, have([], [], [{ id: "f-app", project: "p-x", name: "All" }]))
    expect(out.projects.map((p) => [p.id, p.name, p.workspace])).toEqual([["app", "App", "ws_a"]])
    expect(out.feeds[0].id).toBe("f-app-2")
  })
})

describe("a project gone from this Mac", () => {
  const ws: Workspace[] = [{ id: "ws_lab", name: "lab" }]
  const projects: Project[] = [
    { id: "shapes", name: "shapes", libraries: [], workspace: "ws_lab" },
    { id: "rings", name: "rings", libraries: [], workspace: "ws_lab" },
    { id: "p-ides", name: "The Ides of March", libraries: [] },
    { id: "away", name: "away", libraries: [], workspace: "ws_other" },
  ]
  const found = new Set(["shapes", "rings", "away"])
  it("leaves the panel when its workspace is listed without it", () => {
    const listed: Listed[] = [{ id: "ws_lab", name: "lab", projects: [{ id: "shapes", title: "shapes" }] }]
    expect(goneFrom(listed, found, projects, ws)).toEqual(["rings"])
  })
  it("stays when its workspace wasn't read, and a built-in one is never taken away", () => {
    expect(goneFrom([], found, projects, ws)).toEqual([])
    const listed: Listed[] = [{ id: "w-default", name: "Internal", projects: [] }]
    expect(goneFrom(listed, found, projects, ws)).toEqual([])
  })
})

describe("a workspace whose folder left raea.root (Shane 11-12: keep the one used)", () => {
  const listed = [{ id: "ws_r", name: "Raea", projects: [{ id: "stay", title: "Stay" }] }]
  it("leaves when it had a folder: found on disk, or with a channel", () => {
    const made = [{ id: "ws_r", name: "Raea" }, { id: "ws_c", name: "cj" }, { id: "w-sun", name: "Sunmelt" }, { id: "w-new", name: "Fresh" }]
    const projects = [{ id: "sun-ad", name: "Sun ad", libraries: [], workspace: "w-sun" }]
    expect(leftDisk(listed, made, projects).map((w) => w.id)).toEqual(["ws_c", "w-sun"])
  })
  it("keeps everything when nothing left", () => {
    expect(leftDisk(listed, [{ id: "ws_r", name: "Raea" }], [])).toEqual([])
  })
})

describe("a project's mark, kept in its workspace's file", () => {
  it("comes with a project new to the page, and onto one it has; one the file keeps none for keeps the page's", () => {
    const listed: Listed[] = [{ id: "ws_1a2b3c4d", name: "Raea", projects: [{ id: "games", title: "Games", mark: { hue: 2, emoji: "🎮" } }, { id: "stay", title: "Stay", mark: { hue: 6, emoji: "🌙" } }, { id: "fp", title: "Fingerprint" }] }]
    const page: Project[] = [
      { id: "stay", name: "Stay", libraries: [], workspace: "ws_1a2b3c4d" },
      { id: "fp", name: "Fingerprint", libraries: [], workspace: "ws_1a2b3c4d", mark: { hue: 1, emoji: "👆" } },
    ]
    const out = fromDisk(listed, have(page, [{ id: "ws_1a2b3c4d", name: "Raea" }]), "ws_1a2b3c4d")
    expect(out.projects.find((p) => p.id === "games")?.mark).toEqual({ hue: 2, emoji: "🎮" })
    expect(applyMarks(page, out.marks)).toBe(true)
    expect(page.map((p) => p.mark)).toEqual([{ hue: 6, emoji: "🌙" }, { hue: 1, emoji: "👆" }])
    expect(applyMarks(page, out.marks)).toBe(false)
  })
})

// Shane 11-16: "sometimes project renames dont stick"
describe("a project's name, kept in its brief.ts title", () => {
  const listed = (title: string): Listed[] => [{ id: "ws_r", name: "Raea", projects: [{ id: "summer", title }, { id: "bare", title: "bare" }] }]
  const page = (): Project[] => [
    { id: "summer", name: "Summer", libraries: [], workspace: "ws_r" },
    { id: "bare", name: "Made here", libraries: [], workspace: "ws_r" },
  ]
  const titles = (title: string) => fromDisk(listed(title), have(page(), [{ id: "ws_r", name: "Raea" }]), "ws_r").titles

  it("comes onto a project the page has; a brief with no title of its own (its folder's name) keeps the page's", () => {
    const p = page()
    expect(applyTitles(p, titles("Summer launch"), new Map())).toBe(true)
    expect(p.map((x) => x.name)).toEqual(["Summer launch", "Made here"])
    expect(applyTitles(p, titles("Summer launch"), new Map())).toBe(false)
  })

  it("never puts back the old name over a rename disk hasn't read back yet, and lets go once it has", () => {
    const p = page()
    p[0].name = "Summer launch"
    const renaming = new Map([["summer", "Summer launch"]])
    expect(applyTitles(p, titles("Summer"), renaming)).toBe(false)
    expect(p[0].name).toBe("Summer launch")
    expect(applyTitles(p, titles("Summer launch"), renaming)).toBe(false)
    expect(renaming.size).toBe(0)
    // later, renamed on another computer: it comes through
    expect(applyTitles(p, titles("Summer, final"), renaming)).toBe(true)
    expect(p[0].name).toBe("Summer, final")
  })
})
