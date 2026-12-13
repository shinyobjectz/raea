import type { ComponentType, SVGProps } from "react"
import Claude from "~icons/lobe/claude-color"
import Gemini from "~icons/lobe/gemini-color"
import Kimi from "~icons/lobe/kimi-color"
import OpenAI from "~icons/lobe/openai"
import OpenRouter from "~icons/lobe/openrouter"
import { cn } from "@/lib/cn"
import { useInked } from "@/ui/ink"

// Each AI's own mark (LobeHub's icons, MIT, @lobehub/icons-static-svg, compiled as JSX by vite.config.ts's "lobe"
// collection: raea's window doesn't draw SVG set as HTML): the brand's colours where it has them, and the ink colour
// (currentColor, set inline: ui/ink.ts) for the one-colour marks, so they read on the dark ground in raea's window too.
const MARK: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = { "claude-acp": Claude, "codex-acp": OpenAI, kimi: Kimi, gemini: Gemini, opencode: OpenRouter }

/** Whether raea has this AI's mark. */
export const hasBrand = (id: string) => id in MARK

export function Brand({ id, className }: { id: string; className?: string }) {
  const Mark = MARK[id]
  const ink = useInked()
  if (!Mark) return null
  return <Mark aria-hidden className={cn("shrink-0 text-ink", className)} style={ink} />
}
