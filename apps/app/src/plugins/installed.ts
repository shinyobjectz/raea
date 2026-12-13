import { useEffect, useState } from "react"
import type { Contribution, Manifest, Point } from "./manifest"

// The person's installed plugins, as the page sees them (host/packages.ts, POST /host/packages): one list every view
// reads (the Plugins page, an item's tools, the feed's panels, plugin items), loaded once and refreshed after each
// change.

export interface Installed {
  name: string
  source: { kind: "npm" | "git" | "folder"; spec: string }
  dir: string
  approved: boolean
  enabled: boolean
  installedAt: string
  manifest?: Manifest
  problems?: string[]
}

let state: { plugins: Installed[]; loaded: boolean; error?: string } = { plugins: [], loaded: false }
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export async function packages<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/host/packages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error((await res.text()).replace(/^Error:\s*/, ""))
  return (await res.json()) as T
}

export async function reload() {
  try {
    const r = await packages<{ plugins: Installed[] }>({ op: "list" })
    state = { plugins: r.plugins, loaded: true }
  } catch (e) {
    state = { ...state, loaded: true, error: (e as Error).message }
  }
  emit()
}

/** One change to the list (install, approve, enable, remove), then the list again. */
export async function change<T>(body: Record<string, unknown>): Promise<T> {
  try {
    return await packages<T>(body)
  } finally {
    await reload()
  }
}

export function useInstalled() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    subs.add(f)
    if (!state.loaded) void reload()
    return () => void subs.delete(f)
  }, [])
  return state
}

export type Contributed = Contribution & { plugin: string; pluginTitle: string }

/** What the plugins that are on add at one point: a tool on an item of this type, a panel, an item view. */
export function contributions(list: Installed[], point: Point, itemType?: string): Contributed[] {
  return list.flatMap((p) =>
    p.approved && p.enabled && p.manifest && !p.problems?.length
      ? p.manifest.contributes.filter((c) => c.point === point && (point !== "tool" || !c.on || !itemType || c.on.includes(itemType))).map((c) => ({ ...c, plugin: p.name, pluginTitle: p.manifest!.title }))
      : [],
  )
}
