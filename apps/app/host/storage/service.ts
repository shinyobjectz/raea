// Settings › Storage (raea docs/platform.feature, "I choose where my files live"): a picture of this computer and raea's
// cloud, how much of this computer raea may use (the slider, or keep everything: the home copy), and per project, keep it
// here, keep it in the cloud only, or follow the slider. Below the line, files raea's storage holds leave this computer
// as their LFS pointers (lfs.ts), least used first (policy.ts), never one the project's code names (refs.ts), and
// come back when they're opened (back.ts). Free keeps nothing in raea's cloud, so nothing leaves on Free.
// POST /host/storage {op, ...}:
//   status {projects: [{project, workspace, name}]}  -> the picture: this computer, the cloud, devices, each project
//   set {bytes?: number|null, home?: boolean, project?, mode?}  -> the picture after; makes room in the background
//   run                                         -> {freed, files, over}  make room now
//   back {project}                              -> {files}  everything of a project here again
//   usage {fresh?}                              -> every byte raea keeps on this computer, by place (usage.ts)
//   files {project, workspace?, max?}           -> each media file's cloud state, with totals (files.ts)
//   sync {project, workspace?}                  -> the project's media committed and sent now: {ok, files} or {ok: false, code, error}
//        (11-29: `files` and `sync` have no caller in the page since Settings became one page (#115): Sync now has no
//        button, and v3's local workspaces (local-cloud/) aren't Git folders this reaches. Kept for agents' storage_status
//        and until sync for local workspaces is decided; see docs/storage.md "Where it stands")
//   plan {id?}                                  -> the dry run of old and unused files (plan.ts), with its id; one by its id
//   trash {plan, paths, ask?}                   -> the ticked paths moved to the Trash, each checked again (trash.ts)
//   restore {paths?}                            -> files back from raea's holding folder
//   ask {plan, paths, agent, why?}              -> an agent's request to move those, waiting for the person's yes
//   drop {ask}                                  -> the person keeps them: the request goes
//   log                                         -> the moves so far, newest first
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { API } from "../auth.ts"
import { disk } from "../billing.ts"
import { existingProjectDir } from "../projects.ts"
import { usedTimes } from "./back.ts"
import { bringBack, changed, hasRemote, letGo, lfsFiles, remoteHas, topOf, type LfsFile } from "./lfs.ts"
import { plan, type Candidate, type Mode } from "./policy.ts"
import { named, sourceText } from "./refs.ts"
import { projectFiles, pushError, type ProjectFiles } from "./files.ts"
import { makePlan, planById } from "./plan.ts"
import { readLog, restore, trash } from "./trash.ts"
import { usage } from "./usage.ts"
import { osWords } from "../../src/lib/machine.ts"

export const STATE_FILE = () => process.env.RAEA_STORAGE_FILE ?? path.join(homedir(), ".raea", "storage.json")

export interface State {
  /** how much raea's files may take on this computer; null: no limit */
  bytes: number | null
  home: boolean
  modes: Record<string, Mode>
  /** the projects the page last named, by id: their folders, so making room runs without the page */
  projects: Record<string, { dir: string; name: string }>
  last?: { at: number; freed: number; files: number; over: number; error?: string }
  /** agents' requests to move a plan's files to the Trash, each waiting for the person's yes */
  asks?: Ask[]
}

export interface Ask {
  id: string
  at: number
  agent: string
  plan: string
  paths: string[]
  bytes: number
  why?: string
}

/** What the host gives the service besides a token: committing and sending a project (repo.ts commit, signed in as
 *  the person), and a project's folder by workspace and id. */
export interface Deps {
  commit?: (dir: string, message: string) => Promise<unknown>
  dirOf?: (workspace: string | undefined, project: string) => Promise<string | null>
}

const EMPTY: State = { bytes: null, home: false, modes: {}, projects: {} }

export function readState(): State {
  try {
    return existsSync(STATE_FILE()) ? { ...EMPTY, ...(JSON.parse(readFileSync(STATE_FILE(), "utf8")) as Partial<State>) } : { ...EMPTY }
  } catch {
    return { ...EMPTY }
  }
}

function writeState(s: State) {
  mkdirSync(path.dirname(STATE_FILE()), { recursive: true })
  writeFileSync(STATE_FILE(), JSON.stringify(s, null, 2))
}

const inside = (dir: string, top: string, f: LfsFile) => path.join(top, f.name).startsWith(dir + path.sep)

/** A project's LFS files, under its folder. */
async function filesOf(folder: string): Promise<{ top: string; dir: string; files: LfsFile[] } | null> {
  // Git answers with real paths (a symlinked ~/Studio, macOS's /var), so the folder is compared as one
  const dir = await realpath(folder).catch(() => folder)
  const top = await topOf(dir).catch(() => null)
  if (!top || !(await hasRemote(top))) return null
  return { top, dir, files: (await lfsFiles(top)).filter((f) => inside(dir, top, f)) }
}

export function storage(token: () => Promise<string | null>, deps: Deps = {}) {
  async function api<T>(p: string): Promise<T | null> {
    const t = await token()
    if (!t) return null
    const r = await fetch(`${API()}${p}`, { headers: { authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
    return r?.ok ? ((await r.json()) as T) : null
  }
  /** raea's cloud as this account has it: what's stored and the room it has (0 on Free), or null signed out or offline */
  const cloud = () => api<{ bytes?: number; used?: number; allowance?: number }>("/v1/storage/usage")

  let running: Promise<{ freed: number; files: number; over: number }> | null = null

  /** Lets go of what the slider and the projects' choices say may leave, once at a time. */
  function makeRoom() {
    running ??= (async () => {
      const s = readState()
      try {
        const c = await cloud()
        if (!c || !c.allowance) return record(s, { freed: 0, files: 0, over: 0 })
        const here: Candidate[] = []
        const tops = new Map<string, Set<string>>()
        for (const [project, p] of Object.entries(s.projects)) {
          const mode = s.modes[project] ?? "slider"
          const got = await filesOf(p.dir).catch(() => null)
          if (!got) continue
          if (mode === "here") {
            await bringBack(got.top, got.files.filter((f) => !f.here).map((f) => f.name)).catch(() => undefined)
            continue
          }
          const text = await sourceText(got.dir)
          const changes = tops.get(got.top) ?? (await changed(got.top))
          tops.set(got.top, changes)
          const used = usedTimes()
          for (const f of got.files.filter((x) => x.here)) {
            const abs = path.join(got.top, f.name)
            const when = used[abs] ?? (await stat(abs).catch(() => null))?.mtimeMs ?? 0
            here.push({ project, top: got.top, name: f.name, oid: f.oid, size: f.size, used: when, inUse: named(text, got.dir, abs), safe: !changes.has(f.name) })
          }
        }
        // the plan, then the server asked whether it holds what the plan lets go; what it doesn't hold stays
        const budget = { home: s.home, bytes: s.bytes ?? Infinity }
        let p = plan(here, s.modes, budget, Date.now())
        const byTop = new Map<string, Candidate[]>()
        for (const c of p.go) byTop.set(c.top, [...(byTop.get(c.top) ?? []), c])
        const held = new Set<string>()
        for (const [top, cs] of byTop) for (const oid of await remoteHas(top, cs.map((c) => ({ oid: c.oid, size: c.size })))) held.add(oid)
        if (p.go.some((c) => !held.has(c.oid))) p = plan(here.map((c) => (held.has(c.oid) || !p.go.includes(c) ? c : { ...c, safe: false })), s.modes, budget, Date.now())
        let freed = 0
        let files = 0
        for (const c of p.go.filter((x) => held.has(x.oid))) {
          freed += await letGo(c.top, { name: c.name, oid: c.oid, size: c.size, here: true })
          files++
        }
        return record(s, { freed, files, over: p.over })
      } catch (e) {
        return record(s, { freed: 0, files: 0, over: 0, error: (e as Error).message })
      }
    })().finally(() => (running = null))
    return running
  }

  function record(s: State, r: { freed: number; files: number; over: number; error?: string }) {
    writeState({ ...readState(), last: { at: Date.now(), ...r } })
    if (r.error) throw new Error(r.error)
    return r
  }

  async function status(b: { projects?: unknown }) {
    const s = readState()
    // the projects the page names: their folders found, kept so making room runs without it
    const asked = (Array.isArray(b.projects) ? b.projects : []).filter((p): p is { project: string; workspace?: string; name?: string } => typeof p?.project === "string").slice(0, 200)
    if (asked.length) {
      const found = await Promise.all(asked.map(async (p) => [p.project, await existingProjectDir(p.workspace, p.project).catch(() => null), p.name ?? p.project] as const))
      s.projects = Object.fromEntries(found.flatMap(([id, dir, name]) => (dir ? [[id, { dir, name }]] : [])))
      writeState(s)
    }
    const projects = await Promise.all(
      Object.entries(s.projects).map(async ([id, p]) => {
        const got = await filesOf(p.dir).catch(() => null)
        const sum = (fs: LfsFile[]) => fs.reduce((n, f) => n + f.size, 0)
        return { project: id, name: p.name, saved: !!got, mode: s.modes[id] ?? "slider", here: got ? sum(got.files.filter((f) => f.here)) : 0, away: got ? sum(got.files.filter((f) => !f.here)) : 0, files: got?.files.length ?? 0 }
      }),
    )
    const [c, devices, d] = await Promise.all([cloud(), api<{ devices: { id: string; name: string; kind: string; online: boolean; current?: boolean }[] }>("/v1/devices"), disk()])
    return {
      mac: { disk: d ?? null, raea: projects.reduce((n, p) => n + p.here, 0), bytes: s.bytes, home: s.home },
      cloud: c ? { used: c.used ?? c.bytes ?? 0, allowance: c.allowance ?? 0 } : null,
      devices: devices?.devices ?? [],
      projects,
      last: s.last ?? null,
      running: !!running,
      asks: s.asks ?? [],
    }
  }

  /** A project's folder: by its workspace when the asker names one, else as the page last named it. */
  async function dirFor(b: Record<string, unknown>): Promise<string> {
    const project = typeof b.project === "string" ? b.project : ""
    if (!project) throw new Error("Which project?")
    const dir = typeof b.workspace === "string" && b.workspace ? await (deps.dirOf ?? existingProjectDir)(b.workspace, project).catch(() => null) : (readState().projects[project]?.dir ?? null)
    if (!dir) throw new Error(osWords("That project isn't on this Mac."))
    return dir
  }

  /** Sync now: the project's changes committed and sent (repo.ts commit: media as LFS, then a push, whose LFS hook
   *  sends each new file to raea's storage), then each file's state as raea's storage has it. Paid plans only: Free
   *  keeps no media in raea's cloud. */
  async function sync(b: Record<string, unknown>): Promise<{ ok: true; files: ProjectFiles } | { ok: false; code: string; error: string; files: ProjectFiles | null }> {
    const dir = await dirFor(b)
    const c = await cloud()
    if (!c) return { ok: false, code: "signed_out", error: "Sign in to keep files in raea's cloud (Settings → Account).", files: await projectFiles(dir).catch(() => null) }
    if (!c.allowance) return { ok: false, code: "free", error: osWords("Free keeps media on this Mac only. Pro keeps them in raea's cloud too."), files: await projectFiles(dir).catch(() => null) }
    if (!deps.commit) throw new Error("This helper can't send projects.")
    try {
      await deps.commit(dir, "Sync media")
    } catch (e) {
      const why = pushError((e as Error).message)
      return { ok: false, code: why.code, error: why.message, files: await projectFiles(dir).catch(() => null) }
    }
    return { ok: true, files: await projectFiles(dir) }
  }

  /** An agent's request to move some of a plan to the Trash: kept until the person moves them or keeps them in
   *  Settings › Storage. Nothing moves here. */
  function askFor(b: Record<string, unknown>) {
    const plan = typeof b.plan === "string" ? planById(b.plan) : null
    if (!plan) throw new Error("No list by that id: call storage_plan first, and pass its id.")
    const paths = (Array.isArray(b.paths) ? b.paths : []).filter((p): p is string => typeof p === "string")
    const listed = new Map(plan.candidates.map((c) => [c.path, c]))
    const bad = paths.filter((p) => !listed.has(p))
    if (!paths.length) throw new Error("Which files? Pass paths from the list.")
    if (bad.length) throw new Error(`Not in that list: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}`)
    const s = readState()
    const ask: Ask = { id: `ask-${Date.now().toString(36)}`, at: Date.now(), agent: typeof b.agent === "string" ? b.agent : "an agent", plan: plan.id, paths, bytes: paths.reduce((n, p) => n + (listed.get(p)?.bytes ?? 0), 0), ...(typeof b.why === "string" && b.why.trim() ? { why: b.why.trim().slice(0, 300) } : {}) }
    writeState({ ...s, asks: [...(s.asks ?? []).filter((a) => a.agent !== ask.agent), ask] })
    return { asked: ask.id, files: paths.length, bytes: ask.bytes, waiting: "Nothing has moved. The person sees your list in Settings › Storage › Old and unused and moves it to the Trash, or keeps it." }
  }

  // making room runs by itself: a while after the host starts, then every hour
  const tick = () => void makeRoom().catch(() => undefined)
  if (process.env.RAEA_STORAGE_AUTO !== "0") {
    setTimeout(tick, 60_000).unref?.()
    setInterval(tick, 3600_000).unref?.()
  }

  const service = {
    async ask(b: Record<string, unknown>) {
      switch (b.op ?? "status") {
        case "status":
          return status(b)
        case "set": {
          const s = readState()
          if (b.bytes === null || (typeof b.bytes === "number" && b.bytes >= 0)) s.bytes = b.bytes as number | null
          if (typeof b.home === "boolean") s.home = b.home
          if (typeof b.project === "string" && (b.mode === "here" || b.mode === "cloud" || b.mode === "slider")) s.modes[b.project] = b.mode
          writeState(s)
          tick()
          return status({})
        }
        case "run":
          return makeRoom()
        case "back": {
          const p = typeof b.project === "string" ? readState().projects[b.project] : undefined
          if (!p) throw new Error(osWords("That project isn't on this Mac."))
          const got = await filesOf(p.dir)
          const away = got?.files.filter((f) => !f.here).map((f) => f.name) ?? []
          if (got) await bringBack(got.top, away)
          return { files: away.length }
        }
        case "usage":
          return usage(b.fresh === true)
        case "files":
          return projectFiles(await dirFor(b), { max: typeof b.max === "number" ? b.max : 200 })
        case "sync":
          return sync(b)
        case "plan": {
          // one made before (an agent's list, for the person to review), or a new one
          if (typeof b.id !== "string") return makePlan()
          const p = planById(b.id)
          if (!p) throw new Error("That list is gone: look for old files again.")
          return p
        }
        case "trash": {
          const plan = typeof b.plan === "string" ? planById(b.plan) : null
          if (!plan) throw new Error("That list is gone: look for old files again.")
          const paths = (Array.isArray(b.paths) ? b.paths : []).filter((p): p is string => typeof p === "string")
          if (!paths.length) throw new Error("Tick the files to move first.")
          // an agent's request, confirmed by the person's press here
          const ask = typeof b.ask === "string" ? readState().asks?.find((a) => a.id === b.ask) : undefined
          const r = await trash(plan, paths, ask ? `agent ${ask.agent}, confirmed by the person` : "person")
          if (ask) writeState({ ...readState(), asks: (readState().asks ?? []).filter((a) => a.id !== ask.id) })
          return r
        }
        case "restore":
          return restore((Array.isArray(b.paths) ? b.paths : undefined)?.filter((p): p is string => typeof p === "string"))
        case "ask":
          return askFor(b)
        case "drop":
          writeState({ ...readState(), asks: (readState().asks ?? []).filter((a) => a.id !== b.ask) })
          return { asks: readState().asks ?? [] }
        case "log":
          return { moves: readLog().reverse().slice(0, 200) }
        default:
          throw new Error(`no storage op ${String(b.op)}`)
      }
    },
    makeRoom,
  }
  current = service
  return service
}

export type Storage = ReturnType<typeof storage>
let current: Storage | null = null
/** The host's storage service (server.ts makes it), for agents' storage tools (agent.ts). */
export const storageService = (): Storage | null => current
