// `raea show` in raea.app v3 (docs/app-v3.md): what a session outside raea shows the person becomes a project in this
// Mac's own raea cloud that waits for them (POST /v1/projects/shown, raea-platform harness/project-shown.ts), so it's
// in Needs you and opens in the review like any project's stop. Its files are filed in the workspace's library as
// clones. The workspace is the one v2's project was moved into (migrate.ts), else This Mac. The person's answer
// (approved, or notes and the review's comments) goes back to the session's inbox as v2's page sent it: one JSON line
// {item, project, title, kind, text, comments?} in ~/.raea/inbox/<inbox>.jsonl (host/inbox.ts).
// A folder's pictures, videos and sounds are ONE project (11-27, Shane: "it creates a project for every time it shows a
// new thing ... the point of the project view is to see each project as a card, click in and look at what is available
// for me to leave notes on either each alone or as a whole"): each show adds its files to the folder's project, which
// waits again with every file shown since its last approval (a show that `--replaces` one, or has its session's same
// title, takes that one's place), and each answer goes to every session with a file in it, with the comments on its own
// files. Questions, games, scenes and compositions are still a project each, at its next version when shown again
// while their notes are worked on. State: <local cloud>/shown.json.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { compositionsIn } from "../compositions.ts"
import { fileOf, whole } from "../feed-items.ts"
import { sendToInbox } from "../inbox.ts"
import type { ShowBody, Shown } from "../show.ts"
import { cloudApi, HOME } from "./api.ts"
import type { Moved } from "./migrate.ts"
import { readWorkspaceFile } from "./migrate.ts"
import { clientNameOf, clientNamed } from "./clients.ts"
import type { LocalCloud } from "./run.ts"

/** one show waiting in a folder's project: what its session knows it by, and its files (library item ids) */
interface Show {
  item: string
  inbox: string
  title: string
  summary: string
  files: string[]
  /** shown only to be looked at (ShowBody.intent) */
  fyi?: boolean
  /** the agent's own groups of this show's files, each file by its item id */
  groups?: { title: string; says?: string; files: string[] }[]
}

/** the agent's groups (ShowBody.groups) with each file named as the show's item it became; a file not shown is dropped */
export function groupsOf(raw: unknown, files: string[], items: string[]): Show["groups"] {
  if (!Array.isArray(raw)) return undefined
  const base = (s: string) => path.basename(s).toLowerCase()
  const out = raw.flatMap((g) => {
    const o = (g ?? {}) as { title?: unknown; says?: unknown; files?: unknown }
    if (typeof o.title !== "string" || !o.title.trim() || !Array.isArray(o.files)) return []
    const ids = o.files.map(String).map((f) => files.findIndex((x) => x === f || base(x) === base(f))).filter((i) => i >= 0).map((i) => items[i])
    return ids.length ? [{ title: o.title.trim().slice(0, 80), ...(typeof o.says === "string" && o.says.trim() ? { says: o.says.trim().slice(0, 280) } : {}), files: [...new Set(ids)] }] : []
  })
  return out.length ? out : undefined
}

/** the options of a show to choose from (ShowBody.options, `raea show --choose`), each file by its index among the
 *  stop's items, as raea cloud's /v1/projects/shown takes them (raea-platform projects.ts checkOptions); undefined
 *  when fewer than two still have files, and the show is then one to approve */
export function optionsOf(raw: unknown, files: string[], items: string[], links: string[]): { label: string; files: number[]; recommended?: true }[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const base = (s: string) => path.basename(s).toLowerCase()
  const out = raw.flatMap((o) => {
    const v = (o ?? {}) as { label?: unknown; files?: unknown; recommended?: unknown }
    if (typeof v.label !== "string" || !v.label.trim() || !Array.isArray(v.files)) return []
    const at = v.files.map(String).map((f) => files.findIndex((x) => x === f || base(x) === base(f))).filter((i) => i >= 0).map((i) => links.indexOf(items[i])).filter((i) => i >= 0)
    return at.length ? [{ label: v.label.trim().slice(0, 80), files: [...new Set(at)], ...(v.recommended === true ? { recommended: true as const } : {}) }] : []
  })
  if (out.filter((o) => o.recommended).length > 1) for (const o of out.slice(1)) delete o.recommended
  return out.length >= 2 && out.length <= 6 ? out : undefined
}

/** the stop's board: each show still waiting is a group (its title and what it said), or the agent's own groups inside
 *  it; one show with no groups of its own needs none. Files by their index among the stop's items. */
export function boardOf(shows: Show[], items: string[]): { groups: { title: string; says?: string; files: number[] }[] } | undefined {
  const at = (id: string) => items.indexOf(id)
  const groups = shows.flatMap((w) =>
    w.groups?.length
      ? w.groups.map((g) => ({ title: shows.length > 1 ? `${w.title}: ${g.title}`.slice(0, 80) : g.title, ...(g.says ? { says: g.says } : {}), files: g.files.map(at).filter((i) => i >= 0) }))
      : shows.length > 1 ? [{ title: w.title.slice(0, 80), ...(w.summary ? { says: w.summary.replace(/\s+/g, " ").slice(0, 280) } : {}), files: w.files.map(at).filter((i) => i >= 0) }] : [],
  ).filter((g) => g.files.length)
  return groups.length ? { groups } : undefined
}
interface Entry {
  ws: string
  inbox: string
  /** v2's item id and project, which the session knows it by (the newest show's, in a folder's project) */
  item: string
  place: string
  title: string
  /** reports whose answer has gone to the inbox */
  sent: number
  /** a folder's project: the shows waiting in it since its last approval, oldest first */
  shows?: Show[]
  /** a folder's project: the files its newest stop links, in order (a comment's `media` is an index into them) */
  order?: string[]
}
interface State {
  version: 1
  projects: Record<string, Entry>
  /** per workspace, the library folder shown files are filed in */
  folders: Record<string, { library: string; folder: string }>
  /** every shown project's item, past its end too (a project in Done is still looked at): the review draws the item's
   *  own view (its player, its game, its questions) */
  views?: Record<string, { item: string; place: string; ws?: string; inbox?: string }>
  /** the client each folder's work is filed under (clients.ts), by "<v2 workspace>/<client key>" */
  clients?: Record<string, string>
  /** each folder's own project, by "<local workspace> <v2 workspace>/<folder>", past its approval too */
  folderProjects?: Record<string, string>
}
const VIEWS = 500
/** the most files one stop shows (raea-platform project-shown.ts MAX_ITEMS) */
const MAX_FILES = 12
/** shown kinds the review's own player draws (board-simple review.js PLAYER_DRAWS, less the composition, which is its
 *  editor's): these gather in their folder's one project */
const GATHERED = new Set(["watch", "look", "listen"])

/** every file a show names: its own, and its questions' and choices' previews */
export function filesOf(b: ShowBody): string[] {
  const own = Array.isArray(b.files) ? b.files.map(String) : []
  const qs = Array.isArray(b.questions) ? (b.questions as { preview?: unknown; choices?: { preview?: unknown }[] }[]) : []
  const previews = qs.flatMap((q) => [q?.preview, ...(Array.isArray(q?.choices) ? q.choices.map((c) => c?.preview) : [])]).filter((f): f is string => typeof f === "string")
  return [...new Set([...own, ...previews])].filter((f) => path.isAbsolute(f) && existsSync(f)).slice(0, 12)
}

/** what the stop says: its question(s) with their choices, and what the session asked */
export function summaryOf(b: ShowBody): string {
  const lines: string[] = []
  const choices = (cs: unknown) => (Array.isArray(cs) ? cs.map((c) => (typeof c === "string" ? c : typeof (c as { label?: unknown })?.label === "string" ? (c as { label: string }).label : "")).filter(Boolean) : [])
  if (typeof b.question === "string" && b.question.trim()) {
    lines.push(b.question.trim())
    const cs = choices(b.choices)
    if (cs.length) lines.push(...cs.map((c) => `- ${c}`))
  }
  for (const q of Array.isArray(b.questions) ? (b.questions as { ask?: unknown; choices?: unknown }[]) : []) {
    if (typeof q?.ask !== "string") continue
    lines.push(q.ask.trim(), ...choices(q.choices).map((c) => `- ${c}`))
  }
  if (typeof b.ask === "string" && b.ask.trim()) lines.push(b.ask.trim())
  return lines.join("\n").slice(0, 4000)
}

export function shownRoutes(o: { cloud: () => Promise<LocalCloud>; dir: string; root: () => Promise<string>; log?: (l: string) => void }) {
  const stateFile = path.join(o.dir, "shown.json")
  const read = (): State => {
    try {
      return JSON.parse(readFileSync(stateFile, "utf8")) as State
    } catch {
      return { version: 1, projects: {}, folders: {} }
    }
  }
  let state = read()
  const save = () => writeFile(stateFile, JSON.stringify(state, null, 2))

  interface Where {
    ws: string
    library?: string
    /** the workspace's folder on disk, its id as the migration keys it, and its projects (.raea/workspace) */
    disk?: { dir: string; v2id: string; projects: { name: string; keys: Record<string, string> }[] }
    moved?: Moved
  }
  /** the local workspace v2's workspace (by its name or folder) was moved into, and its library; else This Mac's */
  async function workspaceFor(name: string): Promise<Where> {
    let moved: Moved | undefined
    try {
      moved = JSON.parse(readFileSync(path.join(o.dir, "migrated.json"), "utf8")) as Moved
    } catch {}
    const root = await o.root()
    for (const folder of existsSync(root) ? readdirSync(root) : []) {
      const f = path.join(root, folder, ".raea", "workspace")
      if (!existsSync(f)) continue
      const { ws, projects } = readWorkspaceFile(readFileSync(f, "utf8"))
      if ((ws.name || folder) !== name && folder !== name) continue
      const v2id = ws.id ?? `folder:${folder}`
      const disk = { dir: path.join(root, folder), v2id, projects }
      const local = moved?.workspaces[v2id]
      return local ? { ws: local, library: moved!.libraries[`${v2id}/library`], disk, moved } : { ws: HOME, disk, moved }
    }
    return { ws: HOME, moved }
  }

  /** the client a folder's shown work is filed under (clients.ts): the one it names, else its tree's own */
  async function clientFor(w: Where, project: string, call: ReturnType<typeof cloudApi>["call"]): Promise<string | null> {
    if (!w.disk) return null
    const n = clientNameOf(w.disk.dir, w.disk.projects, project)
    if (!n) return null
    const key = `${w.disk.v2id}/${n.named ? `client:${n.name.toLowerCase()}` : n.top}`
    // (the migration's, for a workspace it moved in, where it's that workspace's own)
    const known = state.clients?.[key] ?? (w.ws !== HOME ? w.moved?.clients[key] : undefined)
    const id = await clientNamed(call, w.ws, n.name, known)
    if (id !== state.clients?.[key]) {
      state.clients = { ...state.clients, [key]: id }
      await save()
    }
    return id
  }

  return {
    /** the show made a project waiting in v3; undefined for one with nothing to show there */
    async post(b: ShowBody, s: Shown): Promise<{ project: string; workspace: string } | undefined> {
      const files = filesOf(b)
      const summary = summaryOf(b)
      if (!files.length && !summary) return undefined
      const api = cloudApi(await o.cloud())
      const where = await workspaceFor(s.workspace)
      const { ws, library } = where
      let at = state.folders[ws]
      if (!at) {
        const lib = library ?? (await api.call<{ id: string }>(ws, "POST", "/v1/libraries", { name: "Shown in raea", source: { kind: "raea" } })).id
        const folder = (await api.call<{ id: string }>(ws, "POST", "/v1/folders", { library: lib, name: `Shown ${new Date().toISOString().slice(0, 10)}` })).id
        at = state.folders[ws] = { library: lib, folder }
        await save()
      }
      const place = `${s.workspace}/${s.project}`
      const replaces = typeof b.replaces === "string" ? b.replaces : undefined
      const inbox = path.basename(s.inbox, ".jsonl")
      // a question, or options to choose from, is answered: a project of its own, never gathered into the folder's
      const asks = typeof b.question === "string" || (Array.isArray(b.questions) && b.questions.length > 0) || b.intent === "choose"
      const gathered = s.kind === "item" && GATHERED.has(s.type) && !asks && files.length > 0
      const folderKey = `${ws} ${place}`
      let project: { id: string; status: string; client: string | null } | undefined
      let waiting: Show[] = []
      /** the folder's project's reports before this show: answers to those went out before it was approved */
      let answered = 0
      if (gathered) {
        // the folder's own project, whatever it's at: waiting, being worked on, or approved (it waits again)
        const known = state.folderProjects?.[folderKey]
        const cur = known ? await api.call<{ status: string; client?: string | null; reports?: unknown[] }>(ws, "GET", `/v1/projects/${known}`).catch(() => undefined) : undefined
        if (known && cur && cur.status !== "stopped" && cur.status !== "failed") {
          project = { id: known, status: cur.status, client: cur.client ?? null }
          answered = cur.reports?.length ?? 0
          const e = state.projects[known]
          const was = e ? (e.shows ?? [{ item: e.item, inbox: e.inbox, title: e.title, summary: "", files: [] }]) : []
          // the show it replaces (`--replaces`, else its session's same title) gives up its place
          waiting = cur.status === "done" ? [] : was.filter((w) => !(replaces ? w.item === replaces : w.inbox === inbox && w.title === s.title))
        }
      } else {
        // the same project at its next version: the item `--replaces` names, whichever session showed it (a session that
        // restarted, or another one carrying the work on, made a second project and left the first Working for good:
        // 11-27), else one this session showed under the same title; its answers go to the inbox of the session showing
        // it now
        const open = Object.entries(state.projects).filter(([, e]) => e.ws === ws && e.place === place && !e.shows)
        const again = (replaces ? open.find(([, e]) => e.item === replaces) : undefined) ?? open.find(([, e]) => e.inbox === inbox && e.title === s.title)
        if (again) {
          const cur = await api.call<{ status: string; client?: string | null }>(ws, "GET", `/v1/projects/${again[0]}`).catch(() => undefined)
          if (cur?.status === "working") project = { id: again[0], status: cur.status, client: cur.client ?? null }
        }
      }
      // the folder's client (Shane 11-24: raea cloud's tags, not v2's folders), its files filed under it too; a project
      // shown again keeps the client it has (one shown before folders had clients has none)
      const client = project ? project.client : await clientFor(where, s.project, api.call).catch((e) => (o.log?.(`shown: no client for ${place}: ${(e as Error).message}`), null))
      const mine: string[] = []
      for (const f of files) mine.push(await api.file(ws, f, { ...at, client }))
      const fyi = b.intent === "fyi"
      const own = groupsOf(b.groups, files, mine)
      const show: Show = { item: s.id, inbox, title: s.title, summary, files: mine, ...(fyi ? { fyi } : {}), ...(own ? { groups: own } : {}) }
      // a folder's project shows every file still waiting in it, the newest last, at most a stop's worth
      if (gathered) {
        waiting = [...waiting, show]
        while (waiting.length > 1 && waiting.flatMap((w) => w.files).length > MAX_FILES) waiting = waiting.slice(1)
      }
      const items = gathered ? [...new Set(waiting.flatMap((w) => w.files))].slice(-MAX_FILES) : mine
      const title = gathered ? s.project : s.title
      const said = gathered && waiting.length > 1 ? waiting.map((w) => (w.summary ? `${w.title}: ${w.summary}` : w.title)).join("\n").slice(0, 4000) : summary
      const poster = String((b.by as { name?: unknown } | undefined)?.name ?? "") || "a session outside raea"
      // only looked at when everything waiting in it was shown only to be looked at; one version to approve makes it one
      const shows = gathered ? waiting : [show]
      const board = boardOf(shows, items)
      const options = b.intent === "choose" && !gathered ? optionsOf(b.options, files, mine, items) : undefined
      const intent = options ? "choose" : shows.every((w) => w.fyi) ? "fyi" : undefined
      const out = await api.call<{ project: { id: string } }>(ws, "POST", "/v1/projects/shown", { title, summary: said, items, poster, ...(intent ? { intent } : {}), ...(options ? { options } : {}), ...(board ? { groups: board } : {}), ...(project ? { project: project.id } : client ? { client } : {}) })
      const id = out.project.id
      const was = state.projects[id]
      state.projects[id] = { ws, inbox, item: s.id, place, title, sent: was?.sent ?? answered, ...(gathered ? { shows: waiting, order: items } : {}) }
      if (gathered) state.folderProjects = { ...state.folderProjects, [folderKey]: id }
      const { [id]: _was, ...views } = state.views ?? {}
      state.views = Object.fromEntries([...Object.entries(views), [id, { item: s.id, place, ws, inbox }] as const].slice(-VIEWS))
      await save()
      o.log?.(`shown ${s.title} -> ${ws}/${id}`)
      return { project: id, workspace: ws }
    },

    /** a shown project's item as its session posted it, whole (host/feed-items.ts); undefined for another project, or
     *  one whose item or folder is gone */
    async viewOf(project: string, dirOf: (workspace: string, project: string) => Promise<string | null>): Promise<Record<string, unknown> | undefined> {
      const at = state.views?.[project] ?? state.projects[project]
      if (!at) return undefined
      const cut = at.place.indexOf("/")
      const [workspace, folder] = [at.place.slice(0, cut), at.place.slice(cut + 1)]
      const dir = await dirOf(workspace, folder)
      if (!dir) return undefined
      try {
        // a composition is shown by its id (its path in the project, never a feed item's): it opens in its editor
        // (v3/places.tsx)
        const c = /^i-/.test(at.item) ? undefined : compositionsIn(dir).compositions.find((c) => c.id === at.item)
        if (c) return { type: "composition", id: c.id, title: c.name, root: dir, workspace, project: folder }
        const item = whole(JSON.parse(readFileSync(fileOf(dir, at.item), "utf8")))
        return item ? { ...item, workspace, project: folder } : undefined
      } catch {
        return undefined
      }
    },

    /** the inbox of the session that showed a project (the Inbox's connected sessions, and "Move this into raea?"):
     *  kept while it waits, and after, in the last few shown */
    inboxOf(project: string): string | undefined {
      const e = state.projects[project]
      return e?.shows?.[0]?.inbox ?? e?.inbox ?? state.views?.[project]?.inbox
    },

    /** the project a shown item became, newest first (its raea:// link names the item: `raea show --open`) */
    projectOf(item: string, inProject?: string): { project: string; workspace: string } | undefined {
      for (const [project, v] of Object.entries(state.views ?? {}).reverse()) {
        const workspace = v.ws ?? state.projects[project]?.ws
        if (v.item === item && workspace && (!inProject || v.place.endsWith(`/${inProject}`))) return { project, workspace }
      }
      return undefined
    },

    /** a shown question answered (or an artifact's result sent) in its own view: the answer has gone to the session's
     *  inbox, so its project is settled with it, and forward() sends nothing more for that stop */
    async settle(item: string, text: string): Promise<boolean> {
      const at = Object.entries(state.projects).find(([, e]) => e.item === item || e.shows?.some((w) => w.item === item))
      if (!at) return false
      const [id, e] = at
      const api = cloudApi(await o.cloud())
      const t = await api.call<{ status: string; reports?: unknown[] }>(e.ws, "GET", `/v1/projects/${id}`)
      if (t.status !== "needs_you") return false
      const was = e.sent
      e.sent = t.reports?.length ?? was
      try {
        await api.call(e.ws, "POST", `/v1/projects/${id}/decide`, { approve: true, note: text.slice(0, 4000) })
      } catch (err) {
        e.sent = was
        throw err
      }
      await save()
      return true
    },

    /** answers given in raea's review since the last look, each sent to its session's inbox once */
    async forward(): Promise<number> {
      const open = Object.entries(state.projects)
      if (!open.length) return 0
      const api = cloudApi(await o.cloud())
      let n = 0
      for (const [id, e] of open) {
        const t = await api.call<{ status: string; reports?: { answer?: string; note?: string; step?: string; choice?: number; options?: { label: string }[] }[] }>(e.ws, "GET", `/v1/projects/${id}`).catch(() => undefined)
        if (!t) continue
        const reports = t.reports ?? []
        for (let i = e.sent; i < reports.length; i++) {
          const r = reports[i]
          // not answered yet; an earlier one never will be (another show came before the person answered it)
          if (!r.answer) {
            if (i === reports.length - 1) break
            e.sent = i + 1
            continue
          }
          type C = { id: string; body?: string; text?: string; at?: unknown; report?: number; media?: number | null }
          const comments = await api.call<{ data?: C[] }>(e.ws, "GET", `/v1/projects/${id}/comments`).then((c) => c?.data ?? []).catch((): C[] => [])
          const [, project] = e.place.split("/")
          const shows = e.shows ?? [{ item: e.item, inbox: e.inbox, title: e.title, summary: "", files: [] }]
          // a pick among the options (raea show --choose): the option's name, as the session gave it
          const chose = r.answer === "approved" && typeof r.choice === "number" ? r.options?.[r.choice]?.label : undefined
          for (const w of shows) {
            // a comment on one of this show's files, or on the version as a whole; another show's are its own
            const its = e.shows ? comments.filter((c) => c.report !== undefined && c.report !== i ? false : c.media == null || w.files.includes(e.order?.[c.media] ?? "")) : comments
            sendToInbox(w.inbox, {
              item: w.item,
              project,
              title: w.title,
              // seen: a show only to be looked at, looked at (Got it); the session needn't do anything
              kind: r.answer === "seen" ? "seen" : r.answer === "approved" ? "answer" : its.length ? "edits" : "note",
              text: r.answer === "seen" ? `Seen${r.note ? `: ${r.note}` : ""}` : chose !== undefined ? `Chose "${chose}"` : r.answer === "approved" ? `Approved${r.note ? `: ${r.note}` : ""}` : (r.note ?? ""),
              ...(chose !== undefined ? { choice: chose } : {}),
              ...(its.length ? { comments: its.map((c) => ({ id: c.id, text: c.body ?? c.text ?? "", kind: "note", ...(c.at ? { at: c.at } : {}) })) } : {}),
            })
          }
          e.sent = i + 1
          n++
        }
        // ended: approved (or stopped), nothing more will come
        if (t.status === "done" || t.status === "stopped" || t.status === "failed") delete state.projects[id]
      }
      if (n || open.length !== Object.keys(state.projects).length) await save()
      return n
    },
  }
}
