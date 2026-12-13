import { useCallback, useEffect, useMemo, useState } from "react"
import { hostUrl } from "@/host"
import { ask as askLibrary, type Hit } from "@/library/client"
import { mediaUrl } from "@/model/data"
import type { Item, WatchItem } from "@/model/types"
import { useStore } from "@/store"
import { ask } from "./client"
import { dayDateTime } from "@/lib/dates"

// What can be published, wherever it is: the feed's finished renders, videos in the workspace's libraries (files on
// this machine, found through the library index), and files picked from Google Drive (kept on this machine by the
// host). Each is a Source: what the page shows and plays, and what the host needs to fetch it (host/publish-source.ts).

export interface Source {
  key: string
  kind: "feed" | "library" | "drive"
  title: string
  /** where it is: the channel, the library, "Google Drive" */
  where: string
  duration?: number
  aspect?: number
  poster?: string
  /** a URL the page can play */
  video: string
  /** the feed item, when it came from the feed */
  item?: string
  /** what the host's post op takes */
  body: { path?: string; local?: string; drive?: { connection: string; file: string } }
  /** for ordering: newest first */
  when: number
}

export interface DrivePick { connection: string; id: string; name: string; mimeType: string; size: number | null; at: number }

const isVideo = (i: Item): i is WatchItem => i.type === "watch" && i.media[0]?.kind === "video"

export function feedSource(i: WatchItem, where = "Feed"): Source {
  const m = i.media[0]
  return {
    key: `feed:${i.id}`,
    kind: "feed",
    title: i.title,
    where,
    duration: i.duration,
    // a feed card's media may carry its shape (width over height) when it isn't 16:9
    aspect: (m as { aspect?: number }).aspect,
    poster: m.poster ? mediaUrl(m.poster) : undefined,
    video: mediaUrl(m.path),
    item: i.id,
    body: { path: m.path },
    when: Date.parse(i.when) || 0,
  }
}

const base = (p: string) => p.split("/").pop() ?? p
const media = (q: string) => hostUrl(`/host/publish/media?${q}`)

function librarySource(h: Hit): Source | null {
  if (!h.local || !h.file || h.file.kind !== "video") return null
  return {
    key: `local:${h.local}`,
    kind: "library",
    title: h.file.name || base(h.local),
    where: h.file.locations[0]?.label ?? "Library",
    poster: h.thumb_url ? (h.thumb_url.startsWith("/") ? hostUrl(h.thumb_url) : h.thumb_url) : undefined,
    video: media(`local=${encodeURIComponent(h.local)}`),
    body: { local: h.local },
    when: 0,
  }
}

function driveSource(p: DrivePick): Source {
  return {
    key: `drive:${p.id}`,
    kind: "drive",
    title: p.name,
    where: "Google Drive",
    video: media(`drive=${encodeURIComponent(p.connection)}&file=${encodeURIComponent(p.id)}`),
    body: { drive: { connection: p.connection, file: p.id } },
    when: p.at,
  }
}

/** Every publishable video, by where it is; `reload` asks the libraries and Drive picks again. */
export function useSources(workspace: string) {
  const { items } = useStore()
  const [library, setLibrary] = useState<Source[]>([])
  const [drive, setDrive] = useState<Source[]>([])
  const reload = useCallback(() => {
    void askLibrary<{ hits: Hit[] }>("search", { workspace, words: "", kind: "video", limit: 120 }).then(
      (r) => {
        const seen = new Set<string>()
        setLibrary(r.hits.map(librarySource).filter((s): s is Source => !!s && !seen.has(s.key) && !!seen.add(s.key)))
      },
      () => setLibrary([]),
    )
    void ask<{ files: DrivePick[] }>("drives").then((r) => setDrive(r.files.filter((f) => f.mimeType.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name)).map(driveSource)), () => setDrive([]))
  }, [workspace])
  useEffect(reload, [reload])
  const feed = useMemo(() => items.filter(isVideo).map((i) => feedSource(i)).sort((a, b) => b.when - a.when), [items])
  return { feed, library, drive, reload }
}

/** "Tue 12 Nov, 10:00" */
export const when = (ms: number) => dayDateTime(new Date(ms))
/** a datetime-local input's value for a time */
export const localInput = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 16)
}
