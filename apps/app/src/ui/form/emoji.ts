// The emoji picker's data (form/MarkField.tsx, frimousse): emojibase's, bundled with the app and loaded the first time
// the picker opens, never fetched from a CDN (raea's window may be offline, and the page loads nothing from outside).
// The same shaping frimousse does to what it fetches: groups as categories (no "component"), skin tones by name.
import type { EmojiData, EmojiDataResolver } from "frimousse"

type Raw = { emoji: string; label: string; group?: number; subgroup?: number; version: number; tags?: string[]; skins?: { emoji: string; tone?: number | number[] }[] }
type Messages = { groups: { key: string; message: string; order: number }[]; subgroups: { key: string; order: number }[]; skinTones: { key: string; message: string }[] }

const TONES = ["none", "light", "medium-light", "medium", "medium-dark", "dark"] as const
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

let loaded: Promise<EmojiData> | undefined

export const resolveEmojiData: EmojiDataResolver = () =>
  (loaded ??= Promise.all([import("emojibase-data/en/data.json"), import("emojibase-data/en/messages.json")]).then(([d, m]) => {
    const raw = (d.default ?? d) as unknown as Raw[]
    const messages = (m.default ?? m) as unknown as Messages
    const flags = messages.subgroups.find((s) => s.key === "country-flag" || s.key === "subdivision-flag")
    const groups = messages.groups.filter((g) => g.key !== "component")
    return {
      locale: "en",
      categories: groups.map((g) => ({ index: g.order, label: cap(g.message) })),
      skinTones: Object.fromEntries(messages.skinTones.map((t) => [t.key, cap(t.message)])) as EmojiData["skinTones"],
      emojis: raw
        .filter((e) => e.group !== undefined && groups.some((g) => g.order === e.group))
        .map((e) => {
          const skins = e.skins?.filter((s) => typeof s.tone === "number")
          return {
            emoji: e.emoji,
            category: e.group!,
            version: e.version,
            label: cap(e.label),
            tags: e.tags ?? [],
            countryFlag: (flags && e.subgroup === flags.order) || undefined,
            skins: skins?.length ? (Object.fromEntries(skins.map((s) => [TONES[s.tone as number], s.emoji])) as Record<Exclude<(typeof TONES)[number], "none">, string>) : undefined,
          }
        }),
    }
  }))
