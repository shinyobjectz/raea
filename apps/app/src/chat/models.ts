// The models a provider can run (host/onboard-ai.ts ai-models: its session's model option), asked once a page load for
// each provider, for New chat's model picker. None when the provider has no model option, or isn't signed in.
import { useEffect, useState } from "react"
import { host } from "@/onboarding/host"
import type { AgentOption, ProviderPrefs } from "@/model/types"

export interface Models {
  /** the agent's config option id for its model */
  option: string
  /** the model a session opens on when none is picked */
  current: string
  options: { value: string; name: string; description?: string }[]
}

/** What an AI offers: its models, and every session option it reports (thinking, mode, its own: AgentOption). */
export interface Offered {
  models?: Models
  options?: AgentOption[]
}

const asked = new Map<string, Promise<Offered | undefined>>()

/** What the AI offers, asked once a page load. */
export function offeredBy(id: string): Promise<Offered | undefined> {
  let p = asked.get(id)
  if (!p) {
    p = host<Offered>("/host/onboard", { op: "ai-models", id }).then(
      (r) => r,
      () => (asked.delete(id), undefined),
    )
    asked.set(id, p)
  }
  return p
}

export const modelsFor = (id: string): Promise<Models | undefined> => offeredBy(id).then((o) => o?.models)

/** The AI's session options other than its model, once known: [] while asking or when it has none. */
export function useOptions(id: string | undefined): AgentOption[] | undefined {
  const [o, setO] = useState<AgentOption[]>()
  useEffect(() => {
    setO(undefined)
    if (!id) return
    let live = true
    void offeredBy(id).then((v) => live && setO((v?.options ?? []).filter((x) => x.category !== "model")))
    return () => void (live = false)
  }, [id])
  return o
}

/** The provider's models, once known. */
export function useModels(id: string | undefined): Models | undefined {
  const [m, setM] = useState<Models>()
  useEffect(() => {
    setM(undefined)
    if (!id) return
    let live = true
    void modelsFor(id).then((v) => live && setM(v))
    return () => void (live = false)
  }, [id])
  return m
}

/** The model a chat on this provider runs on: the person's last pick while the provider still offers it, else none
 *  (its own default). */
export const pickedModel = (m: Models | undefined, picked: string | undefined) => (m && picked && m.options.some((o) => o.value === picked) ? picked : undefined)

/** The defaults the person gave an AI on this computer (host/app-prefs.ts providers): its options, environment, arguments. */
export const prefsOf = (id: string) => host<{ prefs: ProviderPrefs }>("/host/onboard", { op: "ai-prefs", id }).then((r) => r.prefs ?? {})
export const savePrefs = (id: string, prefs: ProviderPrefs) => host<{ prefs: ProviderPrefs }>("/host/onboard", { op: "ai-prefs", id, prefs }).then((r) => r.prefs ?? {})

/** An AI's defaults, once read; `bump` reads them again (after a save). */
export function usePrefs(id: string | undefined, bump = 0): ProviderPrefs | undefined {
  const [p, setP] = useState<ProviderPrefs>()
  useEffect(() => {
    setP(undefined)
    if (!id) return
    let live = true
    void prefsOf(id).then(
      (v) => live && setP(v),
      () => live && setP({}),
    )
    return () => void (live = false)
  }, [id, bump])
  return p
}
