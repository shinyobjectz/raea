import { expect, test } from "vitest"
import robots from "../../docs/avatars/robots.json?raw"
import sun from "../../docs/avatars/sun.json?raw"
import { OBJECTS, OBJECTS_FILE, collect, jsonSchema, readCollection, resolve, setCollections, type AvatarFile } from "@/avatars"

// docs/avatars.md: one format for every collection, raea's own included, checked before anything's drawn.

const mac = { kind: "mac" as const, file: "/x/robots.json" }
const example = (name: "robots" | "sun") => JSON.parse({ robots, sun }[name]) as Record<string, unknown>

test("raea's objects are a collection file like anyone's, read back as the built-in collection, its materials its tones", () => {
  const r = readCollection(JSON.parse(JSON.stringify(OBJECTS_FILE)), { kind: "raea" })
  expect(r.problems).toEqual([])
  expect(r.collection?.avatars.map((a) => a.id)).toEqual(["orb", "block", "pill", "donut", "drop"])
  expect(r.collection?.avatars).toEqual(OBJECTS.avatars)
  expect(r.collection?.tones.map((t) => t.id)).toEqual(["chrome", "glass", "brushed", "clay", "iridescent", "ceramic", "rubber", "gold", "obsidian", "jade", "copper", "candy", "velvet", "pearl", "marble", "wood"])
})

test("the docs' examples, one of each type, read with no problems", () => {
  for (const name of ["robots", "sun"] as const) {
    const r = readCollection(example(name), mac)
    expect(r.problems, name).toEqual([])
    expect(r.collection?.avatars.length, name).toBeGreaterThan(0)
  }
})

test("a file with mistakes says where and what, and its good avatars are still drawn", () => {
  const f = example("robots")
  const [bolt, puff] = f.avatars as Record<string, unknown>[]
  const r = readCollection({ ...f, avatars: [bolt, { ...puff, head: "<script>" }, { ...bolt }] }, mac)
  expect(r.collection?.avatars.map((a) => a.id)).toEqual(["bolt"])
  expect(r.problems).toEqual(["avatars[1] (puff).head: is SVG path data (M, L, C, Q, A, Z and numbers)", "avatars[2] (bolt): id bolt is used twice"])
})

test("a file that isn't a collection, an unknown type, or raea's own name is refused in words", () => {
  expect(readCollection({ format: 2 }, mac).problems[0]).toMatch(/^format: /)
  expect(readCollection({ ...example("robots"), type: "voxel" }, mac).problems).toEqual(['type: "voxel" isn\'t a type this raea draws (object, head, svg); it may need a newer raea'])
  expect(readCollection({ ...example("robots"), id: "raea/animals" }, mac).problems[0]).toMatch(/raea's own/)
  expect(readCollection({ ...example("robots"), id: "Robots" }, mac).problems[0]).toMatch(/^id: is "owner\/name"/)
})

test("a second collection with an id already taken is a problem, not a replacement; a look whose collection has gone draws raea's orb", () => {
  const robots: AvatarFile = { source: mac, json: example("robots") }
  const again: AvatarFile = { source: { kind: "workspace", file: "/w/avatars/robots.json" }, json: example("robots") }
  const broken: AvatarFile = { source: { kind: "plugin", plugin: "@you/faces", file: "/p/a.json" }, error: "a.json isn't JSON: Unexpected token" }
  const { collections, problems } = collect([robots, again, broken])
  setCollections(collections, problems)
  expect(resolve({ collection: "examples/robots", avatar: "puff", tone: "mint" })).toMatchObject({ avatar: { id: "puff" }, tone: { id: "mint" }, missing: false })
  expect(resolve({ collection: "you/gone", avatar: "x", tone: "rose" })).toMatchObject({ collection: { id: "raea/objects" }, avatar: { id: "orb" }, tone: { id: "rubber" }, missing: true })
  // a look of raea's animals (before 11-14) is the object it maps to, drawn as it is, not missing
  expect(resolve({ collection: "raea/animals", avatar: "owl", tone: "butter" })).toMatchObject({ collection: { id: "raea/objects" }, avatar: { id: "donut" }, tone: { id: "gold" }, missing: false })
  setCollections([], [])
})

test("docs/avatars.schema.json is the format as JSON Schema (vitest -u writes it)", async () => {
  await expect(`${JSON.stringify(jsonSchema(), null, 2)}\n`).toMatchFileSnapshot("../../docs/avatars.schema.json")
})
