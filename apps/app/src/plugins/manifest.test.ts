import { expect, test } from "vitest"
import { allowedHost, readManifest } from "./manifest"

const pkg = (raea: unknown, extra: Record<string, unknown> = {}) => ({ name: "@you/raea-grain", version: "1.2.0", description: "Grain", raea, ...extra })

test("a package with a raea key is a plugin: its contributions, permissions and hosts", () => {
  const r = readManifest(pkg({ title: "Film grain", app: { contributes: [{ point: "tool", id: "measure", title: "Measure", entry: "./app/Measure.tsx", on: ["look"] }], permissions: ["items:read", "items:read"], network: ["api.example.com", "*.cdn.example.com"] }, engine: { imports: ["@you/raea-grain"] } }))
  expect(r.ok && r.manifest).toMatchObject({ name: "@you/raea-grain", version: "1.2.0", title: "Film grain", permissions: ["items:read"], network: ["api.example.com", "*.cdn.example.com"], imports: ["@you/raea-grain"], contributes: [{ point: "tool", id: "measure", on: ["look"] }] })
})

test("a package without one isn't, and every problem is named", () => {
  expect(readManifest({ name: "left-pad" })).toEqual({ ok: false, errors: ['left-pad isn\'t a raea plugin: its package.json has no "raea" key'] })
  const r = readManifest(pkg({ app: { contributes: [{ point: "window", id: "X", title: "", entry: "../steal.tsx" }, { point: "panel", id: "a", title: "A", entry: "a.tsx" }, { point: "panel", id: "a", title: "B", entry: "b.tsx" }], permissions: ["keys:read"], network: ["http://x.com"] } }))
  expect(r.ok).toBe(false)
  const errors = r.ok ? [] : r.errors
  for (const want of ["point is one of", "id is lowercase", "title is what", "entry is a .tsx inside", "id a is used twice", "keys:read isn't one", "http://x.com isn't a host"]) expect(errors.join("\n")).toContain(want)
})

test("hosts: exact, or a wildcard's subdomains and its own", () => {
  expect(allowedHost("api.example.com", ["api.example.com"])).toBe(true)
  expect(allowedHost("evil.com", ["api.example.com"])).toBe(false)
  expect(allowedHost("a.cdn.example.com", ["*.cdn.example.com"])).toBe(true)
  expect(allowedHost("cdn.example.com", ["*.cdn.example.com"])).toBe(true)
  expect(allowedHost("xcdn.example.com", ["*.cdn.example.com"])).toBe(false)
})

test("a tool can run on the picture: its icon, key and hint are checked", () => {
  const ok = readManifest(pkg({ app: { contributes: [{ point: "tool", id: "measure", title: "Measure", entry: "./app/Measure.tsx", on: ["model"], runs: "stage", icon: "ruler", key: "m", hint: "Click two points" }], permissions: ["composer:write"] } }))
  expect(ok.ok && ok.manifest.contributes[0]).toMatchObject({ runs: "stage", icon: "ruler", key: "m", hint: "Click two points" })
  expect(ok.ok && ok.manifest.permissions).toEqual(["composer:write"])
  const bad = readManifest(pkg({ app: { contributes: [{ point: "tool", id: "a", title: "A", entry: "a.tsx", runs: "window", icon: "rocket", key: "c" }, { point: "panel", id: "b", title: "B", entry: "b.tsx", key: "q" }] } }))
  const errors = bad.ok ? "" : bad.errors.join("\n")
  for (const want of ['runs is "stage" or "panel"', "icon is one of", "key is one lowercase letter", "runs, icon and key are a tool's"]) expect(errors).toContain(want)
})

test("a lane on the timeline: its icon and hint are kept, a tool's runs, key and on are refused", () => {
  const ok = readManifest(pkg({ app: { contributes: [{ point: "lane", id: "beats", title: "Beats", entry: "./app/Beats.tsx", icon: "target", hint: "the loud hits" }] } }))
  expect(ok.ok && ok.manifest.contributes[0]).toMatchObject({ point: "lane", icon: "target", hint: "the loud hits" })
  const bad = readManifest(pkg({ app: { contributes: [{ point: "lane", id: "beats", title: "Beats", entry: "./app/Beats.tsx", key: "b", on: ["watch"] }] } }))
  expect(bad.ok ? "" : bad.errors.join("\n")).toContain("a lane takes an icon and a hint")
})

test("a plugin's timeline additions are kept as written for the page to check", () => {
  const ok = readManifest(pkg({ app: { timeline: { eases: { snap: [0.9, 0, 0.1, 1] }, transitions: [{ kind: "Glitch", title: "Glitch" }] } } }))
  expect(ok.ok && ok.manifest.timeline).toEqual({ eases: { snap: [0.9, 0, 0.1, 1] }, transitions: [{ kind: "Glitch", title: "Glitch" }] })
  const bad = readManifest(pkg({ app: { timeline: ["snap"] } }))
  expect(bad.ok ? "" : bad.errors.join("\n")).toContain("raea.app.timeline is an object")
})

test("a plugin can ship avatar collections: .json files inside it, data the app checks, never run (docs/avatars.md)", () => {
  const pkg = (avatars: unknown) => ({ name: "@you/faces", version: "1.0.0", raea: { app: { avatars } } })
  const ok = readManifest(pkg(["./avatars/robots.json"]))
  expect(ok.ok && ok.manifest.avatars).toEqual(["./avatars/robots.json"])
  const bad = readManifest(pkg(["../outside.json", "/abs.json", "faces.js"]))
  expect(bad.ok ? [] : bad.errors).toEqual([0, 1, 2].map((i) => `raea.app.avatars[${i}] is a .json inside the package (an avatar collection)`))
  const none = readManifest(pkg(undefined))
  expect(none.ok && none.manifest.avatars).toBeUndefined()
})
