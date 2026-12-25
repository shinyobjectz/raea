// One step of a board's workflow, as a card on the line from New project to Delivered (workflow.js): its head says
// who does what in one line, and opening it shows what can be set. A person's step: its name, the agent's stop it is,
// who signs it off, and whether they approve (or send back) or fill in answers, with its own questions in the studio's
// editor. An agent's step: its name, which agent does it (and what that agent holds: skills, tools, connections),
// what it makes, and the checks it must pass before it moves on, with Try these checks… to run them now on a library item
// or a pasted link (POST /v1/steps/try, the same check run a real stop goes through), shown as a review shows them.
import { esc, api, toolId } from "/app.js"
import { icon, select, logo, dropdown, ask } from "/ui.js"
import { pick } from "/select.js"
import { list, loader } from "/sources.js"
import { checkRows } from "/stepform.js"
import { headIcon } from "/boards.js"
import { STOPS, ORDER, CHECK_IDEAS } from "/flow.js"

const COLORS = { blue: ["#e3edfb", "#b9cff2", "#1f5fbf"], amber: ["#fdf0d9", "#f2d29a", "#9a5b00"], violet: ["#eee8fb", "#cfc1f2", "#5b3cb8"], green: ["#def3e7", "#b5dfc6", "#16784a"], red: ["#fde8e6", "#f4bdb7", "#b42318"], pink: ["#fbe7f1", "#f1bfd8", "#a3266a"], teal: ["#dcf3f1", "#ade0db", "#0f6b64"], grey: ["var(--col)", "var(--line-2)", "var(--ink-2)"] }
const DEFAULT_COLOR = { plan: "blue", spend: "amber", first_cut: "violet", deliver: "green" }
const GRIP = `<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.4"/><circle cx="7" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="7" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="7" cy="13" r="1.4"/></svg>`
const CHEV = `<svg class="wf-chev" width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>`
const CHECK = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`
const TOOL_NAMES = { edit: "Edit video", check: "Check", web: "Web search", social: "Social search", data: "Data", generate: "Generate" }
const APP = { trello: "Trello", googledrive: "Drive", slack: "Slack", asana: "Asana", linear: "Linear", jira: "Jira", notion: "Notion", dropbox: "Dropbox", github: "GitHub" }

/** a stop's colours, from the agent's own stage colour */
export function stopColors(a, stop) {
  const c = COLORS[a?.stages?.[stop]?.color ?? DEFAULT_COLOR[stop]] ?? COLORS.grey
  return `--dot-bg:${c[0]};--dot-line:${c[1]};--dot-ink:${c[2]}`
}

/** a step's card. ctx: { a (the board's agent), agents, skills, people, ed (the studio's editor), onChange(),
 *  onMenu(step, button), drag(step, event) }; the card has .head() to redraw its line and .questions() for its fields */
export function stepCard(step, ctx) {
  const li = document.createElement("li")
  li.className = `wf-node wf-${step.kind}`
  li.dataset.id = step.id
  const agentOf = () => ctx.agents.find((x) => x.id === step.agent) ?? ctx.a
  const whoName = () => step.who === "assignee" ? "The assignee" : step.who === "link" ? "Anyone with the link" : step.who?.startsWith("agent:") ? (ctx.agents.find((x) => `agent:${x.id}` === step.who)?.name ?? "An agent") : (ctx.people.find((p) => p.id === step.who)?.label ?? step.who)

  li.innerHTML = `<span class="wf-dot"></span>
    <div class="wf-card">
      <div class="wf-head" tabindex="0" role="button" aria-expanded="false">
        <span class="wf-grip" title="Drag to move it" aria-hidden="true">${GRIP}</span>
        <span class="wf-t"><b></b><small></small></span>
        <span class="wf-kind"></span>
        <button type="button" class="wf-ib wf-more" aria-label="Step actions" title="Move, duplicate or delete">${icon("more", 16)}</button>
        <span class="wf-ib" aria-hidden="true">${CHEV}</span>
      </div>
      <div class="wf-body"></div>
    </div>`
  const head = li.querySelector(".wf-head"), body = li.querySelector(".wf-body")

  /** the card's line: its dot, name, who does what, and its kind */
  li.head = () => {
    const dot = li.querySelector(".wf-dot")
    li.querySelector(".wf-t b").textContent = step.name || (step.kind === "agent" ? "The agent makes it" : "A person checks")
    const kind = li.querySelector(".wf-kind")
    if (step.kind === "agent") {
      const ag = agentOf()
      dot.innerHTML = headIcon(ag?.look, 20)
      dot.title = ag?.name ?? ""
      const checks = step.checks.length ? ` · checks ${step.checks.slice(0, 3).join(", ")}${step.checks.length > 3 ? ` +${step.checks.length - 3}` : ""}` : " · no checks yet"
      li.querySelector(".wf-t small").textContent = `${ag?.name ?? "The agent"} makes ${step.makes ? step.makes.charAt(0).toLowerCase() + step.makes.slice(1) : "…"}${checks}`
      kind.textContent = "Agent makes and checks"
      kind.className = "wf-kind"
      li.removeAttribute("style")
    } else {
      dot.innerHTML = icon(step.decides === "fill" ? "form" : "hand", 17)
      const n = step.questions?.length ?? 0
      li.querySelector(".wf-t small").textContent = `${whoName()} ${step.decides === "fill" ? `fills in ${n || "its"} answer${n === 1 ? "" : "s"}` : "approves or sends it back"}${step.decides === "fill" ? ", then approves" : ""}`
      kind.textContent = step.stop ? `${ctx.a?.stages?.[step.stop]?.name ?? STOPS[step.stop].name} stop` : "Person checks"
      kind.className = `wf-kind${step.stop ? " stop" : ""}`
      li.setAttribute("style", step.stop ? stopColors(ctx.a, step.stop) : "--dot-bg:var(--col);--dot-line:var(--line-2);--dot-ink:var(--ink-2)")
    }
  }

  const changed = () => { li.head(); ctx.onChange() }
  const seg = (name, value, opts) => `<div class="wf-seg" role="group" data-seg="${name}">${opts.map(([v, l, ic]) => `<button type="button" data-v="${v}" aria-pressed="${value === v}">${ic ? icon(ic, 14) : ""}${esc(l)}</button>`).join("")}</div>`
  const wireSeg = (name, set) => body.querySelectorAll(`[data-seg="${name}"] button`).forEach((b) => (b.onclick = () => {
    body.querySelectorAll(`[data-seg="${name}"] button`).forEach((x) => x.setAttribute("aria-pressed", String(x === b)))
    set(b.dataset.v)
    changed()
  }))

  if (step.kind === "agent") {
    body.innerHTML = `
      <div class="wf-row">
        <div class="wf-f"><label>What this step is called</label><input class="wf-in" data-name maxlength="60" placeholder="Makes the cut"></div>
        <div class="wf-f"><span>Who does it</span><div data-agent></div></div>
      </div>
      <div class="wf-house" data-house></div>
      <div class="wf-f"><label>It makes</label><input class="wf-in" data-makes maxlength="160" placeholder="3 videos for TikTok, one hook each"></div>
      <div class="wf-f"><span>Before it moves on, it checks</span>
        <div class="wf-checks" data-checks></div>
        <div class="wf-ideas" data-ideas></div>
        <small>Each check is a line it must pass, checked on what it made. It doesn't move on until they all pass.</small>
        <div class="wf-try"><button type="button" class="wf-try-btn" data-try>Try these checks…</button></div>
        <div class="wf-tried" data-tried hidden></div></div>
      <div class="wf-f"><span>If a check fails</span>${seg("fail", step.onFail, [["retry", "It tries again", "again"], ["stop", "It stops for you", "hand"]])}</div>`
    const name = body.querySelector("[data-name]"), makes = body.querySelector("[data-makes]")
    name.value = step.name
    makes.value = step.makes
    name.oninput = () => { step.name = name.value; changed() }
    makes.oninput = () => { step.makes = makes.value; changed() }
    const others = ctx.agents.filter((x) => x.id !== ctx.a.id)
    const pickAgent = select({
      label: "Who does it",
      value: step.agent ?? "board",
      options: [{ value: "board", label: ctx.a.name, hint: "Works this workflow", icon: headIcon(ctx.a.look, 14) }, ...others.map((x) => ({ value: x.id, label: x.name, hint: x.primary ? "The workspace's agent" : "Another agent", icon: headIcon(x.look, 14), group: "Other agents" }))],
      onChange: (v) => { step.agent = v === "board" ? null : v; house(); changed() },
    })
    body.querySelector("[data-agent]").append(pickAgent)
    /** what the agent holds: the housing for its skills, tools and connections */
    const house = () => {
      const ag = agentOf()
      const skills = (ag?.skills ?? []).map((id) => ctx.skills.find((s) => s.id === id)?.name).filter(Boolean)
      const tools = [...(ag?.tools ?? []).map((t) => TOOL_NAMES[toolId(t)] ?? t), ...(ag?.picks ?? []).map((p) => p.name).filter(Boolean)]
      const conns = (ag?.integrations ?? []).map((i) => String(i).replace(/^composio:/, "")).map((k) => `${logo(k === "googledrive" ? "drive" : k, 12)}${esc(APP[k] ?? k)}`)
      body.querySelector("[data-house]").innerHTML = [
        `<span>${icon("sparkles", 12)}<b>Skills</b> ${skills.length ? esc(skills.join(", ")) : "none"}</span>`,
        `<span>${icon("gear", 12)}<b>Tools</b> ${tools.length ? esc(tools.join(", ")) : "none"}</span>`,
        conns.length ? `<span>${icon("plug", 12)}<b>Connected</b> ${conns.join(" ")}</span>` : "",
      ].join("")
    }
    house()
    const box = body.querySelector("[data-checks]"), ideas = body.querySelector("[data-ideas]")
    const drawChecks = () => {
      box.innerHTML = `${step.checks.map((c, i) => `<span class="wf-chip">${CHECK}<span></span><button type="button" data-x="${i}" aria-label="Remove ${esc(c)}">×</button></span>`).join("")}<input placeholder="${step.checks.length ? "Add another check" : "Add a check, like 9:16 or under 30 s"}" aria-label="Add a check" maxlength="120">`
      box.querySelectorAll(".wf-chip > span").forEach((s, i) => (s.textContent = step.checks[i]))
      box.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => { step.checks.splice(Number(b.dataset.x), 1); drawChecks(); changed() }))
      const inp = box.querySelector("input")
      inp.onkeydown = (e) => {
        if (e.key === "Enter" || (e.key === "," && inp.value.trim())) { e.preventDefault(); const v = inp.value.trim(); if (v && !step.checks.includes(v) && step.checks.length < 8) { step.checks.push(v); drawChecks(); changed(); box.querySelector("input").focus() } }
        else if (e.key === "Backspace" && !inp.value && step.checks.length) { step.checks.pop(); drawChecks(); changed(); box.querySelector("input").focus() }
      }
      const left = CHECK_IDEAS.filter((c) => !step.checks.some((x) => x.toLowerCase() === c.toLowerCase())).slice(0, 5)
      ideas.innerHTML = left.map((c) => `<button type="button">+ ${esc(c)}</button>`).join("")
      ideas.querySelectorAll("button").forEach((b, i) => (b.onclick = () => { if (step.checks.length < 8) { step.checks.push(left[i]); drawChecks(); changed() } }))
      // with no checks left there's nothing to try, and the last results no longer say anything
      body.querySelector("[data-try]").disabled = !step.checks.length
      if (!step.checks.length) body.querySelector("[data-tried]").hidden = true
    }
    drawChecks()
    box.onclick = (e) => { if (e.target === box) box.querySelector("input").focus() }
    wireTry(body, step)
    wireSeg("fail", (v) => (step.onFail = v))
  } else {
    body.innerHTML = `
      <div class="wf-row">
        <div class="wf-f"><label>What this step is called</label><input class="wf-in" data-name maxlength="40" placeholder="Storyboard"></div>
        <div class="wf-f"><span>The agent's stop it is</span><div data-stop></div><small data-stop-hint></small></div>
      </div>
      <div class="wf-f"><span>Who signs it off</span><div data-who></div></div>
      <div class="wf-f"><span>They</span>${seg("decides", step.decides, [["approve", "Approve or send it back", "check"], ["fill", "Fill in answers, then approve", "form"]])}</div>
      <div class="wf-f wf-q" data-q><span>What they're asked here <span class="wf-q-count"></span></span><div class="fe"></div><button type="button" class="fe-add">+ Add a question</button></div>`
    const name = body.querySelector("[data-name]")
    name.value = step.name
    name.oninput = () => { step.name = name.value; changed() }
    const hint = body.querySelector("[data-stop-hint]")
    const sayStop = () => (hint.textContent = step.stop ? `${STOPS[step.stop].line}.${step.stop === "spend" ? " Paid tools stay off until it's approved." : ""}` : "A check of this workflow's own: it stops here with its name.")
    const stopPick = select({
      label: "The agent's stop it is",
      value: step.stop ?? "own",
      options: [
        ...ORDER.map((r) => ({ value: r, label: ctx.a?.stages?.[r]?.name ?? STOPS[r].name, hint: STOPS[r].line, icon: `<span style="width:9px;height:9px;border-radius:50%;background:${(COLORS[ctx.a?.stages?.[r]?.color ?? DEFAULT_COLOR[r]] ?? COLORS.grey)[2]}"></span>` })),
        { value: "own", label: "None: its own check", hint: "Stops with this step's name", icon: icon("hand", 14) },
      ],
      onChange: (v) => {
        step.stop = v === "own" ? null : v
        // Spend is a person's (apps/dashboard/docs/home.feature HM2b): an agent signing it off goes back to the assignee
        if (step.stop === "spend" && /^(agent|mcp):/.test(step.who ?? "")) { step.who = "assignee"; whoPick.value = "assignee" }
        whoPick.setOptions(whoOptions())
        sayStop()
        changed()
      },
    })
    body.querySelector("[data-stop]").append(stopPick)
    sayStop()
    // who signs it off: the assignee, anyone with the link, a person here, or one of the workspace's agents (on its own
    // agent VM; never at Spend). The same parties the project form names (whopick.js)
    const whoOptions = () => [
      { value: "assignee", label: "The project's assignee", icon: icon("user", 14) },
      { value: "link", label: "Anyone with the review link", icon: icon("link", 14) },
      ...ctx.people.map((p) => ({ ...p, group: "People here", icon: icon("user", 14) })),
      ...ctx.agents.map((x) => ({ value: `agent:${x.id}`, label: x.name, group: "Agents", icon: headIcon(x.look, 14), disabled: step.stop === "spend" })),
    ]
    const whoPick = select({
      label: "Who signs it off",
      value: step.who ?? "assignee",
      options: whoOptions(),
      onChange: (v) => { step.who = v; changed() },
    })
    body.querySelector("[data-who]").append(whoPick)
    // its questions: the studio's editor, made when the card first needs it
    const q = body.querySelector("[data-q]")
    let editor = null
    const count = () => (q.querySelector(".wf-q-count").textContent = step.questions.length ? `${step.questions.length}` : "")
    const showQ = () => {
      q.hidden = step.decides !== "fill" && !step.questions.length
      if (q.hidden || editor) return
      editor = ctx.ed.mountInput(q.querySelector(".fe"), { content: ctx.ed.readInput(step.questions), onChange: () => { step.questions = ctx.ed.writeInput(editor.state.doc).input; count(); changed() } })
      ctx.addMenu(q.querySelector(".fe-add"), () => editor)
    }
    count()
    showQ()
    wireSeg("decides", (v) => { step.decides = v; showQ() })
    li.destroy = () => editor?.destroy()
  }

  head.addEventListener("click", (e) => {
    if (e.target.closest(".wf-more, .wf-grip")) return
    const open = li.classList.toggle("open")
    head.setAttribute("aria-expanded", String(open))
    if (open) requestAnimationFrame(() => body.querySelector("input")?.focus({ preventScroll: true }))
  })
  head.addEventListener("keydown", (e) => {
    if (e.target !== head) return
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); head.click() }
    else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); ctx.move(step, e.key === "ArrowUp" ? -1 : 1) }
  })
  li.querySelector(".wf-more").onclick = (e) => ctx.onMenu(step, e.currentTarget)
  li.querySelector(".wf-grip").addEventListener("pointerdown", (e) => ctx.drag(step, li, e))
  li.head()
  return li
}

/** Try these checks…: the step's checks run now on one file, a library item (the library list sources.js keeps) or a
 *  pasted link, by the API's own check run; each result shows with the marks a review's checks have (stepform.js) */
function wireTry(body, step) {
  const btn = body.querySelector("[data-try]"), out = body.querySelector("[data-tried]")
  const items = { kind: "raea", list: "items" }
  let last = null // the file last tried: { link, name }, so Try again runs the checks as they are now
  const run = async (file) => {
    last = file
    out.hidden = false
    out.innerHTML = `<div class="wf-tried-h"><span>Trying ${step.checks.length} check${step.checks.length === 1 ? "" : "s"} on <b></b>…</span></div>`
    out.querySelector("b").textContent = file.name
    try {
      const r = await api("/v1/steps/try", { method: "POST", body: JSON.stringify({ checks: step.checks, links: [file.link] }) })
      const cs = (r.data ?? []).map((c) => ({ text: c.check, passed: c.ok, how: c.how === "not checked" ? "unchecked" : c.how, why: c.found }))
      const ok = cs.filter((c) => c.passed === true).length
      out.innerHTML = `<div class="wf-tried-h"><span>On <b></b></span><small>${ok} of ${cs.length} passed</small><button type="button" data-again>Try again</button></div><div class="rv-checks">${checkRows(cs)}</div>`
    } catch (e) {
      out.innerHTML = `<div class="wf-tried-h"><span>On <b></b></span><button type="button" data-again>Try again</button></div><p class="wf-tried-err"></p>`
      out.querySelector(".wf-tried-err").textContent = `Couldn't try them: ${e.message}`
    }
    out.querySelector("b").textContent = file.name
    out.querySelector("[data-again]").onclick = () => run(last)
  }
  dropdown(btn, () => [
    {
      label: "A file from the library…", icon: "image", onSelect: async () => {
        const id = await pick(btn, { load: loader(items, "id"), label: "A library item", title: "Try the checks on", empty: "Nothing in the libraries yet" })
        if (!id) return
        const x = (await list(items, { by: "id" })).items.find((i) => i.value === id)
        run({ link: id, name: x?.label ?? id })
      },
    },
    {
      label: "Paste a link…", icon: "link", onSelect: async () => {
        const link = await ask({ title: "Try the checks on a link", body: "A link to a video or picture. raea's own file links are measured; for anything else the checks go by its name and clef.", input: "line", placeholder: "https://…", ok: "Try" })
        if (!link?.trim()) return
        const u = link.trim()
        // shown by its file name, as the check run names a link that isn't raea's file
        let name = u
        try { name = decodeURIComponent(u.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? u) } catch {}
        run({ link: u, name })
      },
    },
  ])
}
