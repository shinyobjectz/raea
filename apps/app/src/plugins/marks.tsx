import type { ComponentType, SVGProps } from "react"
import Comfy from "~icons/lobe/comfyui-color"
import Eleven from "~icons/lobe/elevenlabs"
import Fal from "~icons/lobe/fal-color"
import Fish from "~icons/lobe/fishaudio"
import GrokBot from "~icons/lobe/grokbot"
import OpenCode from "~icons/lobe/opencode"
import OpenRouter from "~icons/lobe/openrouter"
import Replicate from "~icons/lobe/replicate"
import Tripo from "~icons/lobe/tripo-color"
import Codex from "~icons/lobe/codex-color"
import Server from "~icons/solar/server-square-cloud-linear"
import Terminal from "~icons/solar/programming-linear"
import { cn } from "@/lib/cn"
import { useInked } from "@/ui/ink"
import { Brand } from "@/onboarding/brands"
import madeMark from "@/onboarding/marks/made.png"
import { Logo } from "@/publish/Logo"
import type { Plugin } from "./catalog"

// Each plugin's own mark, in a small tile: the AIs' marks (LobeHub's, as onboarding draws them), the networks' (Simple
// Icons, as Publish draws them), made.app's own picture, and a Solar icon where a service has no mark raea can draw
// (Modal, your own agent). One-colour marks take the ink colour, set inline (ui/ink.ts), so they read on the dark ground in raea's window too.

const LOBE: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  fal: Fal,
  fish: Fish,
  replicate: Replicate,
  tripo: Tripo,
  openrouter: OpenRouter,
  opencode: OpenCode,
  comfy: Comfy,
  elevenlabs: Eleven,
  "codex-acp": Codex,
  // Grok Bot's own mark, its app icon's face (LobeHub's grokbot)
  grokbot: GrokBot,
}
const NETWORKS = new Set(["drive", "youtube", "instagram", "tiktok", "facebook", "threads", "bluesky", "x", "linkedin", "slack", "discord", "dropbox"])
const BRANDS = new Set(["claude-acp", "kimi", "gemini"])

export function PluginMark({ plugin, size = "md" }: { plugin: Pick<Plugin, "id" | "name">; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "size-11 rounded-xl" : size === "sm" ? "size-6 rounded-md" : "size-9 rounded-lg"
  const mark = size === "lg" ? "size-6" : size === "sm" ? "size-3.5" : "size-5"
  const Lobe = LOBE[plugin.id]
  const ink = useInked()
  const ink2 = useInked(true)
  let inner
  if (BRANDS.has(plugin.id)) inner = <Brand id={plugin.id} className={mark} />
  else if (Lobe) inner = <Lobe aria-hidden className={cn("shrink-0 text-ink", mark)} style={ink} />
  else if (NETWORKS.has(plugin.id)) inner = <Logo network={plugin.id} className={mark} />
  else if (plugin.id === "made") inner = <img src={madeMark} alt="" className={cn("rounded-[3px]", mark)} />
  else if (plugin.id === "custom-acp") inner = <Terminal className={cn("text-ink-2", mark)} style={ink2} />
  else inner = <Server className={cn("text-ink-2", mark)} style={ink2} />
  return (
    <span className={cn("grid shrink-0 place-items-center border border-line bg-[oklch(1_0_0/3%)]", box)} aria-hidden data-mark={plugin.id}>
      {inner}
    </span>
  )
}
