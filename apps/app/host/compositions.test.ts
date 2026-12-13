import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, expect, test } from "vitest"
import { compositionsIn, projectRoot } from "./compositions"

const made: string[] = []
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

test("a source's project is the nearest folder with .raea/project", () => {
  const root = mkdtempSync(path.join(tmpdir(), "proot-"))
  made.push(root)
  mkdirSync(path.join(root, ".raea"))
  writeFileSync(path.join(root, ".raea", "project"), "")
  mkdirSync(path.join(root, "parts"))
  expect(projectRoot(path.join(root, "parts"))).toBe(root)
  expect(projectRoot(root)).toBe(root)
  expect(projectRoot("parts")).toBeNull()
  const loose = mkdtempSync(path.join(tmpdir(), "loose-"))
  made.push(loose)
  expect(projectRoot(loose)).toBeNull()
})

/** A project folder with these files, and a raea that answers `project scan` with `scan` (or none). */
function folder(files: Record<string, string>, scan?: object): string {
  const root = mkdtempSync(path.join(tmpdir(), "pj8-"))
  made.push(root)
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
    writeFileSync(path.join(root, f), text)
  }
  const bin = path.join(root, ".raea", "raea-stub")
  mkdirSync(path.dirname(bin), { recursive: true })
  writeFileSync(bin, scan ? `#!/bin/sh\ncat <<'J'\n${JSON.stringify(scan)}\nJ\n` : "#!/bin/sh\necho 'raea project has no scan' >&2\nexit 2\n")
  chmodSync(bin, 0o755)
  process.env.RAEA_BIN = bin
  return root
}
afterEach(() => delete process.env.RAEA_BIN)

const lint = (file: string, rule: string, says: string) => ({ file, line: 1, rule, level: "warn", says, fix: "the fix", fixable: false })

test("raea's scan decides which file is a composition, and its lint goes beside the row (PJ8)", () => {
  const files = {
    "promo.tsx": "registerRoot(() => <Composition id=\"promo\" />)\n",
    // a default export that's only a part: the old reading called it a composition
    "kit.tsx": "export default function Kit() { return null }\n",
    "loose.tsx": "export const Loose = () => null\n",
  }
  const dir = folder(files, {
    dir: "",
    project: true,
    compositions: [{ id: "promo", file: "promo.tsx", line: 1, how: "registered", component: "Promo", width: 1080, height: 1920, fps: 30, frames: 90 }],
    components: [],
    lint: [lint("loose.tsx", "orphan", "isn't a composition, and no composition imports it"), lint(".raea/project", "format", "isn't in this raea's format"), { ...lint("promo.tsx", "computed", "x"), level: "info" }],
  })
  const read = compositionsIn(dir)
  expect(read.compositions.map((c) => c.id)).toEqual(["promo"])
  const promo = read.compositions[0]
  expect([promo.size, promo.fps, promo.seconds]).toEqual([[1080, 1920], 30, 3])
  expect(promo.lint.map((l) => l.rule)).toEqual(["computed"])
  expect(read.components.map((c) => c.path).sort()).toEqual(["kit.tsx", "loose.tsx"])
  expect(read.components.find((c) => c.path === "loose.tsx")?.lint.map((l) => l.rule)).toEqual(["orphan"])
  expect(read.lint.map((l) => l.rule)).toEqual(["format"])
})

test("a file that registers its root is a composition though the scan reads none in it (compositions a helper makes)", () => {
  const files = {
    "promo.tsx": "registerRoot(() => <Composition id=\"promo\" />)\n",
    "shots/d.tsx": "const SHOTS = []\nexport { SHOTS }\nregisterRoot(() => <>{shotComps(SHOTS)}</>)\n",
    "loose.tsx": "export const Loose = () => null\n",
  }
  const dir = folder(files, {
    dir: "",
    project: true,
    compositions: [{ id: "promo", file: "promo.tsx", line: 1, how: "registered", component: "Promo", width: 1080, height: 1920, fps: 30, frames: 90 }],
    components: [],
    lint: [lint("shots/d.tsx", "orphan", "isn't a composition, and no composition imports it")],
  })
  const read = compositionsIn(dir)
  expect(read.compositions.map((c) => c.id).sort()).toEqual(["promo", "shots/d"])
  expect(read.components.map((c) => c.path)).toEqual(["loose.tsx"])
})

test("a component used only inside other components knows which: a kit's glow is seen through its line", () => {
  const files = {
    "test.tsx": 'import { Line } from "./kit/line"\nregisterRoot(() => <Composition id="test" />)\n',
    "kit/line.tsx": 'import { Glow } from "./glow"\nexport const Line = () => <Glow />\n',
    "kit/look.tsx": 'import { Glow } from "./glow"\nimport { Line } from "./line"\nexport const Look = () => null\n',
    "kit/glow.tsx": "export const Glow = () => null\n",
  }
  const dir = folder(files, {
    dir: "",
    project: true,
    compositions: [{ id: "test", file: "test.tsx", line: 2, how: "registered", component: "Test" }],
    components: [],
    lint: [],
  })
  const by = Object.fromEntries(compositionsIn(dir).components.map((c) => [c.id, c]))
  expect([by["kit/glow"].usedBy, by["kit/glow"].within.sort()]).toEqual([[], ["kit/line", "kit/look"]])
  expect([by["kit/line"].usedBy, by["kit/line"].within]).toEqual([["test"], ["kit/look"]])
})

test("with a raea that can't scan, a default export is a composition as before", () => {
  const dir = folder({ "piece.tsx": "export default function Piece() { return null }\n", "lib.tsx": "export const Lib = 1\n" })
  const read = compositionsIn(dir)
  expect(read.compositions.map((c) => c.id)).toEqual(["piece"])
  expect(read.components.map((c) => c.path)).toEqual(["lib.tsx"])
  expect(read.lint).toEqual([])
})

test("a raea that answers with findings (DR3), v1 or v2, gives the page the same lint", async () => {
  const { lintOf } = await import("./registry")
  const { findingsOf } = await import("./finding")
  const lint = (f: object) => lintOf(findingsOf([f])[0])
  expect(lint({ check: "orphan", level: "warn", about: [{ name: "loose.tsx", key: "loose.tsx:1" }], says: "isn't a composition", fix: "import it" })).toEqual({ file: "loose.tsx", line: 1, rule: "orphan", level: "warn", says: "isn't a composition", fix: "import it", fixable: false })
  expect(lint({ check: "component-home", level: "warn", about: [{ name: "card.tsx", key: "card.tsx:3" }], says: "outside components/", fix: "raea doctor --fix does it: move it" }).fixable).toBe(true)
  expect(lint({ check: "not-a-project", level: "note", about: [{ name: "." }], says: "not in a project" })).toMatchObject({ file: "", line: 0, level: "info", fix: "" })
  // raea's findings v2 (raea engine/core/facts finding.rs): the same lint
  const v2 = { id: "orphan#000001", source: "orphan", severity: "warn", where: { file: null, goal: null, frames: null, seconds: null, about: [{ name: "loose.tsx", key: "loose.tsx:1" }] }, what: "isn't a composition", fix: "import it", evidence: { measure: null, by: "raea project scan" } }
  expect(lint(v2)).toEqual({ file: "loose.tsx", line: 1, rule: "orphan", level: "warn", says: "isn't a composition", fix: "import it", fixable: false })
  // and through the scan itself
  const dir = folder({ "loose.tsx": "export const X = 1\n" }, { dir: ".", project: true, compositions: [], components: [{ file: "loose.tsx", usedBy: [] }], findings: [v2] })
  const read = compositionsIn(dir)
  expect([...read.lint, ...read.components.flatMap((c) => c.lint)].map((l) => [l.rule, l.says])).toEqual([["orphan", "isn't a composition"]])
})

test("a preview wrapper left by an app that stopped goes when the project is read; one being opened stays", () => {
  const dir = folder({ "promo.tsx": "registerRoot(() => <Composition id=\"promo\" />)\n", "stage/nacho.tsx": "export const Nacho = () => null\n" })
  const old = path.join(dir, "stage", ".raea-view-nacho-1280x720.still.tsx")
  const fresh = path.join(dir, "stage", ".raea-view-nacho-1920x1080.tsx")
  const mine = path.join(dir, "stage", ".raea-notes.tsx")
  for (const f of [old, fresh, mine]) writeFileSync(f, "// raea's preview of nacho.tsx: made by the app, safe to delete\n")
  const hourAgo = new Date(Date.now() - 3_600_000)
  utimesSync(old, hourAgo, hourAgo)
  utimesSync(mine, hourAgo, hourAgo)
  compositionsIn(dir)
  expect([existsSync(old), existsSync(fresh), existsSync(mine)]).toEqual([false, true, true])
})
