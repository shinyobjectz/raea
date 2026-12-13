// The face picker: an agent's face and name (11-23, Shane: DiceBear's animated avatars replace the old 3D bot). Its
// face stands big on the left, playing its animation; beside it the name, a row of styles (this face drawn in each)
// and a row of faces in the chosen style to pick from, with Shuffle for another row. Save sends
// PATCH /v1/agents/:id { look: { style, seed }, name }. It's a step of the sheet (sheet.js), not a dialog of its own:
// New agent steps into it (lookStep), and an agent's face opens it on a sheet by itself (creator).
import { toast } from "/ui.js"
import { flow, step } from "/sheet.js"
import { api, esc } from "/app.js"
import { STYLES, faceURL } from "/faces.js"

const CSS = `
.cr-stage { position: relative; background: radial-gradient(120% 80% at 50% 100%, #ebe6dc 0%, #f4f1eb 55%, #f9f7f3 100%); display: grid; place-items: center; overflow: hidden; }
.cr-stage img { width: min(62%, 240px); aspect-ratio: 1; border-radius: 22%; box-shadow: 0 18px 40px -18px rgba(20,20,22,.35); transition: transform .25s var(--ease); }
.cr-stage img.pop { transform: scale(1.04); }
.cr-name { border-radius: 8px; padding: 2px 8px !important; margin: -2px -8px 0 !important; width: calc(100% + 16px) !important; transition: background .15s; }
.cr-name:hover, .cr-name:focus { background: rgba(20,20,22,.04); }
.cr-head { display: flex; align-items: center; gap: 8px; margin-bottom: 9px; }
.cr-head b { font-size: 13px; font-weight: 600; }
.cr-head span { font-size: 13px; color: var(--ink-3); flex: 1; min-width: 0; }
.cr-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 6px; }
.cr-tile { aspect-ratio: 1; border-radius: 12px; border: 1px solid var(--line); background: var(--card); padding: 4px; cursor: pointer; display: grid; place-items: center; transition: border-color .15s, transform .15s var(--ease), background .15s; }
.cr-tile:hover { background: var(--col); transform: translateY(-1px); }
.cr-tile[aria-pressed="true"] { border-color: var(--ink); box-shadow: 0 0 0 1px var(--ink); background: var(--card); }
.cr-tile:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.cr-tile img { width: 100%; height: 100%; border-radius: 9px; display: block; }
.cr-row + .cr-row { margin-top: 18px; }
`
let styled = false
const DICE = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="12" height="12" rx="3"/><circle cx="5.5" cy="5.5" r=".9" fill="currentColor"/><circle cx="10.5" cy="10.5" r=".9" fill="currentColor"/><circle cx="10.5" cy="5.5" r=".9" fill="currentColor"/><circle cx="5.5" cy="10.5" r=".9" fill="currentColor"/></svg>`
const FACES_PER_ROW = 10
const seedWord = () => Math.random().toString(36).slice(2, 10)
const nameOf = (style) => STYLES.find(([k]) => k === style)?.[1] ?? style

/** the creator on its own sheet (from an agent's face); resolves the saved agent, or null */
export function creator(agent, { kicker = "Customize" } = {}) {
  return flow(() => lookStep(agent, { title: kicker }))
}

/** the picker as a step of the sheet on screen: the face on the left, the name and the rows on the right, Shuffle and
 *  Save in the sheet's foot (its close button and Escape cancel). New agent steps into it once the agent is made, so
 *  the agent's face is part of the same sheet. Resolves the saved agent (the same one when nothing changed), or null */
export async function lookStep(agent, { title = "Customize", back = false } = {}) {
  if (!styled) document.head.append(Object.assign(document.createElement("style"), { textContent: CSS })), (styled = true)
  const was = { style: agent.look?.style || STYLES[0][0], seed: agent.look?.seed || agent.id }
  let look = { ...was }
  return step({
    title, back, size: "stage", label: `Customize ${agent.name}`, ok: "Save",
    alt: { label: "Shuffle", icon: DICE, onClick: (ctx) => ctx.shuffle() },
    build(body, ctx) {
      const art = document.createElement("div")
      art.className = "sh-art cr-stage"
      art.innerHTML = `<img alt="">`
      ctx.step.classList.add("art")
      ctx.step.prepend(art)
      body.innerHTML = `<input class="sh-hero cr-name" maxlength="60" aria-label="Name" autocomplete="off" spellcheck="false">
        <section class="cr-row" data-axis="style"><div class="cr-head"><b>Style</b><span class="cr-val"></span></div><div class="cr-tiles" role="radiogroup" aria-label="Style"></div></section>
        <section class="cr-row" data-axis="seed"><div class="cr-head"><b>Face</b><span>Pick one, or Shuffle for more</span></div><div class="cr-tiles" role="radiogroup" aria-label="Face"></div></section>`
      const name = body.querySelector(".cr-name")
      name.value = ctx.prior?.name ?? agent.name
      if (ctx.prior?.look) look = ctx.prior.look
      // the face row: its own face first, then others in the same style
      let seeds = [look.seed, ...Array.from({ length: FACES_PER_ROW - 1 }, seedWord)]

      const big = art.querySelector("img")
      const tile = (l, on, axis, value, label) => `<button type="button" class="cr-tile" role="radio" aria-checked="${on}" aria-pressed="${on}" data-axis="${axis}" data-pick="${esc(value)}" title="${esc(label)}" aria-label="${esc(label)}"><img src="${faceURL(l)}" alt="" loading="lazy" draggable="false"></button>`
      function draw() {
        big.src = faceURL(look)
        body.querySelector('[data-axis="style"] .cr-val').textContent = nameOf(look.style)
        body.querySelector('[data-axis="style"] .cr-tiles').innerHTML = STYLES.map(([k, label]) => tile({ style: k, seed: look.seed }, look.style === k, "style", k, label)).join("")
        body.querySelector('[data-axis="seed"] .cr-tiles').innerHTML = seeds.map((s, i) => tile({ style: look.style, seed: s }, look.seed === s, "seed", s, `Face ${i + 1}`)).join("")
      }
      function pick(axis, value) {
        if (look[axis] === value) return
        look = { ...look, [axis]: value }
        ctx.touch()
        draw()
        big.classList.remove("pop"); void big.offsetWidth; big.classList.add("pop")
      }
      body.addEventListener("click", (e) => {
        const t = e.target.closest("[data-pick]")
        if (t) pick(t.dataset.axis, t.dataset.pick)
      })
      ctx.shuffle = () => {
        seeds = Array.from({ length: FACES_PER_ROW }, seedWord)
        pick("seed", seeds[0])
      }
      draw()
      return {
        value: () => ({ look, name: name.value.trim().replace(/\s+/g, " ") }),
        draft: () => ({ look, name: name.value }),
        focus: () => body.querySelector('[data-axis="style"] [aria-pressed="true"]'),
        dispose() {},
      }
    },
    /* ---------- saving: on the sheet, which stays open with the reason if it can't ---------- */
    async submit(v) {
      const body = {}
      if (v.look.style !== was.style || v.look.seed !== was.seed) body.look = { style: v.look.style, seed: v.look.seed }
      if (v.name && v.name !== agent.name) body.name = v.name
      if (!Object.keys(body).length) return agent
      const next = await api(`/v1/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify(body) })
      toast("Saved")
      return next
    },
  })
}
