// v2's workspaces moved into the Mac's own raea cloud (docs/app-v3.md phase 3): every workspace folder under raea.root
// becomes a local workspace of the same name, and what it held becomes raea cloud's objects, made through the Worker's
// own API so they're exactly what raea cloud makes:
//   a project (projects/<name>, its feed) -> a finished project, imported (POST /v1/projects/import, as raea cloud's
//                                           scripts/migrate.ts moves one): what its feed showed (renders, stills,
//                                           sounds) filed as its deliveries, its assets as what it was made from, its
//                                           other feed items and its chats as its history
//   a subproject                          -> a project of its own: every project in a tree gets a client named for the
//                                           tree's top project and a board showing that client, so the board gathers
//                                           them as the folder did, and its history says which project it was inside
//   a chat (a session in the feed)        -> a line of its project's history, and its transcript filed with its files
//   an agent (<workspace>/agents/*.json)  -> an agent
//   a library (this Mac's, library/local.db) -> a library of the same name
//   a fingerprint (~/.raea/fingerprints/*) -> a fingerprint (reference board) in each workspace; its learned axes stay
//                                           where the Mac learned them (named in the state file)
// Nothing in v2's folders is changed or moved. A file is filed as an APFS clone (bucket.adopt), so the 35 GB of renders
// cost no second copy. It runs again safely: what moved is kept in <local cloud>/migrated.json and never made twice.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { titleOf as v2Title } from "../projects.ts"
import { clientNameOf, clientNamed } from "./clients.ts"
import type { LocalCloud } from "./run.ts"
import { cloudApi, HOME } from "./api.ts"
import { osWords } from "../../src/lib/machine.ts"

const MAX_EVENTS = 199
const MAX_ITEMS = 500

export interface Moved {
  version: 1
  workspaces: Record<string, string>
  projects: Record<string, string>
  agents: Record<string, string>
  libraries: Record<string, string>
  fingerprints: Record<string, { board: string; folder: string }>
  clients: Record<string, string>
  boards: Record<string, string>
  done_at?: string
}

export interface MigrateReport {
  workspaces: number
  projects: number
  files: number
  skipped: string[]
}

/** v2's .raea/workspace (git-config style): its [workspace] keys and each [project "name"]'s */
export function readWorkspaceFile(text: string): { ws: Record<string, string>; projects: { name: string; keys: Record<string, string> }[] } {
  const ws: Record<string, string> = {}
  const projects: { name: string; keys: Record<string, string> }[] = []
  let at: Record<string, string> | null = null
  for (const line of text.split("\n")) {
    const sec = /^\s*\[(\w+)(?:\s+"(.*)")?\]\s*$/.exec(line)
    if (sec) {
      at = sec[1] === "workspace" ? ws : sec[1] === "project" && sec[2] ? (projects.push({ name: sec[2], keys: {} }), projects.at(-1)!.keys) : null
      continue
    }
    const kv = /^\s*([\w.-]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (kv && at) at[kv[1]] = kv[2].replace(/\\"/g, '"')
  }
  return { ws, projects }
}

/** the top project of each one's tree (itself when it's inside none), following parent; a loop stops where it closes */
export function topOf(projects: { name: string; parent?: string }[]): Map<string, string> {
  const parent = new Map(projects.map((p) => [p.name, p.parent && p.parent !== p.name ? p.parent : undefined]))
  const out = new Map<string, string>()
  for (const p of projects) {
    let top = p.name
    const seen = new Set([top])
    for (let up = parent.get(top); up && parent.has(up) && !seen.has(up); up = parent.get(top)) seen.add((top = up))
    out.set(p.name, top)
  }
  return out
}

/** a Worker workspace id for a v2 workspace's name: lowercase, [a-z0-9-], not the Mac's own */
export function workspaceId(name: string, taken: Set<string>): string {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 26) || "workspace").replace(/^default$/, "default-v2")
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

const SOUND = /\.(wav|mp3|m4a|aac|flac|ogg)$/i
const MEDIA = /\.(mp4|mov|webm|m4v|png|jpe?g|gif|webp|avif|svg|pdf|wav|mp3|m4a|aac|flac|ogg|glb)$/i

type FeedItem = { id: string; type?: string; title?: string; when?: string; started?: string; said?: string; did?: string; asked?: string; media?: { path?: string; storage?: string }[]; outside?: { harness?: string } }

const time = (s: string | undefined) => {
  const n = s ? Date.parse(s) : NaN
  return Number.isFinite(n) && n > Date.UTC(2020, 0, 1) && n < Date.now() + 60_000 ? n : undefined
}
const walk = (d: string): string[] =>
  existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() || e.name.startsWith(".") ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []

export async function migrateV2(o: {
  cloud: LocalCloud
  /** raea.root: the folder v2's workspaces are in */
  root: string
  /** v2's media folder (feed items' media paths are under it) */
  media?: string
  /** v2's chat transcripts and fingerprints, and this Mac's library database */
  raeaHome?: string
  log?: (line: string) => void
}): Promise<MigrateReport> {
  const raeaHome = o.raeaHome ?? path.join(os.homedir(), ".raea")
  const media = o.media ?? path.join(raeaHome, "feed", "media")
  const log = o.log ?? (() => {})
  const stateFile = path.join(o.cloud.dir, "migrated.json")
  const moved: Moved = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { version: 1, workspaces: {}, projects: {}, agents: {}, libraries: {}, fingerprints: {}, clients: {}, boards: {} }
  const save = () => writeFile(stateFile, JSON.stringify(moved, null, 1))
  const report: MigrateReport = { workspaces: 0, projects: 0, files: 0, skipped: [] }

  const api = cloudApi(o.cloud)
  const call = api.call
  /** a file filed in a library folder as a clone: the item's id (api.ts) */
  const file = async (ws: string, src: string, at: { library: string; folder: string; name?: string; client: string | null }) => {
    const id = await api.file(ws, src, at)
    report.files++
    return id
  }

  // the person's fingerprints and this Mac's libraries, made in every workspace below
  const fpRoot = path.join(raeaHome, "fingerprints")
  const fingerprints = existsSync(fpRoot) ? readdirSync(fpRoot).filter((n) => existsSync(path.join(fpRoot, n, "fingerprint.json"))) : []
  let libraries: { id: string; name: string }[] = []
  try {
    const db = new DatabaseSync(path.join(raeaHome, "library", "local.db"), { readOnly: true })
    libraries = db.prepare("SELECT id, name FROM libraries").all() as { id: string; name: string }[]
    db.close()
  } catch {
    // no library database on this Mac
  }
  const transcripts = existsSync(path.join(raeaHome, "sessions")) ? readdirSync(path.join(raeaHome, "sessions")).filter((n) => n.endsWith(".jsonl")) : []

  const folders = existsSync(o.root) ? readdirSync(o.root).filter((n) => existsSync(path.join(o.root, n, ".raea", "workspace"))) : []
  const taken = new Set([HOME, ...Object.values(moved.workspaces)])
  for (const folder of folders) {
    const wsDir = path.join(o.root, folder)
    const { ws: meta, projects } = readWorkspaceFile(readFileSync(path.join(wsDir, ".raea", "workspace"), "utf8"))
    const v2id = meta.id ?? `folder:${folder}`
    const name = meta.name || folder
    let ws = moved.workspaces[v2id]
    if (!ws) {
      ws = workspaceId(name, taken)
      taken.add(ws)
      await call(HOME, "POST", "/v1/workspaces", { id: ws, name })
      moved.workspaces[v2id] = ws
      await save()
      log(`workspace ${name} -> mac-${ws}`)
    }
    report.workspaces++
    const k = (s: string) => `${v2id}/${s}`

    for (const fp of fingerprints)
      if (!moved.fingerprints[k(`fp:${fp}`)]) {
        const b = await call<{ id: string }>(ws, "POST", "/v1/references/boards", { name: fp, kind: "concept" }).catch((e: Error) => (report.skipped.push(`fingerprint ${fp} in ${name}: ${e.message}`), null))
        if (b) moved.fingerprints[k(`fp:${fp}`)] = { board: b.id, folder: path.join(fpRoot, fp) }
      }
    for (const l of libraries)
      if (!moved.libraries[k(`lib:${l.id}`)]) moved.libraries[k(`lib:${l.id}`)] = (await call<{ id: string }>(ws, "POST", "/v1/libraries", { name: l.name, source: { kind: "raea" } })).id

    const agentsDir = path.join(wsDir, "agents")
    for (const f of existsSync(agentsDir) ? readdirSync(agentsDir).filter((n) => n.endsWith(".json")) : []) {
      const a = JSON.parse(readFileSync(path.join(agentsDir, f), "utf8")) as { id?: string; name?: string; role?: string; instructions?: string }
      const key = k(`agent:${a.id ?? f}`)
      if (moved.agents[key] || !a.name) continue
      const job = [a.role, a.instructions].filter((s) => typeof s === "string" && s.trim()).join("\n\n")
      moved.agents[key] = (await call<{ id: string }>(ws, "POST", "/v1/agents", { name: a.name, ...(job ? { job } : {}) })).id
    }
    await save()

    // the workspace's library: a folder per project holds what it made and what it was made from
    let library = moved.libraries[k("library")]
    if (!library) {
      library = (await call<{ id: string }>(ws, "POST", "/v1/libraries", { name: `${name} (raea app)`, source: { kind: "raea" } })).id
      moved.libraries[k("library")] = library
      await save()
    }

    const tops = topOf(projects.map((p) => ({ name: p.name, parent: p.keys.parent })))
    const trees = new Map<string, number>()
    for (const t of tops.values()) trees.set(t, (trees.get(t) ?? 0) + 1)
    // what v2's sidebar called it: its brief's title, else its name (host/projects.ts)
    const titleOf = (n: string) => {
      const p = projects.find((x) => x.name === n)
      return ((p?.keys.path && v2Title(path.join(wsDir, p.keys.path))) || n).slice(0, 200)
    }
    // a folder's name is its project's title, with its name too where two projects share a title
    const folderNames = new Set<string>()
    const folderName = (n: string) => {
      const t = titleOf(n).slice(0, 80)
      const name = folderNames.has(t.toLowerCase()) ? `${t} (${n})`.slice(0, 100) : t
      folderNames.add(name.toLowerCase())
      return name
    }

    for (const p of projects) {
      const pkey = k(`project:${p.keys.id ?? p.name}`)
      if (moved.projects[pkey]) continue
      const dir = p.keys.path ? path.join(wsDir, p.keys.path) : ""
      if (!dir || !existsSync(dir)) {
        report.skipped.push(`${name}/${p.name}: its folder isn't here`)
        continue
      }
      // its client (clients.ts): the one its folder names, else a tree's (its top project's), made with a board showing
      // it; a lone project naming none stays without one
      const top = tops.get(p.name)!
      const named = clientNameOf(wsDir, projects, p.name)
      let client: string | undefined
      if (named?.named || (trees.get(top) ?? 0) > 1) {
        const key = named?.named ? k(`client:${named.name.toLowerCase()}`) : k(top)
        client = moved.clients[key]
        if (!client) {
          client = await clientNamed(call, ws, named?.named ? named.name : titleOf(top))
          moved.clients[key] = client
          await save()
        }
      }

      const fid = (await call<{ id: string }>(ws, "POST", "/v1/folders", { library, name: folderName(p.name) })).id
      const feedDir = path.join(dir, ".raea", "feed")
      const items = (existsSync(feedDir) ? readdirSync(feedDir).filter((n) => n.endsWith(".json")) : [])
        .flatMap((n) => {
          try {
            return [JSON.parse(readFileSync(path.join(feedDir, n), "utf8")) as FeedItem]
          } catch {
            return []
          }
        })
        .sort((a, b) => (time(a.when ?? a.started) ?? 0) - (time(b.when ?? b.started) ?? 0))

      const events: { at: number; text: string }[] = []
      const parent = p.keys.parent && p.keys.parent !== p.name ? p.keys.parent : undefined
      const deliveries: string[] = []
      const sources: string[] = []
      const filed = new Set<string>()
      const room = () => deliveries.length + sources.length < MAX_ITEMS
      for (const it of items) {
        const at = time(it.when ?? it.started)
        const files = (it.media ?? []).filter((m) => m.path && m.storage !== "remote").map((m) => path.join(media, m.path!.replace(/^\/?media\//, "")))
        const here = files.filter((f) => f.startsWith(media + path.sep) && existsSync(f) && statSync(f).isFile() && !filed.has(f))
        if (here.length) {
          for (const f of here) {
            if (!room()) break
            filed.add(f)
            deliveries.push(await file(ws, f, { library, folder: fid, client: client ?? null, name: `${it.title ? `${it.title.replace(/[/\\]/g, "-").slice(0, 80)} ` : ""}${path.basename(f)}` }))
          }
          continue
        }
        if (files.length) report.skipped.push(osWords(`${name}/${p.name}: ${it.title ?? it.id}'s file isn't on this Mac`))
        // what isn't a file: a line of its history (a chat says who it was with, what it last said)
        const text = it.type === "session" ? `Chat with ${it.outside?.harness ?? "an agent"}: ${it.title ?? ""}${it.said ? `. ${it.said}` : ""}` : `${it.type ?? "item"}: ${it.title ?? it.asked ?? it.id}`
        if (at) events.push({ at, text: text.replace(/\s+/g, " ").slice(0, 300) })
      }
      // its chats' transcripts (sessions/<id>-<project>.jsonl), and its assets
      for (const t of transcripts.filter((n) => n.endsWith(`-${p.name}.jsonl`))) if (room()) sources.push(await file(ws, path.join(raeaHome, "sessions", t), { library, folder: fid, client: client ?? null, name: `chat ${t}` }))
      const assets = walk(path.join(dir, "assets")).filter((f) => MEDIA.test(f) || SOUND.test(f))
      let unfiled = 0
      for (const f of assets) if (room()) sources.push(await file(ws, f, { library, folder: fid, client: client ?? null }))
      else unfiled++
      // its deliveries are all filed (they come first); what didn't fit is its assets, still in its folder: its history says so
      if (unfiled) {
        report.skipped.push(`${name}/${p.name}: only its first ${MAX_ITEMS} files were filed (${unfiled} more assets are in its folder)`)
        events.push({ at: Date.now(), text: osWords(`${unfiled} more of its assets weren't filed in its library: they're in its folder on this Mac, ${dir}`) })
      }

      const times = [...items.map((i) => time(i.when ?? i.started)), ...events.map((e) => e.at)].filter((n): n is number => !!n)
      const created = Math.min(...times, statSync(dir).birthtimeMs)
      const delivered = Math.max(created, ...times)
      if (parent) events.unshift({ at: created, text: `Was inside ${titleOf(parent)} in the raea app` })
      const imported = await call<{ project: { id: string } }>(ws, "POST", "/v1/projects/import", {
        title: titleOf(p.name),
        input: `Moved from the raea app: ${name}/${p.keys.path}`,
        ...(client ? { client } : {}),
        created_at: Math.round(created),
        delivered_at: Math.round(delivered),
        events: events.slice(-MAX_EVENTS),
        origin: `the raea app (${name}/${p.keys.path})`.slice(0, 120),
        deliveries,
        sources,
        repo: false,
      })
      moved.projects[pkey] = imported.project.id
      report.projects++
      await save()
      log(`${name}/${p.name} -> ${imported.project.id} (${deliveries.length} delivered, ${sources.length} sources, ${events.length} history)`)
    }
  }
  moved.done_at = new Date().toISOString()
  await save()
  return report
}
