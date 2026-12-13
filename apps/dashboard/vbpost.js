// What posting the project takes (11-29, Shane: "make sure the agent can complete and ask questions until it can post
// the project ... posted as a project with tag assignments, deliverable expectations etc"). One list, shown beside the
// brief and sent to the agent with each turn (voicebox.ts postNote), so both see what's there and what's still missing:
//   where it goes (its workflow, and board), its client, what it delivers and when it's done (brief.ts's goal, set_goal),
//   each of the workflow's questions, and who signs it off.
// A row that's `needed` and empty holds Create project back until it's asked (voicebox.js submit).
//   postRows(s)        the rows for the session as it stands: { key, label, value, needed, field? }
//   drawPost(el, rows, onAsk)   the panel; a tap on an empty row asks for it
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

/** what a goal delivers, in a line: "3 cuts, 9:16 and 1:1, 15 to 30 s" or the rules goal's aim */
export function delivers(g) {
  if (!g) return null
  if (g.kind === "playable") return [`a playable ad`, g.orientation === "both" ? "portrait and landscape" : g.orientation, g.networks?.length ? g.networks.join(", ") : "every network", g.video ? "and its video" : ""].filter(Boolean).join(", ")
  if (g.kind !== "cut") return g.rules?.length ? `${g.aim} (${g.rules.length} check${g.rules.length === 1 ? "" : "s"})` : g.aim
  const n = g.count ?? g.cuts?.length ?? 0
  const sec = g.seconds ? (g.seconds[0] === g.seconds[1] ? `${g.seconds[0]} s` : `${g.seconds[0]} to ${g.seconds[1]} s`) : ""
  return [n ? `${n} cut${n === 1 ? "" : "s"}` : "", g.formats?.join(" and ") ?? "", sec].filter(Boolean).join(", ") || g.aim
}

export function postRows({ where, client, goal, asked = [], answers = {}, signoff }) {
  const rows = [
    { key: "where", label: "Goes to", value: where || null, needed: true },
    { key: "client", label: "Client", value: client || null, needed: false },
    { key: "delivers", label: "Delivers", value: delivers(goal), needed: true },
    { key: "done", label: "Done when", value: goal ? goal.aim : null, needed: true },
    ...asked.filter((f) => f.required || String(answers[f.key] ?? "").trim()).map((f) => ({ key: `q:${f.key}`, label: f.label, value: String(answers[f.key] ?? "").trim() || null, needed: !!f.required, field: f })),
    { key: "signoff", label: "Signs off", value: signoff ? signoff.name ?? signoff.email : null, needed: false },
  ]
  // "Done when" says the goal's aim; with a rules goal, Delivers already does
  return goal && goal.kind === "rules" ? rows.filter((r) => r.key !== "done") : rows
}

/** what's still needed, as the agent and Create project read it */
export const stillNeeded = (rows) => rows.filter((r) => r.needed && !r.value)

export function drawPost(el, rows, onAsk) {
  const left = stillNeeded(rows).length
  el.classList.toggle("on", true)
  el.innerHTML = `<h3>${left ? `To post it · ${left} to go` : "Ready to post"}</h3><dl>${rows.map((r) => `<div class="vb-pr${r.value ? " set" : r.needed ? " need" : ""}" data-k="${esc(r.key)}"><dt>${esc(r.label)}</dt><dd>${r.value ? esc(r.value.slice(0, 120)) : `<button type="button">${r.needed ? "Needed" : "Not yet"}</button>`}</dd></div>`).join("")}</dl>`
  el.querySelectorAll(".vb-pr button").forEach((b) => (b.onclick = () => onAsk(rows.find((r) => r.key === b.closest(".vb-pr").dataset.k))))
}
