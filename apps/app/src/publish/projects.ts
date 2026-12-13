// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's Publish board (Board.tsx, deleted 11-29).
// Delete it together with its test, or mount it again and drop this note.
import { useEffect, useState } from "react"
import { mediaUrl } from "@/model/data"
import type { Post } from "./client"
import type { Source } from "./sources"

// Publishing's Finished column (v3): the videos the open workspace's projects delivered, newest first, read from its
// library through the desktop (v3/desktop.ts get). Posting one brings its file under the feed's media folder first, where
// the host that sends it reads (desktop.ts local): until then it's only a link.

export interface Finished {
  key: string
  title: string
  file: string
  src: string
  at: number
}

interface Desk {
  get?: (path: string) => Promise<unknown>
  local?: (src: string, name: string) => Promise<string>
}
const desk = () => (globalThis as { raeaDesktop?: Desk }).raeaDesktop

interface Row { id: string; type: string | null; name: string; project: string | null; src: string | null; created_at: number }
interface Project { id: string; title: string; status: string }

/** how many the column holds: the newest, so a workspace of years opens as fast as a new one */
export const MOST = 24

/** Done projects' videos, one for each file, newest first; a project still at a stop isn't finished. */
export function finishedOf(rows: Row[], projects: Project[]): Finished[] {
  const done = new Map(projects.filter((p) => p.status === "done").map((p) => [p.id, p.title]))
  return rows
    .filter((r) => r.type === "video" && r.src && r.project && done.has(r.project))
    .sort((a, b) => b.created_at - a.created_at)
    .map((r) => ({ key: `project:${r.id}`, title: done.get(r.project!)!, file: r.name, src: r.src!, at: r.created_at }))
}

/** what's still to post: not one that already went out or is scheduled, nor one that's marked ready (it has its own card) */
export const unposted = (all: Finished[], posts: Post[], ready: { key: string }[]) =>
  all.filter((f) => !posts.some((p) => p.item === f.key && !p.canceled_at) && !ready.some((r) => r.key === f.key)).slice(0, MOST)

export function useFinished() {
  const [state, setState] = useState<{ list: Finished[]; loading: boolean; error?: string }>({ list: [], loading: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const get = desk()?.get
    if (!get) return setState({ list: [], loading: false })
    let live = true
    void Promise.all([get("/v1/library"), get("/v1/projects?status=done")]).then(
      ([l, p]) => live && setState({ list: finishedOf((l as { data?: Row[] }).data ?? [], (p as { data?: Project[] }).data ?? []), loading: false }),
      (e: Error) => live && setState({ list: [], loading: false, error: e.message }),
    )
    return () => void (live = false)
  }, [turn])
  return { ...state, reload: () => setTurn((n) => n + 1) }
}

/** The video as the picker shows it: its file is only a link until it's picked (finishedSource brings it here). */
export const finishedPick = (f: Finished): Source => ({ key: f.key, kind: "feed", title: f.title, where: "Projects", video: f.src, item: f.key, body: {}, when: f.at })

/** The video as a new post's source, its file brought here. */
export async function finishedSource(f: Finished): Promise<Source> {
  const local = desk()?.local
  if (!local) throw new Error("raea.app isn't here to fetch the file")
  const path = await local(f.src, f.file)
  return { key: f.key, kind: "feed", title: f.title, where: "Projects", video: mediaUrl(path), item: f.key, body: { path }, when: f.at }
}
