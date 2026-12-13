// The Plugins page's catalog: everything raea can connect to, by what it's for. How each one connects is real or it
// says "Coming soon": an ACP agent gets ready through Your AI (host/onboard-ai.ts) and runs the workspace's agents; an
// account on a network connects through raea-api's sign-in (host/publish.ts, apps/site/api/src/connect); a keyed service
// keeps its keys in this Mac's Keychain and writes the one in use where `raea gen` reads it (host/plugins.ts); an app on
// this computer that can't run raea's agents (Grok Bot) gets raea's skill and opens from here (host/grokbot.ts).
import { osWords } from "../lib/machine.ts"

export type Category = "agents" | "storage" | "social" | "generation" | "compute"

export const CATEGORIES: { id: Category; label: string; line: string }[] = [
  { id: "agents", label: "Agents", line: "The AIs that run your agents, over ACP. Bring the one you already pay for." },
  { id: "storage", label: "Storage", line: "Where footage and files come from." },
  { id: "social", label: "Social", line: "Where finished work is published. raea posts only when you press Publish." },
  { id: "generation", label: "Generation", line: "Image, video, voice and 3D models for raea gen." },
  { id: "compute", label: "Compute", line: "GPUs and servers of your own that raea gen can run on." },
]

export type How =
  /** an ACP agent: Your AI's preset id */
  | { kind: "acp"; preset: string; harness?: string }
  /** any ACP command of your own */
  | { kind: "custom-acp" }
  /** an account on a network, through raea-api: its provider id */
  | { kind: "oauth"; provider: string; handle?: boolean }
  /** an app on this computer raea gives its skill to and opens, not an AI it runs (host/grokbot.ts) */
  | { kind: "app"; app: "grokbot" }
  /** keys kept on this computer (host/plugins.ts KEYED): its id, and where a key is made */
  | { kind: "key"; plugin: string; keysAt: string; signIn?: "openrouter" }
  | { kind: "soon" }

export interface Plugin {
  id: string
  name: string
  category: Category
  line: string
  how: How
  /** words a search also matches */
  also?: string
}

export const PLUGINS: Plugin[] = [
  { id: "claude-acp", name: "Claude", category: "agents", line: "Claude Code over ACP, signed in with your Claude plan or an Anthropic key.", how: { kind: "acp", preset: "claude-acp", harness: "claude-acp" }, also: "anthropic claude code" },
  { id: "codex-acp", name: "ChatGPT", category: "agents", line: "OpenAI's Codex over ACP, signed in with your ChatGPT plan.", how: { kind: "acp", preset: "codex-acp", harness: "codex-acp" }, also: "openai codex gpt" },
  { id: "kimi", name: "Kimi", category: "agents", line: "Moonshot's Kimi Code over ACP, signed in with your Kimi membership.", how: { kind: "acp", preset: "kimi", harness: "kimi" }, also: "moonshot kimi acp" },
  { id: "gemini", name: "Gemini", category: "agents", line: "Google's Antigravity over ACP, signed in with your Google account or a Gemini API key.", how: { kind: "acp", preset: "gemini", harness: "gemini" }, also: "google gemini cli antigravity" },
  { id: "opencode", name: "OpenCode", category: "agents", line: "Every OpenRouter model through OpenCode, on one OpenRouter key.", how: { kind: "acp", preset: "opencode" }, also: "openrouter opencode" },
  { id: "grokbot", name: "Grok Bot", category: "agents", line: "xAI's Grok Bot app. It works on a computer of its own, so raea gives it the raea skill and it runs raea here.", how: { kind: "app", app: "grokbot" }, also: "grok xai grokbot desktop app" },
  { id: "custom-acp", name: "Your own agent", category: "agents", line: "Any command that speaks ACP over stdio, started in the project's folder.", how: { kind: "custom-acp" }, also: "acp custom command stdio" },

  { id: "drive", name: "Google Drive", category: "storage", line: "Pick files from Drive and bring them into a library or a post.", how: { kind: "oauth", provider: "drive" }, also: "google files footage" },
  { id: "dropbox", name: "Dropbox", category: "storage", line: "Footage and files from Dropbox.", how: { kind: "soon" } },

  { id: "youtube", name: "YouTube", category: "social", line: "Upload videos and Shorts to your channels.", how: { kind: "oauth", provider: "youtube" }, also: "google shorts" },
  { id: "instagram", name: "Instagram", category: "social", line: "Post Reels to Instagram professional accounts.", how: { kind: "oauth", provider: "instagram" }, also: "meta reels" },
  { id: "tiktok", name: "TikTok", category: "social", line: "Post videos to TikTok, as you or as drafts.", how: { kind: "oauth", provider: "tiktok" } },
  { id: "facebook", name: "Facebook", category: "social", line: "Post videos and Reels to your Pages.", how: { kind: "oauth", provider: "facebook" }, also: "meta pages" },
  { id: "threads", name: "Threads", category: "social", line: "Post to Threads.", how: { kind: "oauth", provider: "threads" }, also: "meta" },
  { id: "bluesky", name: "Bluesky", category: "social", line: "Post to Bluesky, signed in through your own server.", how: { kind: "oauth", provider: "bluesky", handle: true }, also: "atproto" },
  { id: "x", name: "X", category: "social", line: "Post videos to X.", how: { kind: "oauth", provider: "x" }, also: "twitter" },
  { id: "linkedin", name: "LinkedIn", category: "social", line: "Post videos to your profile or company pages.", how: { kind: "oauth", provider: "linkedin" } },
  { id: "slack", name: "Slack", category: "social", line: "Send finished work to a channel for review.", how: { kind: "oauth", provider: "slack" } },
  { id: "discord", name: "Discord", category: "social", line: "Send finished work to a server's channel.", how: { kind: "oauth", provider: "discord" } },

  { id: "made", name: "made.app", category: "generation", line: "Images and video from every major model, on one account.", how: { kind: "key", plugin: "made", keysAt: "https://www.made.app/account/api-keys" }, also: "image video" },
  { id: "fal", name: "fal", category: "generation", line: "Fast image, video and audio models, billed by fal.", how: { kind: "key", plugin: "fal", keysAt: "https://fal.ai/dashboard/keys" }, also: "flux kling image video" },
  { id: "replicate", name: "Replicate", category: "generation", line: "Run open models on Replicate's GPUs.", how: { kind: "key", plugin: "replicate", keysAt: "https://replicate.com/account/api-tokens" } },
  { id: "openrouter", name: "OpenRouter", category: "generation", line: "Language and image models from every lab, on one key.", how: { kind: "key", plugin: "openrouter", keysAt: "https://openrouter.ai/keys", signIn: "openrouter" }, also: "llm image gemini" },
  { id: "fish", name: "Fish Audio", category: "generation", line: "Voices and text to speech.", how: { kind: "key", plugin: "fish", keysAt: "https://fish.audio/app/api-keys" }, also: "voice tts speech audio" },
  { id: "tripo", name: "Tripo", category: "generation", line: "3D models from a picture or a line of text.", how: { kind: "key", plugin: "tripo", keysAt: "https://platform.tripo3d.ai/api-keys" }, also: "3d mesh glb" },
  { id: "elevenlabs", name: "ElevenLabs", category: "generation", line: "Voices, sound effects and music.", how: { kind: "soon" }, also: "voice audio" },

  { id: "modal", name: "Modal", category: "compute", line: "Your own GPU code and ComfyUI servers, deployed on Modal.", how: { kind: "key", plugin: "modal", keysAt: "https://modal.com/settings/tokens" }, also: "gpu serverless" },
  { id: "comfy", name: "ComfyUI", category: "compute", line: osWords("A ComfyUI server of your own: this Mac, a rented GPU or Modal."), how: { kind: "key", plugin: "comfy", keysAt: "https://docs.comfy.org" }, also: "workflow gpu" },
]
/** The ACP agents in the one order every menu lists them: Claude Code first, then the rest as above (Shane). */
export const AGENT_ORDER: readonly string[] = PLUGINS.flatMap((p) => (p.how.kind === "acp" ? [p.how.preset] : []))

/** The plugins a search and a category show, in catalog order. */
export function filter(list: Plugin[], q: string, category: Category | "all"): Plugin[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((p) => {
    if (category !== "all" && p.category !== category) return false
    const hay = `${p.name} ${p.line} ${p.also ?? ""} ${p.category}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}
