import { useEffect, useState } from "react"
import { waitingAsks, watchSessions } from "@/acp/session"
import { onPlace } from "@/lib/place"

// A permission an AI is waiting on, wherever the person is (raea docs/onboarding.feature OB-8): its conversation shows
// asks in place, but a person reading an item, a library or Settings would never see one, and the AI would sit there
// stopped. So, off the conversation's own pages, the ask comes to them as one card with the same answers.

/** the places the conversation itself is on screen: an agent's view, a channel's feed with no item open, Chat */
function conversationShown(): boolean {
  const [, kind, , item] = location.hash.split("/")
  if (kind === "agent" || kind === "chat") return true
  return (kind === "feed" || !kind) && !item
}

/** anywhere: shown even on a conversation's page, for when the app is hidden under onboarding's steps */
export function Waiting({ anywhere = false }: { anywhere?: boolean }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const again = () => tick((n) => n + 1)
    const away = onPlace(again)
    const stop = watchSessions(again)
    return () => (away(), stop())
  }, [])
  const first = !anywhere && conversationShown() ? undefined : waitingAsks()[0]
  if (!first) return null
  const { name, session, ask } = first
  const said = `${name} asks to run: ${ask.title}`
  return (
    <div role="alert" data-testid="waiting-ask" data-text={said} className="fixed top-4 left-1/2 z-50 flex max-w-xl -translate-x-1/2 flex-wrap items-center gap-2 rounded-md border border-line-strong bg-raised px-3 py-2 text-xs shadow-lg">
      <span className="mr-auto line-clamp-3 text-ink-2">{said}</span>
      {ask.options.map((o) => (
        <button key={o.optionId} type="button" className="rounded-sm border border-line px-2 py-0.5 text-ink-2 hover:bg-hover" onClick={() => session.answer(ask.id, o.optionId)} data-testid={`waiting-${o.kind}`}>
          {o.name}
        </button>
      ))}
    </div>
  )
}
