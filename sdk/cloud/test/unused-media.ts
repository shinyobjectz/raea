// What a render leaves on the agent VM (server/media.ts unusedMedia): video and audio no source file names. 12-03: every
// The agency run's first render sent footage/originals/ (several GB) to the farm, a still included, and ran past its
// 5 minutes. Run: node test/unused-media.ts (prints ok, or FAIL and exits 1)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { excluded, FARM_EXCLUDES, unusedMedia } from "../server/media.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
const project = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), "raea-unused-"))
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
    writeFileSync(path.join(root, f), c)
  }
  return root
}
const same = (a: string[], b: string[], what: string) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) || fail(`${what}: ${JSON.stringify([...a].sort())}`)

// a cut on the light copies: the originals and the untouched takes stay; index.json (which lists every take) isn't source
const takes = {
  "footage/Angle1-Take1.mp4": "x", "footage/Angle1-Take2.mp4": "x", "footage/Angle2-Take1.mp4": "x",
  "footage/originals/Angle1-Take1.mov": "x", "footage/originals/Angle1-Take2.mov": "x", "footage/originals/Angle2-Take1.mov": "x",
  "footage/index.json": JSON.stringify(["Angle1-Take1.mp4", "Angle1-Take2.mp4", "Angle2-Take1.mp4"]),
  "media/music/bed.mp3": "x",
}
same(unusedMedia(project({ ...takes, "cut_a.tsx": `<Video src="footage/Angle1-Take1.mp4" /><Video src={"footage/" + "Angle1-Take2.mp4"} /><Audio src="media/music/bed.mp3" />` })),
  ["footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov"], "a cut on the light copies")

// the final render on the originals by id: originals/ named, the stem from data. The take's light copy goes too
// ("footage/" is in "footage/originals/"): a few MB, against the GB of originals that stay
same(unusedMedia(project({ ...takes, "cut_a.tsx": "const src = (id: string) => `footage/originals/${id}.mov`", "cuts.json": JSON.stringify({ shots: ["Angle1-Take1"] }) })),
  ["footage/Angle1-Take2.mp4", "footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov", "media/music/bed.mp3"], "the final render on the originals")

// nothing names any media: all of it is used, as before, but footage/originals/ (gigabytes; each original goes in its
// light copy's place when it goes at all: originals.ts)
same(unusedMedia(project({ ...takes, "cut_a.tsx": "export default () => null" })), ["footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov"], "no source names any")
// a name built from the source's pieces (12-06, client B: `A2 + "Broll3"`): the take goes, the others stay
same(unusedMedia(project({ ...takes, "cut_a.tsx": `const A1 = "Angle1-"; const clips = [c(A1 + "Take2", 1, 2)]; <Video src={\`footage/\${clip}.mp4\`} />` })),
  ["footage/Angle1-Take1.mp4", "footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov", "media/music/bed.mp3"], "a name built from pieces")
// a path built whole by a helper (12-07, client B: `footage/ClientB_${n}.mp4` called with "Angle1_Broll2"): the
// pieces make the path, not the file's stem, so the b-roll stayed here, the farm refused it, and the agent dropped it
same(unusedMedia(project({ ...takes, "data.ts": 'const T = (n: string) => `footage/Angle1-${n}.mp4`; const B = (take: string, asset: string) => ({ src: T(take), asset: T(asset) }); B("Take1", "Take2")' })),
  ["footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov", "media/music/bed.mp3"], "a path built whole by a helper")
// takes named in data after a one-letter string (12-08, round 92, client B's cutdata.ts, its words before the next
// clip's take): the strings stay paired, so every take the data names goes
// (its words' keys "t", "a" and "b": a one-letter string's closing quote opened the next string, so "Take1" was the text
// between strings and only an earlier take went)
const data = '{"clips": [{"take": "Take2", "words": [{"t": "well?", "a": -0.01, "b": 0.65}]}, {"take": "Take1", "from_": 9.8}]}'
same(unusedMedia(project({ ...takes, "cutdata.ts": `export const data = ${data}`, "edit.tsx": "<Video src={`footage/Angle1-${c.take}.mp4`} />" })),
  ["footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov", "media/music/bed.mp3"], "takes named after a one-letter string")
// a take named by a helper and a one-character string (a proof run: `H("5")` for "..._Hostline" + "5"): it goes
same(unusedMedia(project({ ...takes, "edit.tsx": 'const T = (n: string) => "Angle1-Take" + n; take(T("2"), 1, 2); <Video src="footage/x" />' })),
  ["footage/Angle1-Take1.mp4", "footage/Angle2-Take1.mp4", "footage/originals/Angle1-Take1.mov", "footage/originals/Angle1-Take2.mov", "footage/originals/Angle2-Take1.mov", "media/music/bed.mp3"], "a name ending in a one-character string")

// a render's default excludes: the stills a look draws stay on the agent VM (12-08, round 90: client D's 237 MB of them timed
// out six uploads at once), and what a render reads still goes
const unsent = excluded(FARM_EXCLUDES.split(" "))
if (!unsent(".raea-precheck/cut_9x16/frame-00009.png") || !unsent("review/stills/cut/frame-00001.png") || !unsent("kits/x.png")) fail("a look's stills go to the farm")
if (unsent("media/plate.png") || unsent("footage/take.mp4") || unsent("review/goal.json") || unsent("edit.tsx")) fail("the farm excludes leave out what a render reads")

// A computed take name can live entirely inside the imported take list. The music path is literal.
const prepared = {
  ...takes,
  "footage/takes.ts": 'export const take = takes({"Angle1-Take2": {src: "footage/Angle1-Take2.mp4", words: w0}}, points)',
  "music.ts": 'import bed from "./media/music/bed.mp3"',
}
const raw = Object.keys(takes).filter(f => f.endsWith(".mov"))
same(unusedMedia(project({ ...prepared, "edit.tsx": 'import {take} from "./footage/takes"; take(id, a, b)' })),
  [...raw, "footage/Angle1-Take1.mp4", "footage/Angle2-Take1.mp4"], "dynamic take with music")
same(unusedMedia(project({ ...prepared, "edit.tsx": 'import video from "./footage/Angle1-Take1.mp4"' })),
  [...raw, "footage/Angle1-Take2.mp4", "footage/Angle2-Take1.mp4"], "unused take list with music")
console.log("ok")
