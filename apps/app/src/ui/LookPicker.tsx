// Picking an agent's face (Shane 11-15: "lets remove the avatars actually and just use the provider icon or you can
// give it one of the emojis which composites the icon fo the provider with it"): the provider's icon alone, or an emoji,
// searched, that wears the icon on its corner (ui/AgentFace.tsx). Settings → Agents, the agent editor, onboarding's
// Agent step and a chat's header use it; LookButton is the face that opens it in a popover. It replaced the avatar
// collections' picker (shapes, materials: src/avatars).
import { Popover } from "radix-ui"
import type { ReactNode } from "react"
import Check from "~icons/solar/check-read-linear"
import { primaryOf } from "@/chat/provider"
import { cn } from "@/lib/cn"
import { emojiLook, emojiOfLook, lookOf, NO_EMOJI, PRIMARY_LOOK, providerOfAgent, type Look } from "@/model/looks"
import type { AgentState } from "@/model/rules"
import type { Agent } from "@/model/types"
import { useSettings } from "@/settings/store"
import { useStore } from "@/store"
import { AgentFace } from "./AgentFace"
import { EmojiGrid } from "./form/EmojiGrid"
import { AgentMark, Tip } from "./primitives"

export function LookPicker({ look, onChange, provider, name = "", size = 32, testid = "look" }: { look: Look; onChange: (l: Look) => void; provider?: string; name?: string; size?: number; testid?: string }) {
  const emoji = emojiOfLook(look)
  return (
    <div className="flex flex-col gap-2.5" data-testid={testid}>
      <div className="flex items-center gap-2">
        <AgentFace emoji={emoji} provider={provider} name={name} size={size} />
        <span className="min-w-0 flex-1 truncate text-xs text-ink-3">{emoji ? "An emoji, its AI's icon on the corner" : "Its AI's icon"}</span>
        <button
          type="button"
          role="radio"
          aria-checked={!emoji}
          onClick={() => onChange(NO_EMOJI)}
          className={cn("flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-2xs text-ink-3 transition-colors duration-150 hover:border-line-strong hover:text-ink", !emoji && "border-accent/60 bg-selected text-ink")}
          data-testid={`${testid}-none`}
        >
          {!emoji && <Check className="size-3" />}
          No emoji
        </button>
      </div>
      <div data-testid={`${testid}-emoji`}>
        <EmojiGrid onPick={(e) => onChange(emojiLook(e))} columns={7} ground="bg-overlay" />
      </div>
    </div>
  )
}

/** Changes an agent's face where it's kept (model/looks.ts): one of the person's agents in its own file, an AI in
 *  settings.looks (the primary's under PRIMARY_LOOK). Every face drawn for it reads it from there, so every one follows
 *  (Shane 11-14: "changing an avatar shoudl propogate to all uses of the evatar"). */
export function useSetLook() {
  const { updateAgent } = useStore()
  const { settings, set } = useSettings()
  return (a: Agent, look: Look) => {
    if (!a.provider) return updateAgent(a.id, { look })
    const primary = (primaryOf(settings.workspace, settings) as { member?: Agent }).member?.id === a.id
    set("looks", { ...settings.looks, [primary ? PRIMARY_LOOK : a.id]: look })
  }
}

/** An agent's own face, live, as the button that changes it: a chat's header, where the colour swatch was (Shane
 *  11-14, "shouldnt the avatars replace the color swatch in the chats?"). */
export function AgentLookButton({ agent, state, size = 20, testid }: { agent: Agent; state?: AgentState; size?: number; testid?: string }) {
  const { settings } = useSettings()
  const setLook = useSetLook()
  const primary = (primaryOf(settings.workspace, settings) as { member?: Agent }).member?.id === agent.id
  return (
    <LookButton look={lookOf(agent, settings.looks, primary)} provider={providerOfAgent(agent)} name={agent.name} onChange={(l) => setLook(agent, l)} label={`Change ${agent.name}'s face, everywhere it shows`} testid={testid} className="size-7 p-0">
      <AgentMark agent={agent} size={size} state={state} />
    </LookButton>
  )
}

/** The agent's face as a button: pressed, its picker opens beside it. `children` draws the button's face in place of
 *  the plain one (a live one). */
export function LookButton({ look, onChange, provider, name = "", size = 24, label, testid = "look-button", className, children }: { look: Look; onChange: (l: Look) => void; provider?: string; name?: string; size?: number; label: string; testid?: string; className?: string; children?: ReactNode }) {
  return (
    <Popover.Root>
      <Tip label={label}>
        <Popover.Trigger asChild>
          <button type="button" aria-label={label} className={cn("grid shrink-0 place-items-center rounded-lg p-1 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent data-[state=open]:bg-hover", className)} data-testid={testid}>
            {children ?? <AgentFace emoji={emojiOfLook(look)} provider={provider} name={name} size={size} />}
          </button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-50 w-[288px] rounded-xl border border-line-strong bg-overlay p-3 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]">
          <LookPicker look={look} onChange={onChange} provider={provider} name={name} testid={`${testid}-picker`} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
