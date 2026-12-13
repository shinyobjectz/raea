import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, expect, test } from "vitest"

// 0.1.4 review: renders from every project went into one folder keyed by the file's name, so project B's launch.tsx
// replaced A's launch.mp4, A's Compositions page then called B's video A's render and hid Render, and A's discard of a
// sitting was refused. A render goes into its project's own folder, by the id in its .raea/project.

const root = mkdtempSync(path.join(tmpdir(), "raea-renders-"))
process.env.RAEA_FEED_MEDIA = path.join(root, "media")
process.env.RAEA_APP_PREFS = path.join(root, "prefs.json")
// a raea that renders a file naming the composition it drew, measures it, and has no scan (the folder is read)
const bin = path.join(root, "raea-stub")
writeFileSync(
  bin,
  `#!/bin/bash
case "$1" in
  render)
    [ "$2" = --help ] && { echo "usage: raea render FILE -o OUT [--manifest M]" >&2; exit 2; }
    tsx="$2"; shift 2
    while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; --manifest) man="$2"; shift 2;; *) shift;; esac; done
    echo "drawn from $tsx" > "$out"
    [ -n "$man" ] && echo '{"width":1920,"height":1080,"fps":30,"frames":[]}' > "$man"
    exit 0;;
  ffprobe) echo 1.5;;
  *) echo "no $1 here" >&2; exit 2;;
esac
`,
)
chmodSync(bin, 0o755)
process.env.RAEA_BIN = bin
afterAll(() => rmSync(root, { recursive: true, force: true }))

const { render } = await import("./make.ts")
const { compositionsIn } = await import("./compositions.ts")
const { discardSitting } = await import("./edit.ts")
const { MEDIA, projectIdOf, renderFolders, rendersOf } = await import("./paths.ts")

/** a raea project folder with its id, and a launch film in it */
function project(name: string, id: string) {
  const dir = path.join(root, "Studio", "internal", "projects", name)
  mkdirSync(path.join(dir, ".raea"), { recursive: true })
  writeFileSync(path.join(dir, ".raea", "project"), `[project]\n\tid = ${id}\n\tname = ${name}\n`)
  writeFileSync(path.join(dir, "launch.tsx"), `registerRoot(() => <Composition id="launch" />)\n`)
  return dir
}

test("two projects' launch.tsx render to two files, and each project's Compositions page sees only its own", async () => {
  const a = project("alpha", "pj_0000aaaa")
  const b = project("beta", "pj_0000bbbb")
  expect(projectIdOf(path.join(a, "launch.tsx"))).toBe("pj_0000aaaa")
  // B renders first: A has no render, and its page still offers Render
  const made = await render(path.join(b, "launch.tsx"))
  expect(made.media).toBe("renders/pj_0000bbbb/launch.mp4")
  expect(made.file).toBe(path.join(MEDIA, "renders", "pj_0000bbbb", "launch.mp4"))
  expect(compositionsIn(a).compositions[0].versions[0].render).toBeUndefined()
  expect(compositionsIn(b).compositions[0].versions[0].render?.media).toBe("renders/pj_0000bbbb/launch.mp4")
  // A renders: B's stays B's
  expect((await render(path.join(a, "launch.tsx"))).media).toBe("renders/pj_0000aaaa/launch.mp4")
  expect(readFileSync(path.join(MEDIA, "renders/pj_0000bbbb/launch.mp4"), "utf8")).toContain(path.join(b, "launch.tsx"))
  expect(readFileSync(path.join(MEDIA, "renders/pj_0000aaaa/launch.mp4"), "utf8")).toContain(path.join(a, "launch.tsx"))
  expect(compositionsIn(a).compositions[0]).toMatchObject({ size: [1920, 1080], fps: 30 })
  // every project's folder is a place renders are (the fingerprint's count of renders)
  expect(renderFolders().sort()).toEqual([path.join(MEDIA, "renders"), path.join(MEDIA, "renders/pj_0000aaaa"), path.join(MEDIA, "renders/pj_0000bbbb")])
})

test("a sitting in one project is discarded although another project rendered a file of the same name", async () => {
  const a = project("gamma", "pj_0000cccc")
  const b = project("delta", "pj_0000dddd")
  for (const d of [a, b]) writeFileSync(path.join(d, "launch-v2.tsx"), `registerRoot(() => <Composition id="launch" />)\n`)
  await render(path.join(b, "launch-v2.tsx"))
  expect(discardSitting(path.join(a, "launch.tsx"), path.join(a, "launch-v2.tsx"))).toEqual({ removed: path.join(a, "launch-v2.tsx") })
  expect(existsSync(path.join(a, "launch-v2.tsx"))).toBe(false)
  // its own render keeps it, as before
  expect(() => discardSitting(path.join(b, "launch.tsx"), path.join(b, "launch-v2.tsx"))).toThrow(/has been rendered/)
})

test("a composition outside every project, or a project whose id isn't one, renders where renders always went", async () => {
  const loose = path.join(root, "loose")
  mkdirSync(loose, { recursive: true })
  writeFileSync(path.join(loose, "spot.tsx"), "export default () => null\n")
  expect(rendersOf(path.join(loose, "spot.tsx"))).toBe("renders")
  expect((await render(path.join(loose, "spot.tsx"))).media).toBe("renders/spot.mp4")
  const odd = project("odd", "../../escape")
  expect(rendersOf(path.join(odd, "launch.tsx"))).toBe("renders")
  // a render made before renders were kept by project still counts as the composition's
  writeFileSync(path.join(MEDIA, "renders", "teaser.mp4"), "made by 0.1.3")
  const old = project("epsilon", "pj_0000eeee")
  writeFileSync(path.join(old, "teaser.tsx"), `registerRoot(() => <Composition id="teaser" />)\n`)
  expect(compositionsIn(old).compositions.find((c) => c.id === "teaser")?.versions[0].render?.media).toBe("renders/teaser.mp4")
})
