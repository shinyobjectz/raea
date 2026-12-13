// No AI picked yet (there is no default, chat/provider.ts): the line that asks which one, where the person asked for
// something. Its menu is New chat's (RunsOn): the AIs connected on this computer, then the person's agents. The pick is the
// primary (settings.chatOn, Settings → Agents), so it is asked once, not at every place.
import { useEffect, useRef, useState } from "react"
import { useSettings } from "@/settings/store"
import { RunsOn } from "./RunsOn"

export function PickPrimary({ why = "Pick the AI your chats run on", testid = "pick-primary", className }: { why?: string; testid?: string; className?: string }) {
  const { settings, set } = useSettings()
  return (
    <div className={className ?? "flex flex-wrap items-center gap-1.5 text-2xs text-ink-3"} data-testid={testid}>
      <span>{why}:</span>
      <RunsOn
        workspace={settings.workspace}
        pick={{}}
        testid={`${testid}-on`}
        onPick={(p) => {
          if (!p.on) return
          if (p.model) set("chatModel", { ...settings.chatModel, [p.on]: p.model })
          set("chatOn", p.on)
        }}
      />
    </div>
  )
}

/** A send that needs an AI: `run` now when `ready`, else held (nothing the person wrote is lost) and run with the same
 *  arguments once it is. `held` says one is waiting, for the place to show PickPrimary. */
export function useHeld<A extends unknown[]>(ready: boolean, run: (...a: A) => void) {
  const [held, setHeld] = useState<A | null>(null)
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    if (!ready || !held) return
    setHeld(null)
    latest.current(...held)
  }, [ready, held])
  return { hold: (...a: A) => setHeld(a), held: held !== null }
}
