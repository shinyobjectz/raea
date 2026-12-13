import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { agentsIn } from "@/model/agents"
import type { Agent } from "@/model/types"
import { host } from "@/settings/ui"
import type { Plugin } from "./catalog"
import type * as Wire from "../../host/wire.ts"
import { osWords } from "@/lib/machine"

// What the Plugins page reads from the host: keyed accounts (host/plugins.ts), the AIs on this computer (Your AI,
// host/onboard-ai.ts) and getting one ready. Connections come from Settings → Connections' own hook (useConnections).

export interface Field {
  env: string
  label: string
  kind: "key" | "url"
  optional?: boolean
}
export interface KeyAccount {
  id: string
  plugin: string
  label: string
  source: "raea" | "env" | "keychain"
  active: boolean
  tail: string
  created: number
}
export interface KeyedList {
  plugins: { id: string; fields: Field[] }[]
  accounts: KeyAccount[]
  labels: Record<string, string>
}

/** True inside raea.app v3 (places.tsx): agents are raea cloud's there, so a plugin's sheet says which AI runs this
 *  computer's projects (Settings) instead of v2's agent list, and a plugin built with an agent starts in v3's chat. */
export const InDesk = createContext(false)
export const useInDesk = () => useContext(InDesk)

export const keyed = <T = KeyedList>(op: string, b: Record<string, unknown> = {}) => host<T>("/host/plugins", { op, ...b })

/** The keyed accounts, the plugins' fields and connections' names; `set` takes a fresh answer from any op. */
export function useKeyed() {
  const [data, setData] = useState<KeyedList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(
    () =>
      keyed("list").then(
        (d) => (setData(d), setError(null)),
        (e: Error) => setError(e.message),
      ),
    [],
  )
  useEffect(() => void reload(), [reload])
  const merge = useCallback((d: Partial<KeyedList>) => setData((had) => (had ? { ...had, ...d } : had)), [])
  return { data, error, reload, merge }
}

export type Probe = { state: "ready" | "login" | "failed"; name?: string; error?: string }
export type Found = { id: string; label: string; found: boolean; probe?: Probe }
export type Connect = Wire.Connect
export type KimiRegion = Wire.KimiRegion

// the AIs on this computer are asked once a page load: finding them opens a session with each (acp/probe.ts)
let found: Promise<Found[]> | null = null
export const findAIs = (again = false, ids?: string[]) => {
  // only some (raea.app v3's welcome asks for the one AI it shows): not the page load's whole look
  if (ids) return host<{ agents: Found[] }>("/host/onboard", { op: "ai-find", ids }).then((r) => r.agents)
  if (!found || again)
    found = host<{ agents: Found[] }>("/host/onboard", { op: "ai-find" }).then(
      (r) => r.agents,
      (e: Error) => {
        found = null
        throw e
      },
    )
  return found
}

/** Each ACP preset: on this computer and signed in or not, and a run getting one ready (followed every second). */
export function useAIs(o: { ids?: string[] } = {}) {
  const only = o.ids?.join(",")
  const [ais, setAis] = useState<Found[] | null>(null)
  const [runs, setRuns] = useState<Record<string, Connect>>({})
  const [findError, setFindError] = useState<string | null>(null)
  // a host that's restarting answers nothing for a moment: look again a few times before saying so
  useEffect(() => {
    let stop = false
    const look = (tries: number): Promise<void> =>
      findAIs(false, only ? only.split(",") : undefined).then(
        (a) => void (stop || (setAis(a), setFindError(null))),
        (e: Error) => (stop ? undefined : tries > 0 ? new Promise<void>((ok) => setTimeout(ok, 2000)).then(() => look(tries - 1)) : void setFindError(e.message)),
      )
    void look(3)
    return () => void (stop = true)
  }, [only])
  const moving = Object.values(runs).filter((r) => r.phase !== "ready" && r.phase !== "failed").map((r) => r.id).join(",")
  useEffect(() => {
    if (!moving) return
    const t = setInterval(() => {
      for (const id of moving.split(",")) {
        void host<Connect>("/host/onboard", { op: "ai-status", id }).then(
          (s) => {
            setRuns((r) => ({ ...r, [id]: s }))
            // ready: find again, so it reads as signed in
            if (s.phase === "ready") void findAIs(true, only ? only.split(",") : undefined).then(setAis, () => {})
          },
          () => {},
        )
      }
    }, 1000)
    return () => clearInterval(t)
  }, [moving])
  /** Starts getting an AI ready; Kimi at the account system the person picked here (none: the host's own choice,
   *  host/acp/kimi.ts). A pick different from a login waiting starts that login again at the new one. */
  const connect = useCallback((id: string, label: string, region?: KimiRegion) => {
    setRuns((r) => ({ ...r, [id]: { id, label, phase: "install" } }))
    void host<Connect>("/host/onboard", { op: "ai-connect", id, ...(region ? { region } : {}) }).then(
      (s) => setRuns((r) => ({ ...r, [id]: s })),
      (e: Error) => setRuns((r) => ({ ...r, [id]: { id, label, phase: "failed", part: "start", error: e.message } })),
    )
  }, [])
  /** Stops it and starts again: a sign-in in the browser (ChatGPT's, Google's) has no link raea can open again. */
  const restart = useCallback(
    (id: string, label: string, region?: KimiRegion) => void host("/host/onboard", { op: "ai-cancel", id }).then(() => connect(id, label, region), () => connect(id, label, region)),
    [connect],
  )
  return { ais, runs, connect, restart, findError }
}

/** Where a Kimi login signs in with nothing picked here, and why (host/acp/kimi.ts kimiRegion): the choice Plugins
 *  starts on. Asked once a page load, and again after a pick. */
export function useKimiRegion() {
  const [answer, setAnswer] = useState<Wire.KimiRegionAnswer | null>(null)
  useEffect(() => void host<Wire.KimiRegionAnswer>("/host/onboard", { op: "ai-region" }).then(setAnswer, () => setAnswer(null)), [])
  return answer
}

/** The workspace's agents a plugin runs: those started from its ACP preset, or by a command of their own. */
export function agentsOn(p: Plugin, workspace: string): Agent[] {
  const all = agentsIn(workspace)
  if (p.how.kind === "custom-acp") return all.filter((a) => a.launch && !a.launch.registry)
  if (p.how.kind !== "acp") return []
  const preset = p.how.preset
  return all.filter((a) => a.launch?.registry === preset)
}

/** "Signed in", "Not signed in", "Not on this Mac": where an AI stands here, in words. */
export function aiLine(f: Found | undefined): { line: string; ready: boolean; fail?: boolean } {
  if (!f) return { line: osWords("Looking on this Mac…"), ready: false }
  if (!f.found) return { line: osWords("Not on this Mac yet. Connect downloads it and signs it in."), ready: false }
  if (f.probe?.state === "ready") return { line: osWords(`On this Mac and signed in${f.probe.name ? ` as ${f.probe.name}` : ""}.`), ready: true }
  if (f.probe?.state === "login") return { line: osWords("On this Mac, not signed in yet."), ready: false }
  return { line: osWords(`On this Mac, but it didn't start: ${f.probe?.error ?? "no answer"}`), ready: false, fail: true }
}

export const PHASE: Record<Connect["phase"], string> = {
  install: "Downloading",
  login: "Waiting for its sign-in",
  handshake: "Checking it answers",
  ready: "Ready",
  failed: "Couldn't connect",
}

// ---- Grok Bot (host/grokbot.ts): an app raea gives its skill to and opens, not an AI it runs ----

export interface GrokBotFound {
  installed: boolean
  app?: string
  version?: string
  signedIn?: boolean
  running?: boolean
  skill?: { dir: string; at: number; make?: string }
}
export interface GrokBotAdded {
  said: string
  dir: string
  settings: string
  make: string
}

export const grokbot = <T,>(op: string, b: Record<string, unknown> = {}) => host<T>("/host/grokbot", { op, ...b })

/** Grok Bot on this computer (found once a page load, again after Add), adding raea's skill to it, and opening its links. */
export function useGrokBot() {
  const [found, setFound] = useState<GrokBotFound | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<GrokBotAdded | null>(null)
  const [adding, setAdding] = useState(false)
  const look = useCallback(
    () =>
      grokbot<GrokBotFound>("find").then(
        (f) => (setFound(f), setError(null)),
        (e: Error) => setError(e.message),
      ),
    [],
  )
  useEffect(() => void look(), [look])
  const add = useCallback(() => {
    setAdding(true)
    setError(null)
    return grokbot<GrokBotAdded>("add")
      .then((a) => (setAdded(a), look()), (e: Error) => setError(e.message))
      .finally(() => setAdding(false))
  }, [look])
  const open = useCallback((url: string) => grokbot<{ opened: boolean }>("open", { url }).catch((e: Error) => setError(e.message)), [])
  return { found, error, added, adding, look, add, open }
}

/** Where Grok Bot stands here, in words, and whether raea has been added to it. */
export function grokLine(f: GrokBotFound | null): { line: string; ready: boolean; added: boolean } {
  if (!f) return { line: osWords("Looking on this Mac…"), ready: false, added: false }
  if (!f.installed) return { line: osWords("Not on this Mac."), ready: false, added: false }
  const v = f.version ? `Grok Bot ${f.version}` : "Grok Bot"
  const added = !!f.skill
  if (f.signedIn === false) return { line: osWords(`${v} is on this Mac, not signed in. Sign in in Grok Bot first.`), ready: false, added }
  const how = [f.signedIn && "signed in", f.running && "open"].filter(Boolean).join(" and ")
  return { line: osWords(`${v} is on this Mac${how ? `, ${how}` : ""}.`), ready: !!f.signedIn, added }
}
