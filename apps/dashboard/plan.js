// What a plan doesn't include, and what's used up, said where the person hit it (11-25, Shane: "clear upsell
// opportunities or clear blocks when trying to do something on a free plan versus a paid plan or when something is over
// usage"). The API refuses with a code (plan_required; a *_spent code when the month's or a budget's amount is used
// up: voice_spent, budget_spent); a caller that would toast "Couldn't: ..." hands the error here instead and gets a card that says what the
// thing is part of, and the way to it. One place, so every block reads the same.
import { ask, toast } from "/ui.js"

/** where a person changes their plan: their account on raea.io from the app, the prices anywhere else */
export const PLANS_URL = globalThis.raeaDesktop ? "https://raea.io/account/billing/" : "https://raea.io/pricing/"

/** the plan doesn't include it */
// (by its code, never by 402 alone: "no agent is connected to run this" is a 402 too, and no plan fixes it)
export const needsPlan = (e) => e?.code === "plan_required"
/** the plan includes it and this month's amount is used up */
// (a 429 alone is "slow down", not a limit: too many comments in a minute, a check tried too often today)
export const usedUp = (e) => /(_spent|storage_full|over_storage)$/.test(e?.code ?? "")

/** what each thing is part of, in a line: the card's title and what the plan adds */
const WHAT = {
  publish: { title: "Publishing is part of raea Pro", body: "Post finished work to TikTok, Instagram, YouTube and the rest, now or on a schedule, straight from the project. Pro and Studio include it." },
  share: { title: "Review links are part of raea Pro", body: "A review link keeps the file in raea's cloud storage so anyone can open it and leave notes. Pro and Studio include it." },
  workflow: { title: "This workflow needs a paid plan", body: "Running agents on raea's own computers and paid tools is part of Pro and Studio. On this computer, with your own AI, workflows are free." },
  voice: { title: "Voice comes with raea Studio", body: "Talk a brief through with Ideate: Studio has 300 minutes a month. Pro and Free type." },
  clients: { title: "Filling clients in comes with raea Pro", body: "raea reads a client's logo, colours, what it does and its contact address from its brand on the web. Pro and Studio include it; you can always fill them in yourself." },
  brand: { title: "Your own branding comes with Enterprise", body: "Your logo and colour on review links and decks, in place of raea's." },
  storage: { title: "Your cloud storage is full", body: "Make room, or move to a plan with more: Pro has 250 GB, Studio 1 TB." },
  computers: { title: "Your plan's computers are all in use", body: "Remove one you don't use in Settings → Computers, or move to a plan with more: Pro has two, Studio ten." },
  spend: { title: "This budget is spent", body: "The agent's budget for paid models and tools is used up. Raise it in Settings, or wait for it to start again." },
}

/** the card: what it is, why it's refused (the API's own words), and the way to the plans. True when they went. */
export async function upgrade(kind, e) {
  const w = WHAT[kind] ?? { title: "This is part of a paid plan", body: "" }
  const said = e?.message && !/^\d+$/.test(e.message) && !w.body.includes(e.message) ? e.message.replace(/: upgrade in Settings -> Plan$/, "") : ""
  const go = await ask({ title: w.title, body: [w.body, said && said.length < 200 && !/part of raea Pro/.test(said) ? said : ""].filter(Boolean).join(" "), ok: usedUp(e) && kind === "spend" ? "Open Settings" : "See plans" })
  if (!go) return false
  if (usedUp(e) && kind === "spend") location.hash = "#/settings"
  else window.open(PLANS_URL, "_blank", "noopener")
  return true
}

/** an error from the API shown as what it is: the plan's card for a refusal a plan fixes, the month's card for one
 *  that's used up, a toast for anything else. `kind` names what was being done (publish, share, workflow...). */
export function refused(e, kind, did = "") {
  if (needsPlan(e)) return void upgrade(kind, e)
  if (usedUp(e)) return void upgrade(/storage/.test(e?.code ?? "") ? "storage" : e?.code === "voice_spent" ? "voice" : "spend", e)
  toast(`Couldn't${did ? ` ${did}` : ""}: ${e?.message ?? e}`)
}

/** a small line beside a control that a plan gates, before it's pressed: "Pro" and what it opens */
export const planChip = (plan = "Pro", title = "") => `<span class="plan-chip" title="${title.replace(/"/g, "&quot;")}">${plan}</span>`

const css = document.createElement("style")
css.textContent = `.plan-chip { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; margin-left: 6px; border-radius: 999px; font: 600 10.5px/1 var(--sans, system-ui); letter-spacing: .02em; color: var(--ink-2, #555); border: 1px solid var(--line, #d9d9de); vertical-align: middle }`
document.head.appendChild(css)

// the app's own Settings rows (raea.app's React, v3/places.tsx) open the same card: one way to a plan everywhere (11-26)
globalThis.raeaPlan = { upgrade, planChip, PLANS_URL }
