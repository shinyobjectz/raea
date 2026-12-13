// What a new channel starts as when a person gave only a sentence (docs/organize.md): "what is it?" gets a short
// name and an emoji. The page names it at once from the sentence (src/model/naming.ts); this answers a
// moment later and replaces that name only if nobody has changed it since. No button asks for it.
import { ask } from "./director.ts"

const CHANNEL = `You name channels in a creative studio's workspace. A channel is one client, game, show or campaign.
Given one sentence on what the channel is, answer with JSON only: {"name": "...", "emoji": "..."}
name: 1 to 3 words, how people would say it in passing ("Acme spring drop", "Pong", "Ides of March"), no #, no
quotes, no dates, under 28 characters. emoji: one emoji that fits the subject, not a generic one (no ✨, 🚀, 📁).`

export async function suggestChannel(about: string): Promise<{ name?: string; emoji?: string }> {
  const out = (await ask(CHANNEL, "", about.slice(0, 400), "name a new channel")) as { name?: unknown; emoji?: unknown }
  const name = typeof out.name === "string" ? out.name.replace(/#/g, "").trim().slice(0, 40) : undefined
  // one emoji: a pictograph and whatever joins or modifies it
  const emoji = typeof out.emoji === "string" ? /\p{Extended_Pictographic}(\p{Emoji_Modifier}|️|‍\p{Extended_Pictographic})*/u.exec(out.emoji)?.[0] : undefined
  return { name: name || undefined, emoji }
}
