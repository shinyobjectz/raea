// The person's AI by the name they know it as. Onboarding made a project of its own here once (OB3's "Your project",
// "<name>'s studio" with a starter task for the AI); a new studio's first project is Get Started now
// (host/get-started.ts; Shane 11-14: "it should only be Get Started").

const PRESET_NAMES: Record<string, string> = { "claude-acp": "Claude", "codex-acp": "ChatGPT", kimi: "Kimi", gemini: "Gemini" }

export const aiName = (agent?: string) => (agent ? (PRESET_NAMES[agent] ?? agent) : "Your AI")
