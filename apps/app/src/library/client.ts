import { useSyncExternalStore } from "react"

// The page's side of libraries (raea docs/libraries.feature): everything goes through the host's POST /host/library
// (host/library/service.ts), which talks to raea-api and indexes this machine's folders and drives.

export interface Source { id: string; library_id: string; kind: "folder" | "volume" | "cloud" | "drive"; root: string; label: string; online: boolean; here?: boolean; scanned_at?: number | null }
export interface HostLibrary { id: string; workspace: string; name: string; where?: "local" | "cloud"; created_by?: string | null; sources: Source[]; files: number; indexed: number }
export interface Request { id: string; library: string; path: string; by: string; at: number }
export interface Status { cloud?: boolean; model: { phase: string; progress?: number; error?: string }; queue: number; done: number; failed: number; errors: { file: string; error: string; at: number }[]; indexing: { file: string; step: string } | null; scanning?: { source: string; sent: number; of: number } | null; volumes: string[] }
export interface LibFile { path: string; source: string; source_kind: string; online: boolean; sha256: string; kind: "video" | "image" | "audio"; size: number; duration: number | null; width: number | null; height: number | null; tags: string[]; labels: string[]; indexed: boolean; thumb_url: string | null }
/** One of the cloud indexer's jobs (raea-api library/jobs.ts): a cloud or Drive file being indexed in raea's cloud */
export interface Job { id: string; sha256: string; name: string; status: "queued" | "sent" | "done" | "failed"; error: string | null; seconds: number | null }
export interface Hit { seg: number; sha256: string; t0: number; t1: number; score: number; matched: string[]; text: string; labels: string[]; thumb_url: string | null; local: string | null; file: { name: string; kind: string; tags?: string[]; locations: { label: string; path: string; here: boolean; online: boolean }[] } | null }

export async function ask<T = unknown>(op: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/host/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, ...body }) })
  const text = await res.text()
  // the host answers a failure with its message as plain text (host/server.ts reply)
  if (!res.ok) throw new Error(text || `host said ${res.status}`)
  return JSON.parse(text) as T
}

/** A library id the host's libraries made (raea-api's lib_, this machine's loc_; the fixtures' ids are short words):
 *  the page routes these to the real view. */
export const isHostLibrary = (id: string) => /^(lib|loc)[_-]/.test(id)

interface State {
  libraries: HostLibrary[]
  requests: Request[]
  status: Status | null
  error: string | null
  /** why raea's cloud libraries couldn't be listed this time (this computer's still are) */
  cloudError: string | null
  /** the host has answered since the page opened (until then `libraries` are the last ones seen, kept on this computer) */
  ready: boolean
}

/** while the indexer works or the counts move, and at rest (11-15: a library whose files never finished indexing kept
 *  this at 3 s for as long as the Library was open, each ask a raea-api round trip and a diskutil per drive) */
const BUSY_MS = 4000
const REST_MS = 12_000
const DOWN_MS = 30_000
const REQUESTS_MS = 4000

const remembered = (workspace: string): HostLibrary[] => {
  try {
    const v = JSON.parse(localStorage.getItem(`raea.libraries.${workspace}`) ?? "[]") as unknown
    return Array.isArray(v) ? (v as HostLibrary[]) : []
  } catch {
    return []
  }
}
const remember = (workspace: string, l: HostLibrary[]) => {
  try {
    localStorage.setItem(`raea.libraries.${workspace}`, JSON.stringify(l))
  } catch {
    // no storage: asked afresh next time
  }
}
const counts = (l: HostLibrary[]) => l.map((b) => `${b.id}:${b.files}:${b.indexed}`).join(",")

/** One poller per workspace, shared by every view that shows libraries (the Library's column and its pages agree on
 *  counts): the list, the indexer's state and agents' waiting folders, in one round every few seconds while something
 *  moves and every twelve at rest. The libraries last seen show at once while the first round is out. A round that
 *  changed nothing tells no one, so nothing draws again. `error` is set when the host can't be asked at all. */
function poller(workspace: string) {
  let state: State = { libraries: remembered(workspace), requests: [], status: null, error: null, cloudError: null, ready: false }
  const seen = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let round: Promise<void> | null = null
  const put = (s: Partial<State>) => {
    const next = { ...state, ...s }
    if (JSON.stringify(next) === JSON.stringify(state)) return
    state = next
    seen.forEach((f) => f())
  }
  // asked again while a round was out (a library just made, a folder just added): that round's answer may be from
  // before the change, so another follows it at once
  let again = false
  const tick = (): Promise<void> => {
    clearTimeout(timer)
    if (round) {
      again = true
      return round
    }
    round = (async () => {
      try {
        const [l, s, r] = await Promise.all([
          ask<{ libraries: HostLibrary[]; cloud_error?: string | null }>("list", { workspace }),
          ask<Status>("status"),
          ask<{ requests: Request[] }>("requests").catch(() => ({ requests: state.requests })),
        ])
        // raea's cloud didn't answer this time: its libraries as last seen stay (an open cloud library said it was gone)
        const libraries = l.cloud_error ? [...l.libraries, ...state.libraries.filter((x) => x.where === "cloud" && !l.libraries.some((y) => y.id === x.id))].sort((a, b) => a.name.localeCompare(b.name)) : l.libraries
        const moved = state.ready && counts(libraries) !== counts(state.libraries)
        if (JSON.stringify(libraries) !== JSON.stringify(state.libraries)) remember(workspace, libraries)
        put({ libraries, status: s, requests: r.requests, error: null, cloudError: l.cloud_error ?? null, ready: true })
        const busy = moved || s.queue > 0 || !!s.indexing || !!s.scanning
        if (seen.size) timer = setTimeout(tick, busy ? BUSY_MS : REST_MS)
      } catch (e) {
        put({ error: (e as Error).message, ready: true })
        if (seen.size) timer = setTimeout(tick, DOWN_MS)
      } finally {
        round = null
        if (again) {
          again = false
          void tick()
        }
      }
    })()
    return round
  }
  // agents' waiting folders between rounds: a read of a file on this computer, so an agent's ask shows within seconds while
  // the list (raea-api, the drives) is asked every twelve at rest
  let asking: ReturnType<typeof setInterval> | undefined
  const requestsNow = () => void ask<{ requests: Request[] }>("requests").then((r) => put({ requests: r.requests }), () => {})
  const back = () => void tick()
  return {
    get: () => state,
    refresh: () => void tick(),
    subscribe(f: () => void) {
      seen.add(f)
      if (seen.size === 1) {
        void tick()
        addEventListener("focus", back)
        asking = setInterval(requestsNow, REQUESTS_MS)
      }
      return () => {
        seen.delete(f)
        if (seen.size) return
        clearTimeout(timer)
        clearInterval(asking)
        removeEventListener("focus", back)
      }
    },
  }
}
const pollers = new Map<string, ReturnType<typeof poller>>()

/** The workspace's libraries, the agents' waiting folders and the indexer's state; refresh() asks again now. */
export function useLibraries(workspace: string) {
  let p = pollers.get(workspace)
  if (!p) pollers.set(workspace, (p = poller(workspace)))
  const state = useSyncExternalStore(p.subscribe, p.get)
  return { ...state, refresh: p.refresh }
}
