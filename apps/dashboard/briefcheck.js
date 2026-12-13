// The brief as a checklist (Shane 11-29: "when approving I'd like a checklist of the things that were required in the
// brief at the top, better than this big block of text, and show that each hit, and some way to click it and leave a
// note on the brief/cut/rule"). A stop's report carries it (src/harness/brief-card.ts, from brief.ts and raea goal
// check). Two shapes of the same rows:
//   briefChecklist(card)  the side's list at a stop: each rule, met or short, a row to click to comment on it
//   briefPage(card)       the plan stop's page: the plan as raea will hold the work to it, set as a page to read
// A row is a button with data-brief="<the words a comment quotes>"; review.js turns a click into a comment about it.
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"

const GROUPS = ["Deliverables", "Cuts", "Says", "Never", "Questions"]
const MARK = { met: ["check", "Met"], short: ["x", "Short of the brief"], open: ["info", "Needs an answer"], unchecked: [null, "Not checked yet"] }
const mark = (state) => {
  const [g, title] = MARK[state] ?? MARK.unchecked
  return `<i class="bc-mark ${state}" title="${title}">${g ? glyph(g, 11) : ""}</i>`
}
/** what a comment on a row quotes: the rule, and how it stands */
/** one block of the brief page, commented on from a button in the margin at its left (11-30, Shane: "for comments we
 *  should use the blocks as a way to have a toolbar on the left to leave a comment on this block of the doc"); the
 *  block itself is plain content, nothing in it a button that looks like it opens something */
const blk = (q, inner, cls = "", tag = "div") => `<${tag} class="bp-blk${cls ? ` ${cls}` : ""}"><button type="button" class="bp-cmt" data-brief="${esc(q)}" title="Comment on this" aria-label="Comment on this">${glyph("comment", 14)}</button>${inner}</${tag}>`
const quoteOf = (r) => `Brief · ${r.group}: ${r.text}${r.detail ? ` (${r.detail})` : ""}`
const row = (r) => `<li><button type="button" class="bc-row ${r.state}" data-brief="${esc(quoteOf(r))}" title="Comment on this rule">${mark(r.state)}<span class="bc-text"><b>${esc(r.text)}</b>${r.detail ? `<small>${esc(r.detail)}</small>` : ""}</span>${glyph("comment", 13)}</button></li>`

/** the side's checklist: the count up top, then each group; the short and open ones first within it */
export function briefChecklist(card) {
  if (!card?.rows?.length) return ""
  const met = card.rows.filter((r) => r.state === "met").length
  const short = card.rows.filter((r) => r.state === "short").length
  const open = card.rows.filter((r) => r.state === "open").length
  const order = { short: 0, open: 1, unchecked: 2, met: 3 }
  const groups = GROUPS.map((g) => [g, card.rows.filter((r) => r.group === g).sort((a, b) => order[a.state] - order[b.state])]).filter(([, rs]) => rs.length)
  const head = `${met} of ${card.rows.length} met${short ? ` · <em class="bad">${short} short</em>` : ""}${open ? ` · <em class="open">${open} to answer</em>` : ""}`
  return `<section class="bc" aria-label="The brief">
    <header class="bc-head"><span>The brief</span><small>${head}</small></header>
    ${groups.map(([g, rs]) => `<div class="bc-group"><h4>${esc(g)}</h4><ul>${rs.map(row).join("")}</ul></div>`).join("")}
    <p class="bc-hint">Click a rule to comment on it.</p>
  </section>`
}

/** the plan stop's page: what will be made, to what rules, and what's still to decide */
export function briefPage(card, answers = {}) {
  if (!card) return ""
  const p = card.plan ?? {}
  const count = card.rows.find((r) => r.key === "count")
  const facts = [
    count && [`${count.text}`, count.state === "short" ? count.detail : null],
    card.formats?.length && [card.formats.join(" · "), "formats"],
    card.seconds && [`${card.seconds[0]}–${card.seconds[1]} s`, "each"],
  ].filter(Boolean)
  const lines = [["Who it's for", p.audience], ["What they should believe", p.believe], ["Voice", p.voice], ["Look", p.look], ["Sound", p.sound]].filter(([, v]) => v)
  const angles = new Map()
  for (const c of card.cuts ?? []) {
    const a = c.angle || (c.kind === "mashup" ? "Mashups" : "Cuts")
    if (!angles.has(a)) angles.set(a, [])
    angles.get(a).push(c)
  }
  const says = card.rows.find((r) => r.key === "say"), never = card.rows.find((r) => r.key === "never")
  const qs = card.rows.filter((r) => r.group === "Questions")
  const quote = (r) => esc(quoteOf(r))
  return `<article class="bp">
    <header class="bp-head">
      <p class="bp-kicker">The plan</p>
      <h1>${esc(card.title)}</h1>
      ${card.logline ? `<p class="bp-log">${esc(card.logline)}</p>` : ""}
      ${facts.length ? blk(`Brief · Deliverables: ${facts.map(([v, k]) => [v, k].filter(Boolean).join(" ")).join(", ")}`, `<dl class="bp-facts">${facts.map(([v, k]) => `<div${count && v === count.text && count.state === "short" ? ` class="short"` : ""}><dt>${esc(v)}</dt>${k ? `<dd>${esc(k)}</dd>` : ""}</div>`).join("")}</dl>`) : ""}
    </header>
    ${qs.some((r) => r.state === "open") ? `<section class="bp-sec bp-ask"><h2>To decide before it starts</h2><p class="bp-asknote">Pick an answer or write your own: they go with Approve or Send edits.</p><ul>${qs.filter((r) => r.state === "open").map((r) => `${askRow(r, answers)}`).join("")}</ul></section>` : ""}
    ${angles.size ? `<section class="bp-sec"><h2>What gets made</h2>${[...angles].map(([a, cs]) => `${blk(`Brief · Cuts: ${a}`, `<h3>${esc(a)}</h3><div class="bp-cuts">${cs.map((c, i) => `<div class="bp-cut"><span class="bp-n">${String(i + 1).padStart(2, "0")}</span><b>${esc(c.hook || c.id)}</b>${c.kind && c.kind !== "solo" ? `<small>${esc(c.kind)}</small>` : ""}${c.text ? `<small>text: ${esc(c.text)}</small>` : ""}</div>`).join("")}</div>`, "bp-angle")}`).join("")}</section>` : ""}
    ${lines.length ? `<section class="bp-sec"><h2>How it should feel</h2><dl class="bp-lines">${lines.map(([k, v]) => blk(`Brief · ${k}: ${v}`, `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)).join("")}</dl></section>` : ""}
    ${says || never || card.cta ? `<section class="bp-sec bp-words"><h2>Words</h2>
      ${says ? blk(quoteOf(says), `<dt>Always says</dt><dd>${esc(says.text)}</dd>`, "bp-rule") : ""}
      ${card.cta ? blk(`Brief · CTA: ${card.cta}`, `<dt>Ends on</dt><dd>“${esc(card.cta)}”</dd>`, "bp-rule") : ""}
      ${never ? blk(quoteOf(never), `<dt>Never</dt><dd>${esc(never.detail || never.text)}</dd>`, "bp-rule") : ""}
    </section>` : ""}
    ${p.notDoing?.length ? `<section class="bp-sec"><h2>Not doing</h2><ul class="bp-not">${p.notDoing.map((x) => blk(`Brief · Not doing: ${x}`, esc(x), "", "li")).join("")}</ul></section>` : ""}
    ${qs.some((r) => r.state === "met") ? `<section class="bp-sec"><h2>Answered</h2><ul class="bp-done">${qs.filter((r) => r.state === "met").map((r) => `<li><b>${esc(r.text)}</b><small>${esc(r.detail || "")}</small></li>`).join("")}</ul></section>` : ""}
    <p class="bc-hint">Comment on a block from the button at its left, or select any words.</p>
  </article>`
}

/** one open question as a form question (11-30, Shane: "multiple choice ... like form questions that can answer in the
 *  doc so they dont have to comment on them only"): its choices (brief-card.ts options), a box for an answer of your own,
 *  and Comment for anything more. answers["brief:<key>"] is what's picked or typed; review.js keeps and sends it */
function askRow(r, answers) {
  const key = `brief:${r.key}`, now = answers[key] ?? ""
  // (a card saved before choices had details holds plain strings)
  const opts = (r.options ?? []).map((o) => (typeof o === "string" ? { label: o } : o)).filter((o) => o?.label)
  const picked = opts.some((o) => o.label === now)
  const typed = now && !picked ? now : ""
  const radio = (on) => `<i class="bp-radio" aria-hidden="true"></i>`
  // a real choice list (11-30, Shane: "real multiple choice lists, not badges in a row, so the agent can ask more
  // specific choices"): one row per choice with what it means under it, then a row to answer in your own words
  return `<li class="bp-q bp-blk${now ? " done" : ""}" data-bq="${esc(key)}"><button type="button" class="bp-cmt" data-brief="${esc(quoteOf(r))}" title="Comment on this question" aria-label="Comment on this question">${glyph("comment", 14)}</button>
    <div class="bp-qt"><b>${esc(r.text)}</b>${r.from ? `<small>The brief: “${esc(r.from)}”</small>` : ""}</div>
    <div class="bp-opts" role="radiogroup" aria-label="${esc(r.text.slice(0, 80))}">
      ${opts.map((o) => `<button type="button" role="radio" class="bp-opt" aria-checked="${now === o.label}" data-bq-opt="${esc(o.label)}">${radio()}<span><b>${esc(o.label)}</b>${o.detail ? `<small>${esc(o.detail)}</small>` : ""}</span></button>`).join("")}
      <label class="bp-opt bp-other${typed ? " on" : ""}">${radio()}<input class="bp-own" type="text" data-bq-own value="${esc(typed)}" placeholder="${opts.length ? "Something else…" : "Your answer…"}" aria-label="Your own answer"></label>
    </div>
  </li>`
}
