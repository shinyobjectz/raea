// An agent's face (Shane 11-15: "lets remove the avatars actually and just use the provider icon or you can give it one
// of the emojis which composites the icon fo the provider with it"): the icon of the AI it runs on (Claude, Codex,
// Kimi, Gemini; raea's own mark for raea), or an emoji the person gave it, raea's 3D one where there is one
// (ui/Emoji3d.tsx), with that icon on its bottom-right corner. An author with neither (a sample's) is its name's first
// letter in its hue. What it's doing shows as a light on its top-right corner: lit and breathing while it works, steady
// amber while it waits on the person; none when idle. It replaced the drawn heads (src/avatars) wherever an agent shows.
import { cn } from "@/lib/cn"
import { Brand, hasBrand } from "@/onboarding/brands"
import type { HeadState } from "@/avatars"
import { Emoji3d, useEmoji3dCode } from "./Emoji3d"
import { hueVar } from "./primitives"

const RAEA = `${import.meta.env.BASE_URL}favicon.png`

/** The provider's own icon, `size` px; raea's mark for raea; nothing for one raea has no icon for. */
function ProviderIcon({ id, size }: { id: string; size: number }) {
  if (id === "raea") return <img src={RAEA} alt="" draggable={false} className="block select-none" style={{ width: size, height: size }} />
  if (!hasBrand(id)) return null
  return (
    <span className="grid place-items-center" style={{ width: size, height: size }}>
      <Brand id={id} className="size-full" />
    </span>
  )
}

export const hasProviderIcon = (id: string | undefined) => !!id && (id === "raea" || hasBrand(id))

export function AgentFace({ emoji, provider, name, hue = 0, size, state = "idle", label, className }: { emoji?: string; provider?: string; name: string; hue?: number; size: number; state?: HeadState; label?: string; className?: string }) {
  const icon = hasProviderIcon(provider)
  const code = useEmoji3dCode(emoji)
  // the corner icon on an emoji: big enough to read, never more than half the face
  const badge = Math.max(8, Math.round(size * 0.46))
  const lit = state === "working" || state === "thinking"
  const waits = state === "waiting" || state === "needs"
  const light = Math.max(4, Math.round(size * 0.24))
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
      data-face={emoji ? "emoji" : icon ? "provider" : "letter"}
      data-provider={provider}
      data-emoji={emoji}
      data-state={state}
    >
      {emoji ? (
        code ? (
          <Emoji3d code={code} size={size} />
        ) : (
          <span className="leading-none select-none" style={{ fontSize: Math.round(size * 0.84) }}>
            {emoji}
          </span>
        )
      ) : icon ? (
        <ProviderIcon id={provider!} size={Math.round(size * 0.86)} />
      ) : (
        <span className="grid size-full place-items-center rounded-full font-semibold" style={{ fontSize: Math.round(size * 0.5), background: `color-mix(in oklab, ${hueVar(hue)} 22%, transparent)`, color: hueVar(hue) }}>
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
      )}
      {emoji && icon && size >= 14 && (
        // the provider on the emoji's corner, on a disc of the ground so it reads over the emoji
        <span className="absolute grid place-items-center rounded-full bg-ground" style={{ width: badge, height: badge, right: -Math.round(badge * 0.22), bottom: -Math.round(badge * 0.22) }} data-face-badge>
          <ProviderIcon id={provider!} size={Math.round(badge * 0.74)} />
        </span>
      )}
      {(lit || waits) && size >= 12 && (
        <span
          className={cn("kit-lamp absolute ring-2 ring-ground", lit && "motion-safe:animate-pulse")}
          data-on
          style={{ width: light, height: light, top: -1, right: -1, ...(waits ? ({ "--lamp": "var(--a1)" } as React.CSSProperties) : {}) }}
          data-face-light={lit ? "working" : "waiting"}
        />
      )}
    </span>
  )
}
