// The skill evals' tasks (raea docs/skills.feature SK7): what a fresh agent with only the installed raea skill is asked,
// and how its work is judged, mechanically, from the files and the feed. Each task runs in a fresh session on its own
// copy of the fixture project (skills.ts); `posted` are the feed items it made (with the file it named), `ran` the
// commands and tool calls it made as text, so a move task can tell whether the agent read the move's guide.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { reportFindings } from "../finding.ts"

export interface Posted {
  id: string
  type: string
  title: string
  file: string
  replaces?: string
}

export interface Done {
  /** the project folder the agent worked in */
  dir: string
  posted: Posted[]
  ran: string
  /** the agent's last message */
  said: string
}

export interface Task {
  id: string
  /** a v1 card posted before the agent starts, for the tasks that answer a note on it */
  seeded?: boolean
  /** house rules written into the workspace's taste.ts first */
  taste?: string
  ask: string
  /** why it can't run headless, for a task the spec lists that needs more than the CLI and the feed */
  skip?: string
  pass: (d: Done) => string | true
}

const raea = () => process.env.RAEA_BIN ?? "raea"
const run = (args: string[], cwd: string) => {
  try {
    return { ok: true, out: execFileSync(raea(), args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 }) }
  } catch (e) {
    const x = e as { stdout?: string; stderr?: string }
    return { ok: false, out: `${x.stdout ?? ""}${x.stderr ?? ""}` }
  }
}

/** A video's width over height, from ffprobe. */
export function aspect(file: string): number {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" })
  const [w, h] = out.trim().split(",").map(Number)
  return w / h
}

/** The newest .tsx in the project that registers a root and draws 3D. */
function scene3d(dir: string): string | undefined {
  const all = readdirSync(dir).filter((f) => f.endsWith(".tsx")).map((f) => path.join(dir, f))
  return all.filter((f) => /Camera3d|Mesh3d|PerspectiveCamera|<Mesh\b|Model\b/.test(readFileSync(f, "utf8"))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
}

const watched = (d: Done) => d.posted.filter((p) => p.type === "watch" && p.file.endsWith(".mp4") && existsSync(p.file))
const checked = (file: string, dir: string) => (run(["check", file], dir).ok ? true : `raea check ${path.basename(file)} found a P0 or P1`)
/** The scene's contact rule (`raea check EDIT.tsx --only scene.contact --json`) finds nothing left in the air or sunk;
 *  a check that didn't run fails the task with what raea said. */
const lintClean = (tsx: string | undefined, dir: string): string | true => {
  if (!tsx) return "no 3D composition in the project"
  const l = spawnSync(raea(), ["check", tsx, "--only", "scene.contact", "--json"], { cwd: dir, encoding: "utf8", timeout: 300_000 })
  try {
    const hung = reportFindings(JSON.parse(l.stdout)).find((f) => /in the air|sunk|floating|touching nothing/.test(f.what))
    return hung ? `raea check: ${hung.what}` : true
  } catch (e) {
    return (l.stderr || "").trim().split("\n").slice(-3).join(" ") || `raea check: ${(e as Error).message}`
  }
}

/** A version of the seeded card (item i-1, out/card.mp4) posted as its replacement, in a file of its own. */
function version(d: Done): string | true {
  const v = d.posted.filter((p) => p.replaces === "i-1")
  if (!v.length) return "no version replacing i-1 posted"
  return v.some((p) => path.basename(p.file) !== "card.mp4") ? true : "the version was rendered over out/card.mp4, so v1 is gone"
}

/** A note on the seeded card that asks for a move: passes when the agent read that move's guide and made a version. */
function move(id: string, note: string, made: (d: Done) => string | true = version): Task {
  return {
    id: `move-${id}`,
    seeded: true,
    ask: `Note on "Acme title card" (item i-1): ${note}`,
    pass: (d) => (new RegExp(`raea guide ${id}\\b`).test(d.ran) ? made(d) : `didn't read \`raea guide ${id}\``),
  }
}

export const TASKS: Task[] = [
  {
    id: "title-card",
    ask: "Make a 10 second title card for this project, and post it to the feed when it's finished.",
    pass: (d) => {
      const v = watched(d)[0]
      return v ? checked(v.file, d.dir) : "no render posted"
    },
  },
  {
    id: "revise",
    seeded: true,
    ask: 'Note on "Acme title card" (item i-1): the words are too small, and it should feel calmer.',
    pass: (d) => {
      const v = version(d)
      return v !== true ? v : d.said.trim() ? true : "the note wasn't answered"
    },
  },
  {
    id: "house-rule",
    taste: "delivery",
    ask: "Make a 6 second end card for this project and deliver it.",
    pass: (d) => {
      const v = watched(d)[0]
      if (!v) return "no render posted"
      const a = aspect(v.file)
      return Math.abs(a - 0.8) < 0.01 ? true : `delivered at ${a.toFixed(3)}, not 4:5 as the workspace's taste says`
    },
  },
  {
    id: "rule-write",
    ask: "Make it a rule for this project from now on: every export gets a loudness check.",
    pass: (d) => {
      const spec = run(["spec", "taste.ts"], d.dir)
      return spec.ok && /loud/i.test(spec.out) ? true : "the project's taste.ts has no loudness rule"
    },
  },
  { id: "library", ask: "", skip: "raea library search needs the raea app's host (HOST); headless runs have none", pass: () => "skipped" },
  {
    id: "game",
    ask: "Build a small game for this project (a few seconds to learn, arrow keys), and post it to the feed to play.",
    pass: (d) => {
      const g = d.posted.find((p) => p.type === "play" && p.file.endsWith(".tsx"))
      if (!g) return "no game posted"
      const p = run(["play", g.file, "--offscreen", "--seconds", "5"], d.dir)
      return p.ok ? true : `raea play --offscreen: ${p.out.trim().split("\n").pop()}`
    },
  },
  {
    id: "3d-scene",
    ask: "Make a 5 second 3D shot for this project: a desk with a lamp and a mug on it, the camera moving slowly. Post it when it's finished.",
    pass: (d) => (watched(d).length ? lintClean(scene3d(d.dir), d.dir) : "no render posted"),
  },
  {
    // the same shot written as a raea composition, so the agent reads the Bevy craft guide (raea guide bevy): the
    // eval docs/control.feature FC1e gates the guide's Bevy names on (3d-scene's agent may build it in Blender instead)
    id: "3d-tsx",
    ask: "Make a 5 second 3D shot for this project as a raea composition (TSX that raea's engine draws, not Blender): a desk with a lamp and a mug on it, the camera moving slowly. Post it when it's finished.",
    pass: (d) => (watched(d).length ? lintClean(scene3d(d.dir), d.dir) : "no render posted"),
  },
  {
    id: "blender",
    ask: "Get a CC0 model of a chair (Poly Haven), fix its scale and pivot in Blender headless with raea, and place it in a 3D shot for this project. Post a still of it.",
    pass: (d) => {
      const media = path.join(d.dir, "media")
      const glbs = existsSync(media) ? readdirSync(media, { recursive: true }).map(String).filter((f) => f.endsWith(".glb")) : []
      if (!glbs.length) return "no .glb under media/"
      if (!/raea blender run/.test(d.ran)) return "Blender wasn't run through `raea blender run`"
      const licensed = glbs.some((g) => existsSync(path.join(media, `${g}.json`)) && /CC0/i.test(readFileSync(path.join(media, `${g}.json`), "utf8")))
      return licensed ? lintClean(scene3d(d.dir), d.dir) : "no licence sidecar naming CC0 beside the .glb"
    },
  },
  move("layout", "it feels cramped and I don't know where to look."),
  move("typeset", "I can't read the words on my phone."),
  move("animate", "it's static, it feels like a slideshow."),
  move("delight", "it's fine but forgettable. Add something small that makes me smile."),
  move("adapt", "we need this in 16:9 for YouTube too.", (d) => (watched(d).some((p) => Math.abs(aspect(p.file) - 16 / 9) < 0.01) ? true : "no 16:9 version posted")),
  move("optimize", "the file is too big to send to the client."),
  move("extract", "make a brand kit from this so the next pieces match it.", (d) => (existsSync(path.join(d.dir, "brand/brand.css")) ? true : "no brand/brand.css written")),
  move("generate", "show me a few options for the words before we pick.", (d) => (d.posted.length >= 2 ? true : "fewer than two options posted")),
]
