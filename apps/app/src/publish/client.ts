import { useCallback, useEffect, useState } from "react"
import { host } from "@/settings/ui"

// The Publish page's and Settings → Connections' data: raea-api's connections, networks and posts, through the
// feed's host (host/publish.ts), which holds the device token.

export interface Field {
  id: string
  label: string
  kind: "text" | "choice" | "toggle" | "channel"
  choices?: string[]
  default?: unknown
  required?: boolean
}
export interface Limits {
  maxDuration?: number
  maxBytes?: number
  caption: number
  aspects: string[]
  fields: Field[]
}
export interface Network {
  id: string
  title: string
  limits: Limits
}
export interface Connection {
  id: string
  provider: string
  title: string
  name: string | null
  scope: string
  broken: string | null
  created_at: number
}
export interface Provider {
  id: string
  title: string
  /** connections reach it (a publishing network or a source); sign-in providers aren't listed here */
  kind?: string
  /** false while only raea's test accounts can connect it (its app review is open) */
  live?: boolean
  /** what a network that isn't live waits on, said behind its "Coming soon" */
  soon?: string
}
export type TargetStatus = "queued" | "uploading" | "processing" | "published" | "failed" | "canceled"
export interface Target {
  id: string
  connection: string
  network: string
  account: string | null
  caption: string | null
  fields: Record<string, unknown>
  status: TargetStatus
  remote_id: string | null
  remote_url: string | null
  error: string | null
  attempts: number
  next_at: number | null
  updated_at: number
}
export interface Post {
  id: string
  item: string | null
  media_sha: string
  media_size: number
  caption: string
  at: number
  canceled_at: number | null
  created_at: number
  targets: Target[]
}

/** How a published destination is doing on its network; each count left out when the network doesn't say. */
export interface Stats {
  views?: number
  likes?: number
  comments?: number
  shares?: number
}

export const ask = <T>(op: string, b: Record<string, unknown> = {}) => host<T>("/host/publish", { op, ...b })

/** Done: nothing more will happen to it without a person (published, failed, canceled). */
export const settled = (t: Target) => t.status === "published" || t.status === "failed" || t.status === "canceled"

/** Something from the host, with loading and error states and a way to ask again. */
export function useAsk<T>(op: string, b?: Record<string, unknown>) {
  const key = JSON.stringify(b ?? {})
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true }))
    return ask<T>(op, JSON.parse(key)).then(
      (data) => setState({ data, loading: false }),
      (e: Error) => setState({ error: e.message, loading: false }),
    )
  }, [op, key])
  useEffect(() => void load(), [load])
  return { ...state, reload: load }
}

/** A post asked for again while any target is still moving; stops once all are settled. */
export function useLivePost(initial: Post | null, every = 1500) {
  const [post, setPost] = useState<Post | null>(initial)
  useEffect(() => setPost(initial), [initial])
  useEffect(() => {
    if (!post || post.targets.every(settled)) return
    const t = setTimeout(() => void ask<{ post: Post }>("get", { id: post.id }).then((r) => setPost(r.post), () => {}), every)
    return () => clearTimeout(t)
  }, [post, every])
  return [post, setPost] as const
}

export const mb = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`)
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`

/** "9:16", "16:9", "1:1", "4:5", or the ratio to two places. */
export function aspectName(a: number): string {
  for (const [name, r] of [["9:16", 9 / 16], ["16:9", 16 / 9], ["1:1", 1], ["4:5", 4 / 5], ["4:3", 4 / 3]] as const) if (Math.abs(a - r) < 0.02) return name
  return a.toFixed(2)
}

const TITLE: Record<string, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", threads: "Threads", linkedin: "LinkedIn", bluesky: "Bluesky", slack: "Slack", discord: "Discord", x: "X", drive: "Google Drive" }
export const networkTitle = (id: string) => TITLE[id] ?? id

/** A short line for a post's state as a whole: "2 of 3 published", "Scheduled", "1 failed". */
export function summary(p: Post): string {
  if (p.canceled_at) return "Canceled"
  const n = p.targets.length
  const done = p.targets.filter((t) => t.status === "published").length
  const failed = p.targets.filter((t) => t.status === "failed").length
  if (p.at > Date.now() + 30_000 && p.targets.every((t) => t.status === "queued")) return `Scheduled · ${n} ${n === 1 ? "destination" : "destinations"}`
  if (!p.targets.every(settled)) return `Sending · ${done} of ${n} published`
  if (failed) return `${failed} failed · ${done} of ${n} published`
  return done === n ? `Published to ${n}` : `${done} of ${n} published`
}
