import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { migrateV2, readWorkspaceFile, topOf, workspaceId } from "./migrate"
import { localCloud } from "./run"

// v2's workspaces into the Mac's raea cloud (migrate.ts): the pure parts, then a small v2 tree moved whole
test("v2's workspace file, trees and ids", () => {
  const f = readWorkspaceFile('[workspace]\n\tid = ws_1\n\tname = Freelance\n[project "a"]\n\tpath = projects/a\n\tmark = {\\"hue\\":4}\n[project "b"]\n\tpath = projects/b\n\tparent = a\n')
  expect(f.ws).toEqual({ id: "ws_1", name: "Freelance" })
  expect(f.projects).toEqual([{ name: "a", keys: { path: "projects/a", mark: '{"hue":4}' } }, { name: "b", keys: { path: "projects/b", parent: "a" } }])
  expect([...topOf([{ name: "a" }, { name: "b", parent: "a" }, { name: "c", parent: "b" }, { name: "x", parent: "y" }, { name: "y", parent: "x" }])]).toEqual([["a", "a"], ["b", "a"], ["c", "a"], ["x", "y"], ["y", "x"]])
  expect(workspaceId("Raea", new Set(["default"]))).toBe("raea")
  expect(workspaceId("Default", new Set(["default"]))).toBe("default-v2")
  expect(workspaceId("raea", new Set(["raea"]))).toBe("raea-2")
})

const built = path.join(import.meta.dirname, "out", "worker.mjs")
test.skipIf(!existsSync(built))("a v2 workspace moved: its projects flattened onto a board, its feed's files delivered, its chats as history, run twice", async () => {
  const t = mkdtempSync(path.join(tmpdir(), "raea-migrate-"))
  const root = path.join(t, "root"), home = path.join(t, "home"), media = path.join(home, "feed", "media")
  const put = (f: string, s: string) => (mkdirSync(path.dirname(f), { recursive: true }), writeFileSync(f, s))
  put(path.join(root, "studio/.raea/workspace"), '[workspace]\n\tid = ws_s\n\tname = Studio\n[project "launch"]\n\tpath = projects/launch\n\tid = pj_1\n[project "teaser"]\n\tpath = projects/teaser\n\tid = pj_2\n\tparent = launch\n[project "promo"]\n\tpath = projects/promo\n\tid = pj_3\n\tclient = Acme\n[project "gone"]\n\tpath = projects/gone\n')
  put(path.join(root, "studio/projects/launch/brief.ts"), 'export default brief({\n  title: "The launch film",\n})\n')
  put(path.join(media, "renders/cut-v1.mp4"), "not really a video")
  put(path.join(root, "studio/projects/launch/.raea/feed/i-1.json"), JSON.stringify({ id: "i-1", type: "watch", title: "Cut v1", when: "2026-11-01T10:00:00Z", media: [{ library: "l-renders", path: "renders/cut-v1.mp4", storage: "local" }] }))
  put(path.join(root, "studio/projects/launch/.raea/feed/s-1.json"), JSON.stringify({ id: "s-1", type: "session", title: "raea-1", when: "2026-11-02T10:00:00Z", said: "Rendered the cut.", outside: { harness: "Claude Code" } }))
  put(path.join(root, "studio/projects/teaser/assets/logo.png"), "png")
  // a lone folder naming its client (Shane 11-24: raea cloud's tags): filed under it, with its board
  put(path.join(root, "studio/projects/promo/brief.ts"), 'export default brief({\n  title: "Promo",\n})\n')
  put(path.join(home, "sessions/c-out-1234abcd-launch.jsonl"), '{"say":"hi"}\n')
  put(path.join(home, "fingerprints/me/fingerprint.json"), "{}")
  const worker = await import(built)
  const c = await localCloud({ dir: path.join(t, "cloud"), worker, origin: "http://127.0.0.1:9" })
  try {
    const r = await migrateV2({ cloud: c, root, raeaHome: home })
    expect(r).toMatchObject({ workspaces: 1, projects: 3, files: 3 })
    expect(r.skipped).toEqual(["Studio/gone: its folder isn't here"])
    const call = async (p: string, ws = "studio") => (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { headers: { "x-raea-workspace": ws } }))).json()) as any
    expect((await call("/v1/workspaces", "default")).data.map((w: { id: string; name: string }) => [w.id, w.name])).toEqual([["default", expect.any(String)], ["studio", "Studio"]])
    const projects = (await call("/v1/projects")).data as any[]
    expect(projects.map((p) => p.title).sort()).toEqual(["Promo", "The launch film", "teaser"])
    const launch = projects.find((p) => p.title === "The launch film")
    const teaser = projects.find((p) => p.title === "teaser")
    expect(launch.client).toBeTruthy()
    expect(teaser.client).toBe(launch.client)
    const promo = projects.find((p) => p.title === "Promo")
    expect((await call("/v1/clients")).data.find((x: { id: string }) => x.id === promo.client)?.name).toBe("Acme")
    expect((await call("/v1/boards")).data.map((b: any) => [b.name, b.tags.clients]).sort()).toEqual([["Acme", [promo.client]], ["The launch film", [launch.client]]])
    expect(launch.events.map((e: any) => e.text).join("\n")).toContain("Chat with Claude Code: raea-1. Rendered the cut.")
    expect(teaser.events.map((e: any) => e.text).join("\n")).toContain("Was inside The launch film in the raea app")
    const delivered = (await call(`/v1/library?project=${launch.id}`)).data as any[]
    expect(delivered.map((i) => i.name)).toContain("Cut v1 cut-v1.mp4")
    expect((await call("/v1/references/boards")).data.map((b: any) => b.name)).toEqual(["me"])
    // again: nothing made twice
    expect(await migrateV2({ cloud: c, root, raeaHome: home })).toMatchObject({ workspaces: 1, projects: 0, files: 0 })
    expect((await call("/v1/projects")).data).toHaveLength(3)
  } finally {
    c.close()
  }
}, 60_000)
