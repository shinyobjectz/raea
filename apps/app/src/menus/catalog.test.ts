// The inventory stays the truth: each surface named once, each action once in it; every built surface's menu is in
// the source, every menu in the source is in the inventory, and a caller can't give an action its surface doesn't list.
import { describe, expect, it } from "vitest"
import { GROUPS, SURFACES } from "./catalog"
import { copyFold, rowsOf } from "./ObjectMenu"

// every component's source, as text (Vite reads them), but the menus' own
const files = import.meta.glob(["../**/*.tsx", "!../menus/**", "!../**/*.test.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>
const source = Object.values(files).join("\n")
// <ObjectMenu surface="x" …, <MenuButton surface="x" … and <PointMenu surface="x" …
const used = new Set([...source.matchAll(/<(?:ObjectMenu|MenuButton|PointMenu)\b[^>]*?\bsurface="([a-z-]+)"/g)].map((m) => m[1]))

describe("the context menus' inventory", () => {
  it("names each surface once, each action once in its surface, each in a known group, with what it does", () => {
    const ids = SURFACES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of SURFACES) {
      const acts = s.actions.map((x) => x.id)
      expect(new Set(acts).size, s.id).toBe(acts.length)
      for (const x of s.actions) {
        expect(GROUPS, `${s.id}.${x.id}`).toContain(x.group)
        expect(x.does.length, `${s.id}.${x.id}`).toBeGreaterThan(3)
      }
      expect(s.what && s.where && s.when, s.id).toBeTruthy()
    }
  })

  it("has every built surface's menu in the source, and no menu in the source that isn't in it", () => {
    const built = SURFACES.filter((s) => s.status === "built").map((s) => s.id)
    expect(built.filter((id) => !used.has(id))).toEqual([])
    expect([...used].filter((id) => !SURFACES.some((s) => s.id === id))).toEqual([])
    // a planned surface wired already should say so
    expect(SURFACES.filter((s) => s.status === "planned" && used.has(s.id)).map((s) => s.id)).toEqual([])
  })

  it("orders a menu's rows by group, then as the inventory lists them, leaving out what isn't given", () => {
    const run = () => {}
    const rows = rowsOf("feed-item", { explain: { run }, open: { run }, pin: { run }, hide: false, "copy-id": { run } })
    expect(rows.map((g) => g.map((r) => r.spec.id))).toEqual([["open"], ["copy-id"], ["pin"], ["explain"]])
    expect(() => rowsOf("feed-item", { delete: { run } })).toThrow(/no action delete/)
    expect(() => rowsOf("nothing", {})).toThrow(/no surface nothing/)
  })

  it("folds more than one copy row into one Copy submenu, the reference first; one row, or a picture's, stays a row", () => {
    const run = () => {}
    const copies = (surface: string, acts: Record<string, { run: () => void }>) => rowsOf(surface, acts).find((g) => g[0].spec.group === "copy")!
    const fold = copyFold("feed-item", copies("feed-item", { "copy-title": { run }, "copy-id": { run }, "copy-ref": { run } }))
    expect(fold?.map((f) => f.label)).toEqual(["Reference", "Title", "ID"])
    expect(copyFold("plugin", copies("plugin", { "copy-name": { run } }))).toBeNull()
    expect(copyFold("media", copies("media", { "copy-media": { run }, "copy-address": { run } }))).toBeNull()
  })

  it("has no project rows that only open Edit project (Runs on, Fingerprint: Shane 11-15, \"they do the same thing\")", () => {
    const ids = SURFACES.find((s) => s.id === "project")!.actions.map((a) => a.id)
    expect(ids).toContain("edit")
    expect(ids).not.toContain("runs-on")
    expect(ids).not.toContain("fingerprint")
  })
})
