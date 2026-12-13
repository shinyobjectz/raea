// What an Ideate session makes (11-29, Shane: "the agent's primary objective is to create a brief.ts ... raea goal is
// the outcome we want to see"): the project's brief.ts, whose `goal` raea goal holds the finished work to at every stop.
// The agent sets it with set_goal (voicebox.ts); the person reads it in the document as its "Done when" section, which
// is also what every quoted line of a cut goal quotes, so raea's quotes pack finds each one in brief.md.
//   goalOf(args)          the call's arguments as a goal, or null: { kind: "cut" | "playable" | "rules", aim, ... }
//   goalMd(goal)          the "Done when" section's Markdown
//   goalTs(goal)          the goal as brief.ts writes it: cut({ aim, cut: {...} }), playable({ aim, playable: {...} })
//                         or rules({ aim, rules })
export const DONE_WHEN = "Done when"

const s = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n)
const id = (v) => s(v, 40).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "")
const list = (v, n = 12) => (Array.isArray(v) ? v : []).map((x) => s(x, 200)).filter(Boolean).slice(0, n)
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null)
const SHAPES = new Set(["9:16", "16:9", "1:1", "4:5"])
const ORIENTATIONS = new Set(["both", "portrait", "landscape"])
const NETWORKS = ["applovin", "unity", "google", "meta", "moloco", "mintegral", "tiktok", "liftoff"]
/** a playable's game, where raea playable reads it (raea integrations/playable/specs/playables.feature PA19) */
export const PLAYABLE_GAME = "playable.tsx"

export function goalOf(a) {
  const aim = s(a?.aim)
  if (!aim) return null
  if (a.kind === "playable") {
    const sec = Array.isArray(a.seconds) ? a.seconds.map(num).filter(Boolean) : []
    const rules = (Array.isArray(a.rules) ? a.rules : []).map((r) => ({ id: id(r?.id), says: s(r?.says) })).filter((r) => r.id && r.says).slice(0, 20)
    return {
      kind: "playable",
      aim,
      orientation: ORIENTATIONS.has(a.orientation) ? a.orientation : "both",
      networks: list(a.networks, 8).filter((n) => NETWORKS.includes(n)),
      seconds: sec.length === 2 && sec[0] <= sec[1] ? sec : null,
      video: a.video === true,
      rules,
    }
  }
  if (a.kind !== "cut") {
    const rules = (Array.isArray(a.rules) ? a.rules : []).map((r) => ({ id: id(r?.id), says: s(r?.says) })).filter((r) => r.id && r.says).slice(0, 20)
    return { kind: "rules", aim, rules }
  }
  const sec = Array.isArray(a.seconds) ? a.seconds.map(num).filter(Boolean) : []
  // each cut by its id only: how it plays is the document's (12-05: brief.ts holds what the brief asks, no beats the
  // session invents to grade itself by)
  const cuts = (Array.isArray(a.cuts) ? a.cuts : []).slice(0, 20).map((c) => ({ id: id(c?.id) })).filter((c) => c.id)
  return {
    kind: "cut",
    aim,
    formats: list(a.formats, 4).filter((f) => SHAPES.has(f)),
    seconds: sec.length === 2 && sec[0] <= sec[1] ? sec : sec.length === 1 ? [sec[0], sec[0]] : null,
    count: num(a.count) ? Math.round(a.count) : null,
    cuts,
    say: list(a.say),
    never: list(a.never),
    cta: s(a.cta, 200),
  }
}

const q = (t) => `"${t}"`
const len = ([a, b]) => (a === b ? `${a} s` : `${a} to ${b} s`)
/** the count's own words, as the Done when section says them (its `from`) */
const countWords = (g) => `${g.count} cut${g.count === 1 ? "" : "s"}`

export function goalMd(g) {
  if (!g) return ""
  const out = [g.aim, ""]
  if (g.kind === "rules") return [...out, ...g.rules.map((r) => `- ${r.says}`)].join("\n").trim()
  if (g.kind === "playable") {
    const shape = g.orientation === "both" ? "portrait and landscape" : g.orientation
    out.push(`- A playable ad, ${shape}, each network's page under 5 MB${g.networks.length ? ` (${g.networks.join(", ")})` : " (every network)"}`)
    if (g.seconds) out.push(`- ${len(g.seconds)} of play before the end card`)
    if (g.video) out.push("- A video of it too, from the same game")
    return [...out, ...g.rules.map((r) => `- ${r.says}`)].join("\n").trim()
  }
  const shape = [g.count ? countWords(g) : "", g.formats.length ? g.formats.join(", ") : "", g.seconds ? len(g.seconds) : ""].filter(Boolean).join(", ")
  if (shape) out.push(`- ${shape}`)
  for (const t of g.say) out.push(`- Every cut says ${q(t)}`)
  for (const t of g.never) out.push(`- No cut says ${q(t)}`)
  if (g.cta) out.push(`- Every cut ends on ${q(g.cta)}`)
  for (const c of g.cuts) {
    out.push(`- **${c.id}**`)
  }
  return out.join("\n").trim()
}

const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length)))

/** the goal as brief.ts's value: its preset's name and the object it takes */
export function goalValue(g) {
  if (g.kind === "rules") return { preset: "rules", value: drop({ aim: g.aim, rules: g.rules }) }
  if (g.kind === "playable") {
    const playable = drop({ game: PLAYABLE_GAME, orientation: g.orientation === "both" ? null : g.orientation, networks: g.networks, seconds: g.seconds, video: g.video || null })
    return { preset: "playable", value: drop({ aim: g.aim, playable, rules: g.rules.map((r) => ({ id: r.id, says: r.says })) }) }
  }
  const phrase = (t) => ({ text: t, from: t })
  const cut = drop({
    brief: "brief.md",
    count: g.count ? { value: g.count, from: countWords(g) } : null,
    seconds: g.seconds,
    formats: g.formats,
    cuts: g.cuts.map((c) => ({ id: c.id })),
    say: g.say.map(phrase),
    never: g.never.map(phrase),
    cta: g.cta ? phrase(g.cta) : null,
  })
  return { preset: "cut", value: drop({ aim: g.aim, cut }) }
}

export function goalTs(g) {
  if (!g) return ""
  const { preset, value } = goalValue(g)
  return `${preset}(${JSON.stringify(value, null, 2)})`
}
