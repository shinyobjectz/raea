import { useCallback, useEffect, useState } from "react"
import { ask } from "./client"
import type { State } from "./guidelines"
import type { Source } from "./sources"

// Content marked ready to publish (host/publish-ready.ts): the video, where it's going with which captions and
// fields, and how it did against each network's checks. Publish shows these above its line of time as ready to post;
// opening one fills Compose in, and pressing Schedule or Publish there is what sends it.

export interface ReadyTarget { connection: string; network: string; caption?: string; fields?: Record<string, unknown> }
export interface Ready {
  key: string
  source: Source
  caption: string
  targets: ReadyTarget[]
  checks: Record<string, State>
  by: "person" | "agent"
  at: number
}

export function useReadies() {
  const [ready, setReady] = useState<Ready[]>([])
  const reload = useCallback(() => ask<{ ready: Ready[] }>("readies").then((r) => setReady(r.ready), () => setReady([])), [])
  useEffect(() => void reload(), [reload])
  const mark = (r: Omit<Ready, "at">) => ask<{ ready: Ready[] }>("ready", { ready: r }).then((x) => setReady(x.ready))
  const unmark = (key: string) => ask<{ ready: Ready[] }>("unready", { key }).then((x) => setReady(x.ready))
  return { ready, reload, mark, unmark }
}

/** The worst of a ready item's networks: it's ready when none fails. */
export const readyState = (r: Ready): State => {
  const s = Object.values(r.checks)
  return s.includes("fail") ? "fail" : s.includes("warn") ? "warn" : "pass"
}
