// Get Started (Shane 11-14: "make sure our first project is something like Get Started and it has some documentation
// and examples of what you can build in there. and of course they remain editable if you wanted. we should order them
// in a way so you could easily learn how it works from following the list and interacting with it"): a new studio's
// first project, made with the studio. Its feed is a lesson in order: what raea is, a video made from code, a game, a
// 3D scene, a small app, and how to ask for your own. Newest first is how a feed reads, so step 1 is stamped newest
// and the list reads top down.
//
// Each step is a real file in projects/get-started, copied from public/starter/get-started: a hand edit changes it, and
// a note sent on it goes to the person's own AI with the file (store.tsx sendComments: a poster whose inbox nobody
// reads hands the round to the primary). The page has no special case for any of it. The video is rendered after the
// studio is made, so making one never waits on a render: its item says it's being made, then the page finds it
// rendered as it finds anything `raea show` posts (show.ts announce).
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { saveItem } from "./feed-items.ts"
import { render } from "./make.ts"
import { APP } from "./paths.ts"
import { announce } from "./show.ts"
import { inTurn, raea, root, slug, workspaceDir } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

/** A studio made from the app (POST /host/workspace: onboarding's Name your studio, the shell's set-up), with Get
 *  Started in it when this call is the one that made it: its folder. Get Started not made (raea refused it) leaves the
 *  studio as it is, and says why in the host's log. */
export async function makeStudio(name: string): Promise<string> {
  const had = !!slug(name ?? "") && existsSync(path.join(await root(), slug(name), ".raea", "workspace"))
  const dir = await workspaceDir(name)
  if (had) return dir
  const video = await makeGetStarted(dir, name).catch((e: Error) => (console.warn(`[get-started] not made in ${name}: ${e.message}`), null))
  if (video) void renderVideo(path.join(dir, "projects", GET_STARTED), name, video)
  return dir
}

/** the project's folder name, which is also its channel's id */
export const GET_STARTED = "get-started"
const TITLE = "Get Started"
/** the starter's files: the docs, compositions/ and artifacts/ */
export const STARTER = path.join(APP, "public", "starter", "get-started")
/** who the items say posted them, and the inbox nobody reads, so a note sent on one goes to the person's own AI */
const BY = { name: "raea", role: "your guide to raea", inbox: "get-started" }

type Step =
  | { n: number; type: "read"; title: string; file: string }
  | { n: number; type: "watch"; title: string; file: string }
  | { n: number; type: "play"; title: string; file: string; controls: { keys: string; does: string }[] }
  | { n: number; type: "scene"; title: string; file: string }
  | { n: number; type: "artifact"; title: string; file: string; ask: string }

/** the lesson, in the order it's read */
export const STEPS: Step[] = [
  { n: 1, type: "read", title: "Start here", file: "start-here.md" },
  { n: 2, type: "watch", title: "A video made from code", file: "compositions/hello.tsx" },
  { n: 3, type: "play", title: "A game you can play", file: "compositions/catch.tsx", controls: [{ keys: "← →", does: "move the tray" }] },
  { n: 4, type: "scene", title: "A 3D scene to walk around", file: "compositions/turntable.tsx" },
  { n: 5, type: "artifact", title: "A small app", file: "artifacts/mixer.tsx", ask: "Mix a brand's colours and see them on a card" },
  { n: 6, type: "read", title: "Make your own", file: "make-your-own.md" },
]

/** an item's id: the project's own id in it, so two studios' Get Started never share one */
const idOf = (pj: string, n: number) => `i-gs-${pj.replace(/^pj_/, "")}-${n}`

/** What a step's item is, with its files in `dir`; `now` is when step 1 is stamped, each later step a second older. */
export function itemOf(s: Step, dir: string, pj: string, workspace: string, now: number): Record<string, unknown> {
  const file = path.join(dir, s.file)
  const base = {
    id: idOf(pj, s.n),
    title: `${s.n} · ${s.title}`,
    project: GET_STARTED,
    workspace,
    status: "posted",
    about: [],
    when: new Date(now - (s.n - 1) * 1000).toISOString(),
    notes: [],
    media: [],
    tags: ["get-started"],
    connection: "c-get-started",
    by: BY,
  }
  switch (s.type) {
    case "read": {
      const text = readFileSync(file, "utf8")
      const summary = text.split("\n").find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? ""
      return { ...base, type: "read", doc: "", summary, text, file, component: { template: "read" } }
    }
    case "watch":
      // made once the studio is (renderVideo): said as being made until then
      return { ...base, type: "watch", status: "making", duration: 0, source: file, component: { template: "review" } }
    case "play":
      return { ...base, type: "play", game: s.title, controls: s.controls, source: file, component: { template: "play" } }
    case "scene":
      return { ...base, type: "scene", entries: [{ id: "e1", file, title: "Turntable" }], component: { template: "scene" } }
    case "artifact":
      return { ...base, type: "artifact", source: file, ask: s.ask, component: { template: "artifact" } }
  }
}

/** Makes Get Started in a studio that has none: the project, its files and its items. Answers with the video's item
 *  and file, to render next; null when the studio already has one (it's made once, and a person who deleted it meant
 *  to). */
export async function makeGetStarted(ws: string, workspace: string, now = Date.now()): Promise<{ item: Record<string, unknown>; tsx: string } | null> {
  const dir = path.join(ws, "projects", GET_STARTED)
  if (existsSync(dir) || !existsSync(STARTER)) return null
  // in the workspace's turn, as every project made in it is (projects.ts find): on a first launch the page asks for its
  // starter channels while this is made, and two `raea project new` in a new workspace raced for its first commit
  // ("cannot lock ref 'HEAD': reference already exists", 11-16)
  await inTurn(ws, () => raea(["project", "new", GET_STARTED], ws))
  cpSync(STARTER, dir, { recursive: true })
  // its docs in this computer's words: "renders it on this PC" on Windows (src/lib/machine.ts)
  for (const f of readdirSync(dir)) if (f.endsWith(".md")) writeFileSync(path.join(dir, f), osWords(readFileSync(path.join(dir, f), "utf8")))
  writeFileSync(path.join(dir, "brief.ts"), `import { brief } from "raea/brief";\n\nexport default brief({\n  title: "${TITLE}",\n});\n`)
  const pj = /id\s*=\s*(\S+)/.exec(readFileSync(path.join(dir, ".raea", "project"), "utf8"))?.[1] ?? "pj_starter"
  let video: { item: Record<string, unknown>; tsx: string } | null = null
  for (const s of STEPS) {
    const item = itemOf(s, dir, pj, workspace, now)
    saveItem(dir, item, GET_STARTED)
    if (s.type === "watch") video = { item, tsx: path.join(dir, s.file) }
  }
  return video
}

/** The video step rendered, its item posted with it, and the page told so it reads the item again. A render that fails
 *  leaves the item saying why, with its source there to open and render by hand. */
export async function renderVideo(dir: string, workspace: string, video: { item: Record<string, unknown>; tsx: string }): Promise<void> {
  let done: Record<string, unknown>
  try {
    const r = await render(video.tsx)
    done = { ...video.item, status: "posted", duration: r.duration, media: [{ library: "l-renders", path: r.media, kind: "video", storage: "local", raeaMade: true }] }
  } catch (e) {
    done = { ...video.item, status: "posted", summary: osWords(`It didn't render on this Mac: ${(e as Error).message.slice(0, 200)}`) }
  }
  saveItem(dir, done, GET_STARTED)
  announce({ kind: "item", id: String(done.id), type: "watch", title: String(done.title), project: GET_STARTED, workspace }, BY.name)
}
