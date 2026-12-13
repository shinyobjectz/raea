import { useEffect, useState } from "react"
import { providerNamed } from "@/chat/provider"
import { emojiOfLook, lookOf, PRIMARY_LOOK, type Look } from "@/model/looks"
import { AgentFace } from "@/ui/AgentFace"
import { useSettings } from "@/settings/store"
import { LookPicker } from "@/ui/LookPicker"
import { COPY } from "../copy"
import { Frame } from "../Frame"

// Your AI's look (raea docs/agents.feature A8, Shane 11-14: "allow for this in the onbaording flows"): right after Your
// AI, the AI just connected gets the look it will show in the sidebar, its chats and the feed: one of raea's objects, a
// shape in a material. It is the primary's look (settings.looks.primary), so it stays if the AI under it changes later;
// Settings → Agents changes it again. Saved as it's picked, so Skip keeps whatever was last picked (raea's chrome orb if
// nothing was).

const c = COPY.agent

export function Agent({ ai, next, back, skip }: { ai?: string; next: () => void; back?: () => void; skip: () => void }) {
  const { settings, set } = useSettings()
  const look = lookOf({ id: "primary", hue: 0 }, settings.looks, true)
  // a pick is answered with done's look for a moment (its eyes closed in a smile, a glint)
  const [pleased, setPleased] = useState(0)
  useEffect(() => {
    if (!pleased) return
    const t = setTimeout(() => setPleased(0), 1400)
    return () => clearTimeout(t)
  }, [pleased])
  const pick = (l: Look) => {
    set("looks", { ...settings.looks, [PRIMARY_LOOK]: l })
    setPleased((n) => n + 1)
  }
  const own = ai ? providerNamed(ai).name : "Your AI"
  // what the person calls it (settings.names, by the AI's id): kept as it's typed, so Skip keeps it too; its own name
  // when the field is cleared
  const called = (ai && settings.names?.[ai]) || ""
  const name = called.trim() || own
  const rename = (v: string) => {
    if (!ai) return
    const { [ai]: _, ...rest } = settings.names ?? {}
    set("names", v.trim() ? { ...rest, [ai]: v } : rest)
  }
  return (
    <Frame step="agent" title={c.title} body={c.body} action={{ label: c.save, run: next }} back={back} skip={skip}>
      <div className="flex flex-col items-center gap-3 pb-2" data-testid="onb-agent-face">
        <AgentFace emoji={emojiOfLook(look)} provider={ai} name={name} size={96} state={pleased ? "done" : "idle"} label={c.named(name)} />
        {ai ? (
          <label className="flex w-full max-w-[260px] flex-col items-center gap-1.5">
            <span className="text-xs text-ink-3">{c.nameLabel}</span>
            <input
              data-testid="onb-agent-name-input"
              value={called}
              placeholder={own}
              maxLength={40}
              onChange={(e) => rename(e.target.value)}
              className="h-10 w-full rounded-lg border border-line-strong bg-raised px-3 text-center text-[15px] font-medium text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
            />
          </label>
        ) : null}
        <p className="text-sm text-ink-2" data-testid="onb-agent-name">
          {c.named(name)}
        </p>
      </div>
      <LookPicker look={look} onChange={pick} provider={ai} name={name} size={36} testid="onb-look" />
    </Frame>
  )
}
