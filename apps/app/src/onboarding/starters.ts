// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's starter picker.
// Delete it together with its test, or mount it again and drop this note.
import type { Answers, Makes } from "./state"

// The starters (raea apps/app starters/, docs/onboarding.feature OB3a): one per use case, each a folder with what the
// card says and the prompt the person's AI gets. A starter is offered for an AI only once Shane has watched its output
// on that AI and approved it (starter.json "approved"); RAEA_STARTERS=all on the host offers every one (tests, evals).

export interface Starter {
  id: string
  /** the About you answers ("What do you make?") that pick it */
  for: Makes[]
  /** what it makes, finishing "<AI> will …", with {brand} */
  words: string
  /** how long its first run took on each AI (preset id), measured by the starters' evaluation run (a maintainers' script) and rounded up to five minutes,
   *  so the card never promises less than a run took; an AI not measured yet gets the slowest */
  minutes: Record<string, number>
  needs: string[]
  /** the AIs (preset ids) Shane has approved its output on */
  approved: string[]
  prompt: string
}

const meta = import.meta.glob("../../starters/*/starter.json", { eager: true, import: "default" }) as Record<string, Omit<Starter, "prompt">>
const prompts = import.meta.glob("../../starters/*/prompt.txt", { eager: true, query: "?raw", import: "default" }) as Record<string, string>

export const STARTERS: Starter[] = Object.entries(meta).map(([file, m]) => ({ ...m, prompt: prompts[file.replace(/starter\.json$/, "prompt.txt")] ?? "" }))

/** The use cases in the order About you lists them, for a person who picked several. */
const ORDER: Makes[] = ["ads", "social", "motion", "games", "3d", "other"]

/** The starters this AI can be given, best first for these answers: what they make, then the rest. */
export function startersFor(answers: Answers, agent: string, all = false): Starter[] {
  const offered = STARTERS.filter((s) => all || s.approved.includes(agent))
  const picked = ORDER.filter((m) => answers.makes?.includes(m))
  const rank = (s: Starter) => {
    const i = picked.findIndex((m) => s.for.includes(m))
    // nothing picked, or "something else": motion graphics, which needs no footage
    return i >= 0 ? i : s.for.includes("other") ? picked.length : picked.length + 1
  }
  return [...offered].sort((a, b) => rank(a) - rank(b))
}

/** The brand's name: the site's (acme.com -> Acme), else the person's studio. */
export function brandName(answers: Answers, person?: string): string {
  const host = answers.site?.trim().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0]
  const word = host?.split(".")[0]
  if (word) return word.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
  return person ? `${person}'s studio` : "Your studio"
}

/** The starter's prompt for this brand. */
export function fill(s: Starter, brand: string, answers: Answers): string {
  const site = answers.site?.trim()
  return s.prompt
    .replaceAll("{brand}", brand)
    .replaceAll("{colors}", site ? `read ${brand}'s colours, fonts and logo with \`raea brand ${site}\` and use them` : "there's no brand kit yet; pick two colours that suit the name and say which")
    .replaceAll("{site}", site ? `Its site is ${site}.` : "There's no site.")
    .trim()
}

/** The minutes the card says for this AI: its own measured run, else the slowest measured. */
export const minutesFor = (s: Starter, agent: string) => s.minutes[agent] ?? Math.max(...Object.values(s.minutes))

/** The card's sentence: "<AI> will make …" (the minutes follow it, from minutesFor). */
export const said = (s: Starter, agent: string, brand: string) => `${agent} will ${s.words.replaceAll("{brand}", brand)}.`
