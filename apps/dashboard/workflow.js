// A board's workflow builder: one line from New project to Delivered. At the top, what New project asks (the studio's
// Tiptap question editor, kept as it was, with each choice's options typed in or synced from a source); then the steps,
// each a person's (fills in or decides) or an agent's (makes something and checks it before it moves on); then where
// it's delivered. Drag a step by its grip (or Alt+Up and Down on it) to move it, the + between steps adds one there,
// and a step's ⋯ moves, duplicates or deletes it. flow.js says where a workflow is kept and how it's saved.
import { fetchUrl } from "/base.js"
import { esc, api, panel } from "/app.js"
import { toast, openMenu, dropdown, icon, logo, ask } from "/ui.js"
import * as B from "/boards.js"
import { flowOf, saveFlow, newStep, problems, reviewOf, inOrder, apiKeepsFlows, STOPS, ORDER } from "/flow.js"
import { stepCard } from "/stepcard.js"
import { watchSources, keyOfLabel } from "/qsource.js"
import { list } from "/sources.js"
import { addStyles } from "/workflow-css.js"

const INFO = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5h.01"/></svg>`
const DONE = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`
const APPS = { trello: "Trello", asana: "Asana", linear: "Linear", jira: "Jira", slack: "Slack", notion: "Notion", monday: "Monday", clickup: "ClickUp", airtable: "Airtable", github: "GitHub" }

let assets = null
/** the studio editor's styles and icon sprite, once */
function editorAssets() {
  return (assets ??= (async () => {
    const l = document.createElement("link")
    l.rel = "stylesheet"
    l.href = "/editor.css"
    document.head.append(l)
    const box = document.createElement("div")
    box.innerHTML = await (await fetchUrl("/sprite.svg")).text()
    document.body.prepend(box.firstElementChild)
    await new Promise((r) => (l.sheet ? r() : l.addEventListener("load", r, { once: true })))
  })())
}

/** where a delivered project goes, in words */
function deliveredLine(t) {
  const via = t?.reply?.via
  if (via === "item") return `Back on its ${APPS[t.watch?.app] ?? "tool"} ${t.watch?.app === "trello" ? "card" : "item"}, and into the library`
  if (via === "email") return "Emailed to whoever asked, and into the library"
  if (via === "webhook") return "Posted back to the app that asked, and into the library"
  return "Into the library, on the project"
}

/** opens a board's workflow (or an agent's own, b.kind "agent") in the panel */
const EVERY = { "+1d": "every day", "+1w": "every week", "+1m": "every month" }
/** how a workflow's projects start, in a line */
function startsFrom(b) {
  if (b.kind === "schedule") return `A schedule: ${EVERY[b.schedule?.repeat] ?? "once"}${b.note ? `, given “${b.note.slice(0, 80)}”` : ""}`
  if (b.kind === "webhook") return "A webhook: another app posts to its address"
  if (b.kind === "board") return `${b.app ? b.app[0].toUpperCase() + b.app.slice(1) : "A tool"}${b.watch?.where ? `: a card in ${b.watch.where}` : ""}`
  return "New project in the studio, or its link sent to a client"
}
/** a workflow's editor. A workflow (11-23, Shane: "the workflow builder should be a full page editor, not a sidebar")
 *  opens as its page, #/workflows/<id> (wfpage.js), which draws this editor into itself when you press Edit: `opts.host`
 *  stands in for the panel ({show}), `opts.startHtml` is the page's own "How it starts" card (`opts.endHtml` its
 *  Delivered card: where deliveries also go), `opts.extra()` what those
 *  card adds to the save, `opts.ready({changed})` lets the page mark it changed, `opts.saved()` follows a save. Opened
 *  without a host (a button elsewhere), it goes to that page, in edit mode. An agent's own workflow stays in the panel. */
export async function editWorkflow(b, opts = {}) {
  if (!opts.host && b.kind !== "agent") { location.hash = `#/workflows/${encodeURIComponent(b.id)}?edit`; return }
  addStyles()
  const [ed] = await Promise.all([import("/studio/page.js"), editorAssets()])
  const { boards, agents, triggers } = await B.load(true)
  const a = agents.find((x) => x.id === b.agent)
  if (!a) return toast("Its agent is gone")
  const trigger = b.kind === "agent" ? null : triggers.find((t) => t.id === b.id) ?? null
  const [skills, people] = await Promise.all([api("/v1/skills").then((r) => r.data ?? []).catch(() => []), list({ kind: "raea", list: "people" }, { by: "id" }).then((r) => r.items.map(({ icon: _i, ...p }) => p)).catch(() => [])])
  const flow = flowOf(b, a, trigger)
  const steps = structuredClone(flow.steps)
  const sources = { ...flow.sources }
  const others = boards.filter((x) => x.agent === a.id && x.id !== b.id)
  const live = apiKeepsFlows(trigger) && b.kind !== "agent"
  let editor = null, dirty = false, watcher = null
  const cards = new Map() // step id -> its card

  const note = b.kind === "agent"
    ? `${B.headIcon(a.look, 14)}<span>${esc(a.name)}'s own workflow: its questions and stops are where every workflow on it starts. A workflow's own steps are kept on that workflow.</span>`
    : live
      ? `${INFO}<span>This workflow's questions and steps are its own, kept on it.</span>`
      : `${INFO}<span><b>Steps are kept in this browser until the API change ships.</b> Saving puts the questions on ${esc(a.name)}'s Input${others.length ? ` (${others.map((x) => esc(x.name)).join(", ")} ask${others.length === 1 ? "s" : ""} them too)` : ""} and its stops (<span id="wf-stops"></span>) on ${esc(a.name)}.</span>`

  ;(opts.host ?? panel).show({
    id: `form:${b.id}`,
    title: b.name,
    sub: `<span>${b.kind === "agent" ? B.headIcon(a.look, 14) : B.boardIcon(b, 14)}</span><span>How it starts, what it asks, and every step to Delivered</span>`,
    body: `<div class="wf" id="wf">
      ${opts.host && live ? "" : `<p class="wf-note">${note}</p>`}
      <p class="wf-note warn" id="wf-order" hidden></p>
      <ol class="wf-line" id="wf-line">
        <li class="wf-node wf-how" style="margin-bottom:22px"><span class="wf-dot">${b.kind === "form" || b.kind === "agent" ? icon("form", 16) : B.boardIcon(b, 16)}</span>
          ${opts.startHtml ?? `<div class="wf-card"><div class="wf-head"><span class="wf-t"><b>Starts from</b><small>${esc(startsFrom(b))}</small></span></div></div>`}</li>
        <li class="wf-node wf-start${flow.questions.length ? "" : " open"}"><span class="wf-dot">${icon("form", 16)}</span>
          <div class="wf-card"><div class="wf-head" tabindex="0" role="button" aria-expanded="${!flow.questions.length}" id="wf-start-h"><span class="wf-t"><b>${b.kind === "form" || b.kind === "agent" ? "New project asks" : "Each project asks"}</b><small id="wf-qs"></small></span><span class="wf-kind" id="wf-qn"></span><span class="wf-ib" aria-hidden="true"><svg class="wf-chev" width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 4.5l3 3 3-3"/></svg></span></div>
          <div class="wf-body"><div class="fe" id="fe"></div><button class="fe-add" id="fe-add" type="button">+ Add a question</button></div></div></li>
        <li class="wf-node wf-end" id="wf-end"><span class="wf-dot">${DONE}</span>${opts.endHtml ?? `<div class="wf-card"><div class="wf-end-t"><b>Delivered</b><small>${esc(deliveredLine(trigger))}</small></div></div>`}</li>
      </ol>
      <div class="wf-tip">${icon("hand", 13)}<span>Drag a step by its grip to move it, or Alt+↑ and Alt+↓ on it. The + between steps adds one there.</span></div>
      <div class="wf-probs" id="wf-probs"></div>
    </div>`,
    act: `<div class="row2"><span class="fe-state" id="fe-state">Saved</span><button class="primary" id="fe-save" disabled>Save</button></div>`,
    onClose: () => { editor?.destroy(); watcher?.stop(); cards.forEach((c) => c.destroy?.()); document.querySelector("#panel")?.classList.remove("wf-wide") },
    wire: (el) => {
      const root = el.querySelector("#wf"), line = el.querySelector("#wf-line"), end = el.querySelector("#wf-end")
      const save = el.querySelector("#fe-save"), st = el.querySelector("#fe-state"), probs = el.querySelector("#wf-probs")
      if (!opts.host) {
        el.classList.add("wf-wide")
        // another page's panel replacing this one takes the width back
        const mo = new MutationObserver(() => { if (!document.contains(root)) { el.classList.remove("wf-wide"); mo.disconnect() } })
        mo.observe(el.querySelector("#p-body"), { childList: true })
      }

      const check = () => {
        const { problems: qp } = ed.writeInput(editor.state.doc)
        const all = [...qp, ...problems(steps), ...(opts.problems?.() ?? [])]
        probs.innerHTML = all.map((p) => `<div>${esc(p)}</div>`).join("")
        save.disabled = !dirty || all.length > 0
        st.textContent = dirty ? "Not saved" : "Saved"
        const qs = ed.writeInput(editor.state.doc).input
        el.querySelector("#wf-qn").textContent = `${qs.length} question${qs.length === 1 ? "" : "s"}`
        el.querySelector("#wf-qs").textContent = qs.length ? qs.map((f) => f.label).join(" · ") : "Nothing yet: open it to add the questions"
        const stopsNow = el.querySelector("#wf-stops")
        if (stopsNow) stopsNow.textContent = reviewOf(steps).map((r) => a.stages?.[r]?.name ?? STOPS[r].name).join(", ") || "none"
        const order = el.querySelector("#wf-order")
        const noStop = !steps.some((s) => s.kind === "person")
        order.hidden = (live || inOrder(steps)) && !noStop
        order.innerHTML = noStop ? `${INFO}<span>No step stops for a person: its projects run straight through to Delivered.</span>` : `${INFO}<span>The live API keeps an agent's stops in one order (${ORDER.map((r) => STOPS[r].name).join(", ")}). This order is kept in this browser until the API change ships.</span>`
      }
      const changed = () => { dirty = true; check() }
      opts.ready?.({ changed, dirty: () => dirty })
      const addMenu = (btn, getEditor) => dropdown(btn, () => Object.entries(ed.FIELD_TYPES).map(([k, t]) => ({ label: t.name, icon: `<svg class="ic" aria-hidden="true"><use href="#i-${t.icon}"/></svg>`, onSelect: () => ed.addField(getEditor(), k) })))

      // the questions fold away so the whole line reads at once; opening them shows the studio's editor
      const startH = el.querySelector("#wf-start-h"), startLi = startH.closest(".wf-node")
      const toggleStart = () => startH.setAttribute("aria-expanded", String(startLi.classList.toggle("open")))
      startH.addEventListener("click", toggleStart)
      startH.addEventListener("keydown", (e) => { if (e.target === startH && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggleStart() } })
      editor = ed.mountInput(el.querySelector("#fe"), { content: ed.readInput(flow.questions), onChange: changed })
      addMenu(el.querySelector("#fe-add"), () => editor)
      watcher = watchSources(editor, el.querySelector("#fe"), sources, changed)

      /* ---- the steps ---- */
      const ctx = {
        a, agents, skills, people, ed, addMenu,
        onChange: changed,
        onMenu: (s, btn) => {
          const i = steps.indexOf(s)
          openMenu([
            { label: "Move up", icon: "arrow", disabled: i === 0, onSelect: () => move(s, -1) },
            { label: "Move down", icon: "arrow", disabled: i === steps.length - 1, onSelect: () => move(s, 1) },
            { label: "Duplicate", icon: "copy", onSelect: () => add(s.kind, i + 1, { ...structuredClone(s), id: undefined, stop: null, name: `${s.name} (copy)` }) },
            "-",
            { label: "Delete step", danger: true, onSelect: async () => { if (await ask({ title: `Delete “${s.name}”?`, body: s.stop ? `It's the ${STOPS[s.stop].name} stop: its projects won't stop there once it's saved.` : "", ok: "Delete", danger: true })) remove(s) } },
          ], { anchor: btn, align: "end" }, { keyboard: true })
        },
        move: (s, d) => move(s, d),
        drag: (s, li, e) => drag(s, li, e),
      }
      const gap = (at) => {
        const g = document.createElement("li")
        g.className = `wf-gap${at === steps.length ? " last" : ""}`
        g.innerHTML = `<button type="button" class="wf-plus" aria-label="Add a step here" title="Add a step here">${icon("plus", 13)}</button><span class="wf-hint">${at === steps.length ? "Add a step before it's delivered" : "Add a step here"}</span>`
        dropdown(g.querySelector(".wf-plus"), () => [
          { label: "A person decides", icon: "hand", onSelect: () => add("person", at) },
          { label: "A person fills in answers", icon: "form", onSelect: () => add("person", at, { decides: "fill" }) },
          { label: "The agent makes and checks", icon: "sparkles", onSelect: () => add("agent", at) },
        ])
        return g
      }
      /** the line in the steps' order: each card in place, a + between each, the cards themselves kept */
      const layout = () => {
        line.querySelectorAll(".wf-gap").forEach((g) => g.remove())
        const start = line.querySelector(".wf-start")
        let after = start
        steps.forEach((s, i) => {
          let c = cards.get(s.id)
          if (!c) { c = stepCard(s, ctx); cards.set(s.id, c) }
          const g = gap(i)
          after.after(g)
          g.after(c)
          after = c
        })
        end.before(gap(steps.length))
      }
      function add(kind, at, extra = {}) {
        const s = { ...newStep(kind, null), ...extra }
        if (!s.id) s.id = newStep(kind).id
        steps.splice(at, 0, s)
        layout()
        const c = cards.get(s.id)
        c.classList.add("open")
        c.querySelector(".wf-head").setAttribute("aria-expanded", "true")
        requestAnimationFrame(() => { c.scrollIntoView({ block: "nearest", behavior: "smooth" }); c.querySelector(".wf-body input")?.focus({ preventScroll: true }) })
        changed()
      }
      function remove(s) {
        steps.splice(steps.indexOf(s), 1)
        cards.get(s.id)?.destroy?.()
        cards.get(s.id)?.remove()
        cards.delete(s.id)
        layout()
        changed()
      }
      function move(s, d) {
        const i = steps.indexOf(s), j = i + d
        if (j < 0 || j >= steps.length) return
        steps.splice(i, 1)
        steps.splice(j, 0, s)
        layout()
        cards.get(s.id)?.querySelector(".wf-head").focus()
        changed()
      }
      /** dragging a card by its grip: the others make way as it passes their middles; dropped, the order is kept */
      function drag(s, li, e) {
        e.preventDefault()
        const startY = e.clientY
        const others = () => [...line.querySelectorAll(".wf-node.wf-agent, .wf-node.wf-person")].filter((x) => x !== li)
        line.classList.add("dragging")
        li.classList.add("drag")
        // listened for on the window: moving the card in the list would drop a pointer capture on its grip
        const top0 = li.getBoundingClientRect().top
        let ty = 0
        // follows the pointer: its place in the list changes under it, so its offset is worked out from where it sits
        const follow = (y) => { ty = top0 + (y - startY) - (li.getBoundingClientRect().top - ty); li.style.transform = `translateY(${ty}px)` }
        const onMove = (ev) => {
          follow(ev.clientY)
          const mid = li.getBoundingClientRect().top + li.offsetHeight / 2
          for (const o of others()) {
            const r = o.getBoundingClientRect()
            const below = o.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_FOLLOWING
            if (below && mid < r.top + r.height / 2) { o.before(li); follow(ev.clientY); break }
            if (!below && mid > r.top + r.height / 2) { o.after(li); follow(ev.clientY) }
          }
        }
        const onUp = () => {
          removeEventListener("pointermove", onMove)
          removeEventListener("pointerup", onUp)
          removeEventListener("pointercancel", onUp)
          li.style.transform = ""
          li.classList.remove("drag")
          line.classList.remove("dragging")
          const order = [...line.querySelectorAll(".wf-node.wf-agent, .wf-node.wf-person")].map((x) => x.dataset.id)
          const was = steps.map((x) => x.id).join()
          steps.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id))
          layout()
          if (steps.map((x) => x.id).join() !== was) changed()
        }
        addEventListener("pointermove", onMove)
        addEventListener("pointerup", onUp)
        addEventListener("pointercancel", onUp)
      }
      layout()

      save.onclick = async () => {
        const { input, problems: qp } = ed.writeInput(editor.state.doc)
        if (qp.length || problems(steps).length) return check()
        // a source whose question is gone isn't kept
        for (const k of Object.keys(sources)) if (!input.some((f) => f.key === k || keyOfLabel(f.label) === k)) delete sources[k]
        save.disabled = true
        st.textContent = "Saving…"
        try {
          const where = await saveFlow(b, a, trigger, { questions: input, sources, steps, extra: opts.extra?.() })
          dirty = false
          B.forget()
          toast(where === "api" ? "Workflow saved" : b.kind === "agent" ? "Saved on the agent" : "Saved: questions and stops on the agent, steps in this browser")
          check()
          opts.saved?.()
        } catch (e) { st.textContent = `Couldn't save: ${e.message}`; save.disabled = false }
      }
      check()
    },
  })
}
