// `raea show` (engine/cli show.ts): a session outside raea shows the person what it made or wants to ask, in the raea
// app, not in Preview (Shane 11-09: "when raea app is installed new edits new sheets or examples or questions are pulled
// up in the raea app and not preview. we should see them as interactive too"). Its files become the item they are, in
// the project they belong to: stills a look (several, a storyboard), a video a watch, a sound a listen, a script or a
// .md a read, a .tsx an interactive artifact, or, when it's one of the project's compositions, that composition open in
// its editor; a question with its choices an ask. The item names its poster (`by`), so what the person sends on it
// (notes, edits, an answer, an artifact's result) goes to that session's inbox (docs/agents.feature A3b, inbox.ts).
// The host writes the item where the feed keeps it (feed-items.ts) and remembers it was shown (shownSince): the page,
// asking every second or so, reads that project's items again and says so quietly, the window left where the person
// is (Shane 11-10: "any time you make an update to the feed it takes me out of the thing im currently doing"). Only
// `raea show --open` has the CLI open raea://item/<project>/<id>, which brings the window up on it (src/App.tsx).
// Several questions are one item (Shane 11-10: "a single thing that allows me to actually preview things while
// answering questions and all in one feed item"): each question, and each of its choices, may carry a preview, a
// still, a video, a sound or a script, played or read in place while answering.
import { existsSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { postedItem } from "../src/acp/post.ts"
import { parsePlace } from "../src/model/labels.ts"
import type { Preview, Question } from "../src/model/types.ts"
import { prepare, SCENE_FILE } from "./acp/hub.ts"
import { compositionsIn } from "./compositions.ts"
import { fileOf, saveItem } from "./feed-items.ts"
import { INBOX_DIR, INBOX_NAME } from "./inbox.ts"
import { show as workspaceShow, titleOf } from "./projects.ts"
import { root } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"
import { say } from "../../../zoo/prompts.ts"

export interface ShowBody {
  files?: unknown
  title?: unknown
  /** one line on what the poster wants from the person */
  ask?: unknown
  /** a question, asked as an ask card; its choices (or the stills, when there are files) are what the person picks from */
  question?: unknown
  choices?: unknown
  /** several questions as one ask item, each `{ ask, choices: [{ label, preview? }], preview? }`, a preview an absolute
   *  path to a still, a video, a sound, a NAME.script.ts or a .md */
  questions?: unknown
  /** the project: its id (folder name), its title, or "Workspace/project"; else the one `cwd` (or the first file) is in */
  project?: unknown
  cwd?: unknown
  by?: unknown
  /** the item this one is the next version of */
  replaces?: unknown
  /** "scene": the files are 3D to look around in (a composition's or component's .tsx, models), shown as a scene item */
  as?: unknown
  /** labels on what's shown (raea docs/callouts.feature CO2b): `--label PLACE TAG` as { place, text, detail? }, or a
   *  --labels file's as feed_post takes them; with none, a FILE.labels.json beside the one file shown (a contact sheet's) */
  labels?: unknown
  /** "fyi": shown only to be looked at (`raea show --fyi`): the person says Got it, never approves or sends notes;
   *  "choose": they pick one of `options` (`raea show --choose`); else a version to approve or send notes on */
  intent?: unknown
  /** with intent "choose": [{ label, files: [path], recommended? }], 2 to 6, the files among `files` */
  options?: unknown
  /** how the files are laid out and explained (`raea show --group "Title: what it is" FILE..`): [{ title, says?, files:
   *  [path or file name] }], drawn as the review's board (raea-platform harness/board.ts) */
  groups?: unknown
}

export interface Shown {
  kind: "item" | "composition"
  id: string
  type: string
  title: string
  project: string
  workspace: string
  /** what the CLI opens: the window comes up on it */
  url: string
  /** the file what the person sends on it is appended to, one JSON line each */
  inbox: string
}

const IMAGE = /\.(png|jpe?g|webp|gif)$/i
const VIDEO = /\.(mp4|mov|m4v|webm)$/i
const AUDIO = /\.(wav|mp3|m4a|aac|flac|ogg|aiff?)$/i
const READ = /(\.script\.ts|\.md|\.markdown)$/i

export interface Place {
  workspace: string
  project: string
  title: string
  dir: string
}

/** A path with its links resolved (/var is /private/var on a Mac), the part that doesn't exist yet kept as given. */
const real = (p: string): string => {
  const abs = path.resolve(p)
  try {
    return realpathSync(abs)
  } catch {
    const up = path.dirname(abs)
    return up === abs ? abs : path.join(real(up), path.basename(abs))
  }
}

/** Every project on this computer, with its folder: what the app lists (projects.ts listWorkspaces). */
export async function places(): Promise<Place[]> {
  const base = await root()
  if (!existsSync(base)) return []
  const { readdirSync } = await import("node:fs")
  const out: Place[] = []
  for (const w of readdirSync(base).sort()) {
    const ws = path.join(base, w)
    if (!existsSync(path.join(ws, ".raea/workspace"))) continue
    const s = await workspaceShow(ws).catch(() => null)
    if (!s) continue
    for (const p of s.projects) {
      if (!/^[\w-]+$/.test(p.name)) continue
      const dir = path.join(ws, p.path)
      out.push({ workspace: s.name, project: p.name, title: titleOf(dir) ?? p.name, dir })
    }
  }
  return out
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "")

/** The project a folder or file is in, the deepest, or none. */
function inside(all: Place[], f: string): Place | undefined {
  const at = real(f)
  return all
    .map((p) => ({ p, d: real(p.dir) }))
    .filter(({ d }) => at === d || at.startsWith(d + path.sep))
    .sort((a, b) => b.d.length - a.d.length)[0]?.p
}

/** What --project says, read as a place: a folder or file (a Copy reference from the app ends with one), and an id with
 *  its workspace. A Copy reference without a place still names its project by id: `in project "Launch" (launch)`. */
function said(named: string): { at?: string; ws?: string; id: string } {
  const s = named.trim()
  if (s.startsWith("raea ")) {
    const at = /: (\/.+)$/.exec(s)?.[1]
    const ws = /workspace "([^"]+)"/.exec(s)?.[1]
    const id = /in project "[^"]*" \(([\w.-]+)\)/.exec(s)?.[1] ?? /^raea project "[^"]*" \(([\w.-]+)\)/.exec(s)?.[1] ?? ""
    return { at, ws, id }
  }
  if (s.startsWith("/") || s.startsWith("~/")) return { at: s.startsWith("~/") ? path.join(process.env.HOME ?? "", s.slice(2)) : s, id: "" }
  const [ws, id] = s.includes("/") ? (s.split("/", 2) as [string, string]) : [undefined, s]
  // the app's feed id for a project's feed: f-<project> (model/disk.ts)
  return { ws, id: id.replace(/^f-/, "") }
}

/** The project a show goes to: the one named, else the one the folder (or file) is in. Refuses with the choices.
 *  Named by its id (its folder's name, the app's f-<id> feed id), Workspace/id, a folder in it or a Copy reference.
 *  A title is how agents mixed projects up (Shane 11-14: "i consistently see the agents getting them mixed up by
 *  name"): one is taken only when no project has it as its id, one project has it, and the session's folder isn't in
 *  another project. */
export function placeOf(all: Place[], named: string | undefined, from: string[]): Place {
  const list = () => all.slice(0, 16).map((p) => `${p.workspace}/${p.project} ("${p.title}")`).join(", ")
  const here = from.map((f) => inside(all, f)).find(Boolean)
  if (named?.trim()) {
    const { at, ws, id } = said(named)
    const there = at ? inside(all, at) : undefined
    if (there) return there
    const inWs = all.filter((p) => !ws || norm(p.workspace) === norm(ws))
    const byId = inWs.filter((p) => p.project === id)
    if (byId.length === 1) return byId[0]
    if (byId.length > 1) throw new Error(`raea show: more than one project has the id ${id}: ${byId.map((p) => `${p.workspace}/${p.project}`).join(", ")}; pass --project Workspace/id`)
    const byName = id ? inWs.filter((p) => norm(p.project) === norm(id) || norm(p.title) === norm(id)) : []
    if (byName.length > 1) throw new Error(`raea show: more than one project is called ${id}: ${byName.map((p) => `${p.workspace}/${p.project} ("${p.title}")`).join(", ")}; pass --project Workspace/id`)
    const one = byName[0]
    if (one && here && here !== one)
      throw new Error(`raea show: this folder is in ${here.workspace}/${here.project} ("${here.title}"), and "${id}" is what ${one.workspace}/${one.project} ("${one.title}") is called. Pass --project with an id: ${here.workspace}/${here.project} for this one, ${one.workspace}/${one.project} for that one`)
    if (one) return one
    throw new Error(osWords(`raea show: no project ${named} on this Mac. Pass --project Workspace/id, one of: ${list() || "none yet (raea project new NAME)"}`))
  }
  if (here) return here
  throw new Error(`raea show: which project is this for? ${from[0] ?? "this folder"} is in none of them; pass --project Workspace/id, one of: ${list() || "none yet (raea project new NAME)"}`)
}

export function poster(by: unknown): { name: string; role?: string; inbox: string } {
  const b = (by ?? {}) as { name?: unknown; role?: unknown; inbox?: unknown }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : ""
  if (!name) throw new Error("raea show: who's showing it: by.name")
  if (typeof b.inbox !== "string" || !INBOX_NAME.test(b.inbox) || b.inbox.includes("..")) throw new Error(`raea show: by.inbox is a name of letters, digits, dot, dash or underscore, not ${JSON.stringify(b.inbox)}`)
  const role = typeof b.role === "string" && b.role.trim() ? b.role.trim().slice(0, 80) : undefined
  return { name, inbox: b.inbox, ...(role ? { role } : {}) }
}

/** What the files are as one item: its type, or a refusal that says why. */
export function typeOf(files: string[], question: boolean, scene = false): "look" | "watch" | "listen" | "read" | "tsx" | "ask" | "scene" | "play" {
  if (question) {
    if (files.some((f) => !IMAGE.test(f))) throw new Error("raea show: a question's files are the stills to pick from (.png, .jpg, .webp)")
    return "ask"
  }
  if (!files.length) throw new Error("raea show: what to show: one or more files, or --question")
  if (files.every((f) => IMAGE.test(f))) return "look"
  // 3D to look around in (docs/scene-feed.feature SF1): models, several 3D .tsx as a board, or anything asked for as a scene
  const three = files.every((f) => SCENE_FILE.test(f))
  if (three && (scene || files.length > 1 || !/\.tsx$/i.test(files[0]))) return "scene"
  if (scene) throw new Error(say("tool.feed.refused.scene_file", { who: "raea show", file: path.basename(files.find((f) => !SCENE_FILE.test(f)) ?? files[0]) }))
  if (files.length > 1) throw new Error("raea show: one file at a time, unless they're all stills (a sheet); show each on its own")
  const f = files[0]
  if (VIDEO.test(f)) return "watch"
  if (AUDIO.test(f)) return "listen"
  if (READ.test(f)) return "read"
  if (/\.tsx$/.test(f)) return "tsx"
  // a playable ad's page (`raea playable --networks preview`): played in a phone, sandboxed (host/playable.ts)
  if (/\.html?$/i.test(f)) return "play"
  throw new Error(`raea show: raea shows stills, video, sound, a NAME.script.ts or .md, a .tsx, a playable's .html, or a question, not ${path.basename(f)}`)
}

const titled = (f: string) =>
  path
    .basename(f)
    .replace(/(\.script)?\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())

let seq = 0

/** What raea show's labels are, as feed_post takes them (CO2b): each `--label` PLACE read into its place (a bad place
 *  refused, naming it), else the labels a FILE.labels.json beside the one file shown holds (`raea media sheet` writes
 *  one; a list, or { labels: [...] }). */
export function shownLabels(raw: unknown, files: string[]): unknown[] | undefined {
  if (Array.isArray(raw) && raw.length)
    return raw.map((r) => {
      if (!r || typeof r !== "object" || typeof (r as { place?: unknown }).place !== "string") return r
      const { place, ...rest } = r as { place: string }
      const at = parsePlace(place)
      if (typeof at === "string") throw new Error(`raea show: --label ${at}`)
      return { ...rest, ...at }
    })
  if (files.length !== 1) return undefined
  const side = files[0].replace(/\.[^./\\]+$/, "") + ".labels.json"
  if (!existsSync(side)) return undefined
  let json: unknown
  try {
    json = JSON.parse(readFileSync(side, "utf8"))
  } catch (e) {
    throw new Error(`raea show: ${path.basename(side)} isn't JSON: ${(e as Error).message}`)
  }
  const list = Array.isArray(json) ? json : (json as { labels?: unknown } | null)?.labels
  if (!Array.isArray(list)) throw new Error(`raea show: ${path.basename(side)} is a list of labels, or { "labels": [...] }`)
  return list
}

/** Shows it: the item written in its project's feed, or the composition found; answers with where it opens. */
export async function show(b: ShowBody, all?: Place[]): Promise<Shown> {
  const by = poster(b.by)
  const files = (Array.isArray(b.files) ? b.files : []).map(String)
  const bad = files.find((f) => !path.isAbsolute(f) || !existsSync(f))
  if (bad) throw new Error(say("tool.feed.refused.not_a_file", { who: "raea show", file: bad }))
  const question = typeof b.question === "string" && b.question.trim() ? b.question.trim().slice(0, 300) : undefined
  const many = questionsIn(b.questions)
  if (many && (question || files.length)) throw new Error("raea show: questions carry their own previews; send them without --question's files")
  const type = many ? "ask" : typeOf(files, !!question, b.as === "scene")
  // the files that say which project it's for: the item's own, else its questions' previews
  const hints = many ? many.flatMap((q) => [q.preview, ...q.choices.map((c) => c.preview)]).filter((f): f is string => !!f) : files
  const cwd = typeof b.cwd === "string" && path.isAbsolute(b.cwd) ? b.cwd : undefined
  const replaces = typeof b.replaces === "string" && /^[\w.-]{1,200}$/.test(b.replaces) ? b.replaces : undefined
  const everywhere = all ?? (await places())
  const named = typeof b.project === "string" && b.project.trim() ? b.project : undefined
  // a next version goes to the project of the item it replaces, wherever the session runs
  const prior = !named && replaces ? everywhere.find((p) => existsSync(fileOf(p.dir, replaces))) : undefined
  const place = prior ?? placeOf(everywhere, named, [...(cwd ? [cwd] : []), ...hints])
  const title = (typeof b.title === "string" && b.title.trim() ? b.title.trim() : many ? (many.length === 1 ? many[0].ask : `${many.length} questions`) : question ?? titled(files[0])).slice(0, 120)
  const ask = typeof b.ask === "string" && b.ask.trim() ? b.ask.trim().slice(0, 300) : undefined
  const inbox = path.join(INBOX_DIR(), `${by.inbox}.jsonl`)
  const at = (id: string, t: string): Shown => ({ kind: "item", id, type: t, title, project: place.project, workspace: place.workspace, url: `raea://item/${encodeURIComponent(place.project)}/${encodeURIComponent(id)}`, inbox })

  // a composition of the project's opens in its editor, to play and change there; a .tsx made to be used in the feed
  // (it imports @raea/app, the artifact bridge) is an artifact wherever it is
  if (type === "tsx" && !/from\s+["']@raea\/app["']/.test(readFileSync(files[0], "utf8"))) {
    const rel = path.relative(real(place.dir), real(files[0]))
    const comp = rel.startsWith("..") ? undefined : compositionsIn(place.dir).compositions.find((c) => c.versions.some((v) => v.path === rel))
    if (comp) return remember({ kind: "composition", id: comp.id, type: "composition", title: comp.name, project: place.project, workspace: place.workspace, url: `raea://composition/${encodeURIComponent(place.project)}/${encodeURIComponent(comp.id)}`, inbox }, by.name)
  }

  const when = new Date().toISOString()
  if (type === "ask") {
    const questions = many ? asked(many, by.inbox, title) : [single(files, b.choices, question!, by.inbox, title)]
    const id = `i-show-${Date.now().toString(36)}-${++seq}`
    const item = {
      id,
      type: "ask",
      title,
      project: place.project,
      status: "posted",
      about: [],
      when,
      notes: ask ? [{ id: `n-${id}`, text: ask, author: { kind: "person", name: by.name }, when }] : [],
      media: [],
      component: { template: "default" },
      connection: "",
      by,
      questions,
      ...(replaces ? { replaces } : {}),
    }
    saveItem(place.dir, item)
    return remember(at(id, "ask"), by.name)
  }

  const input = type === "scene" ? { type, title, file: files[0], files: files.slice(1) } : type === "tsx" ? { type: "artifact", title, file: files[0], ask } : { type, title, file: files[0], ...(type === "look" && files.length > 1 ? { files } : {}) }
  const labels = shownLabels(b.labels, files)
  const posted = { ...(prepare(by.inbox, input, place.dir) as unknown as Parameters<typeof postedItem>[0]), ...(labels ? { labels } : {}) }
  const item = { ...postedItem({ ...posted, ...(replaces ? { replaces } : {}) }, place.project, "", when), by }
  saveItem(place.dir, item)
  return remember(at(item.id, item.type), by.name)
}

/** One question the old way (`--question Q --choice A --choice B [STILL...]`): its stills, in order, its choices' frames. */
function single(files: string[], choices: unknown, ask: string, inbox: string, title: string): Question {
  const stills = files.map((f) => prepare(inbox, { type: "look", title, file: f }).media as string)
  const given = (Array.isArray(choices) ? choices : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 8)
  const options = given.length ? given : files.map(titled)
  if (stills.length && stills.length !== options.length) throw new Error(`raea show: ${stills.length} stills but ${options.length} choices; give one choice per still, in order`)
  if (options.length < 2) throw new Error("raea show: a question needs two or more choices (--choice A --choice B), or two or more stills to pick from")
  const images = stills.length ? Object.fromEntries(options.map((o, i) => [o, stills[i]])) : undefined
  return { key: "q1", ask, options, guess: options[0], ...(images ? { images } : {}) }
}

/** What a question with several, previewed choices is, as the CLI sends it. */
interface Asked {
  ask: string
  choices: { label: string; preview?: string }[]
  preview?: string
}

/** The questions of one ask item (`raea show --question Q --choice A --preview FILE ... --question Q2 ...`), checked,
 *  each preview made the kind it is and copied where the page serves media. A still choice's frame is also kept as
 *  `images`, so a page from before previews still shows it. */
function asked(qs: Asked[], inbox: string, title: string): Question[] {
  if (qs.length > 8) throw new Error(`raea show: ${qs.length} questions; one item asks eight at most`)
  return qs.map((q, n) => {
    const options = q.choices.map((c) => c.label)
    if (options.length < 2) throw new Error(`raea show: "${q.ask}" needs two or more choices (--choice A --choice B)`)
    if (options.length > 8) throw new Error(`raea show: "${q.ask}" has ${options.length} choices; eight at most`)
    if (new Set(options).size !== options.length) throw new Error(`raea show: "${q.ask}" has two choices called the same`)
    const previews = Object.fromEntries(q.choices.flatMap((c) => (c.preview ? [[c.label, previewOf(c.preview, inbox, title)]] : [])))
    const images = Object.fromEntries(Object.entries(previews).flatMap(([o, p]) => (p.kind === "still" && p.media ? [[o, p.media]] : [])))
    return {
      key: `q${n + 1}`,
      ask: q.ask,
      options,
      guess: options[0],
      ...(Object.keys(previews).length ? { previews } : {}),
      ...(Object.keys(images).length === options.length ? { images } : {}),
      ...(q.preview ? { preview: previewOf(q.preview, inbox, title) } : {}),
    }
  })
}

/** The questions in a show's body, or none: each an ask with its choices and optional previews, refused when malformed. */
function questionsIn(v: unknown): Asked[] | undefined {
  if (v === undefined || v === null) return undefined
  const bad = (why: string) => new Error(`raea show: questions ${why}`)
  if (!Array.isArray(v) || !v.length) throw bad("is a list of { ask, choices, preview? }")
  const text = (s: unknown, max: number) => (typeof s === "string" && s.trim() ? s.trim().slice(0, max) : undefined)
  return v.map((q: { ask?: unknown; choices?: unknown; preview?: unknown }) => {
    const ask = text(q?.ask, 300)
    if (!ask) throw bad("each need an ask")
    if (!Array.isArray(q.choices)) throw bad(`"${ask}" needs its choices`)
    const choices = q.choices.map((c: { label?: unknown; preview?: unknown } | string) => {
      const label = text(typeof c === "string" ? c : c?.label, 120)
      if (!label) throw bad(`"${ask}" has a choice with no label`)
      const preview = typeof c === "string" ? undefined : text(c?.preview, 4096)
      return { label, ...(preview ? { preview } : {}) }
    })
    const preview = text(q.preview, 4096)
    return { ask, choices, ...(preview ? { preview } : {}) }
  })
}

/** A preview of a question or a choice: a still, a video, a sound (copied where the page serves media, with a video's
 *  or a sound's length) or a read (a NAME.script.ts as raea spec reads it, or a .md's text). */
export function previewOf(file: string, inbox: string, title: string): Preview {
  if (!path.isAbsolute(file) || !existsSync(file)) throw new Error(say("tool.feed.refused.not_a_file", { who: "raea show", file }))
  const name = path.basename(file)
  if (IMAGE.test(file)) return { kind: "still", media: prepare(inbox, { type: "look", title, file }).media as string, name }
  if (VIDEO.test(file) || AUDIO.test(file)) {
    const video = VIDEO.test(file)
    const p = prepare(inbox, { type: video ? "watch" : "listen", title, file })
    return { kind: video ? "video" : "sound", media: p.media as string, duration: Number(p.duration) || undefined, name }
  }
  if (READ.test(file)) {
    const r = prepare(inbox, { type: "read", title, file }) as { script?: Preview["script"]; text?: string }
    return { kind: "read", ...(r.script ? { script: r.script } : { text: r.text }), name }
  }
  throw new Error(`raea show: a preview is a still, a video, a sound, a NAME.script.ts or a .md, not ${name}`)
}

// What's been shown, newest last, for the page to find without being sent to it (the window stays where the person is).
const SHOWN: { seq: number; kind: Shown["kind"]; id: string; type: string; title: string; project: string; workspace: string; by: string }[] = []
let shownSeq = 0

function remember(s: Shown, by: string): Shown {
  SHOWN.push({ seq: ++shownSeq, kind: s.kind, id: s.id, type: s.type, title: s.title, project: s.project, workspace: s.workspace, by })
  if (SHOWN.length > 100) SHOWN.shift()
  return s
}

/** An item the host made outside a show (Get Started's video, rendered after its studio is made), found by the page as
 *  a shown one is: its project read again and a notice that it was posted. */
export const announce = (s: Pick<Shown, "kind" | "id" | "type" | "title" | "project" | "workspace">, by: string) => void remember(s as Shown, by)

/** What's been shown after `since` (the page's last seq), and the seq to ask after next. A page that has never asked
 *  (no since) only learns the seq; a since past the host's (the host restarted) counts from nothing. */
export function shownSince(since: unknown): { seq: number; shown: typeof SHOWN } {
  if (typeof since !== "number" || !Number.isFinite(since)) return { seq: shownSeq, shown: [] }
  const from = since > shownSeq ? 0 : since
  return { seq: shownSeq, shown: SHOWN.filter((s) => s.seq > from) }
}
