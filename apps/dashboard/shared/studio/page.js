// An agent as a page, and each of its skills as a page of its own (11-20, Shane's taxonomy; the page idea is 11-19's:
// "get the platform to feel like a form builder", Tally's way). Both are Tiptap documents whose blocks are what the API
// keeps (cloud/src/harness/agents.ts, skills.ts):
//   an agent's page                        a skill's page
//   the title         name                 the title         name
//   text              job                  text              instructions (@ names a question)
//   a skill           skills[]             When to use it    description
//   It may use        tools                a question        brief[]: the form's questions, the webhook's keys
//   Connected to      integrations         It hands back     output
//   Works from        libraries            Check with me     checks[]
//   Check with me     review[]
//   Spend up to       budget
//   At once           instances (its bots)
//   When it's done    handoff
// read*(…) builds a page; write*(doc) turns it back into what PATCH takes. Where you put the blocks is kept in this
// browser only (the API keeps the fields, not the page's order).
// An agent's Input (11-20: "an editable input form ... pinned to the top of the doc") is a document of its own, pinned
// above the page: its fields as question blocks (mountInput, readInput, writeInput), saved as the agent's `input`. A
// skill no longer has questions of its own: its page says its input is on its agent's.
import { Editor, Node, Extension, mergeAttributes, StarterKit, Placeholder, Suggestion, Mention, Plugin, PluginKey, NodeSelection, TextSelection } from "../vendor/tiptap.js"

/** the kinds of field (the API's brief.ts FIELD_KINDS) */
export const FIELD_TYPES = {
  text: { name: "Short text", icon: "text", hint: "A line of text" },
  long: { name: "Long text", icon: "para", hint: "A few sentences, or links" },
  document: { name: "Document", icon: "form", hint: "A brief or a script, uploaded, linked or pasted, checked against its requirements" },
  file: { name: "File", icon: "upload", hint: "Footage or a logo, uploaded or linked" },
  url: { name: "Link", icon: "link", hint: "One web address" },
  choice: { name: "Choice", icon: "choice", hint: "One of a few options" },
  date: { name: "Date", icon: "clock", hint: "A day" },
  email: { name: "Email", icon: "mail", hint: "Where to reach someone" },
}
export const CHECKS = {
  plan: ["Plan", "Approve the plan before it starts"],
  spend: ["Spend", "Approve before it pays for generation"],
  first_cut: ["Rough cut", "Review the first cut before it finishes"],
  deliver: ["Delivery", "Approve before it goes out"],
}
export const TOOLS = {
  edit: ["Edit video", "Cuts, captions and renders on its own computer"],
  judge: ["Judge", "Watches its own cut and scores it"],
  web: ["Web search", "Looks things up and reads pages"],
  data: ["Data", "Listings, reviews, social posts and prices"],
  generate: ["Generate", "Pictures, video and voice from a prompt"],
}
export const PERIODS = { day: "a day", week: "a week", month: "a month", project: "a project", total: "in all" }

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`
const keyOf = (l) => l.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "field"
const json = (name, fallback) => ({ default: fallback, parseHTML: (el) => JSON.parse(el.getAttribute(`data-${name}`) || JSON.stringify(fallback)), renderHTML: (a) => ({ [`data-${name}`]: JSON.stringify(a[name]) }) })

// ---- the document: a title, then blocks ----
const Doc = Node.create({ name: "doc", topNode: true, content: "title block+" })
const Title = Node.create({
  name: "title",
  content: "text*",
  marks: "",
  defining: true,
  parseHTML: () => [{ tag: "h1" }],
  renderHTML: () => ["h1", { class: "title" }, 0],
  // what sits under the name (an agent's trigger and Input: mount's `under`), outside the page's text: the editor
  // leaves its clicks, keys and changes alone
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement("div")
      dom.className = "title-wrap"
      const h1 = document.createElement("h1")
      h1.className = "title"
      dom.append(h1)
      const under = editor.options.under
      if (under) {
        under.contentEditable = "false"
        dom.append(under)
      }
      const inside = (t) => !!under && t instanceof window.Node && under.contains(t)
      return { dom, contentDOM: h1, stopEvent: (e) => inside(e.target), ignoreMutation: (m) => inside(m.target) }
    }
  },
  addKeyboardShortcuts() {
    return {
      // select all in the name selects the name (a second time, the page), so typing over it renames it
      "Mod-a": ({ editor }) => {
        const { $from, from, to } = editor.state.selection
        if ($from.parent.type.name !== "title") return false
        const start = $from.start(), end = $from.end()
        if (from === start && to === end) return false
        return editor.commands.setTextSelection({ from: start, to: end })
      },
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection
        if ($from.parent.type.name !== "title") return false
        const after = $from.after()
        const next = editor.state.doc.nodeAt(after)
        if (next?.type.name === "paragraph" && !next.content.size) return editor.commands.setTextSelection(after + 1)
        return editor.chain().insertContentAt(after, { type: "paragraph" }).setTextSelection(after + 1).run()
      },
    }
  },
})

/** a block drawn by hand (a question, a line of how it works): `draw(view)` fills the DOM, `refresh` when attrs change */
function blockView(build) {
  return ({ node, getPos, editor }) => {
    const dom = document.createElement("div")
    const view = {
      node,
      editor,
      dom,
      pos: () => (typeof getPos === "function" ? getPos() : null),
      set(attrs) {
        const pos = view.pos()
        if (pos == null) return
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...view.node.attrs, ...attrs }))
      },
      remove() {
        const pos = view.pos()
        if (pos == null) return
        editor.chain().focus().deleteRange({ from: pos, to: pos + view.node.nodeSize }).run()
      },
    }
    const b = build(view)
    b.draw()
    // a redraw keeps the box you're typing in, and where the caret was
    const keepFocus = (fn) => {
      const a = document.activeElement
      if (!a || !dom.contains(a) || !a.className) return fn()
      const sel = `.${a.className.split(" ")[0]}${a.dataset.i != null ? `[data-i="${a.dataset.i}"]` : ""}`
      const [s, e] = [a.selectionStart, a.selectionEnd]
      fn()
      const n = dom.querySelector(sel)
      if (n && n !== document.activeElement) {
        n.focus({ preventScroll: true })
        try {
          n.setSelectionRange(s, e)
        } catch {}
      }
    }
    return {
      dom,
      update(n) {
        if (n.type !== node.type) return false
        const was = view.node
        view.node = n
        if (was.attrs !== n.attrs) keepFocus(() => (b.refresh ? b.refresh(was.attrs) : b.draw()))
        return true
      },
      // its own inputs and buttons take their events; ProseMirror keeps the drag
      stopEvent: (e) => {
        if (e.type.startsWith("drag") || e.type === "drop") return false
        const t = e.target
        return !!t.closest?.("input, textarea, select, button, [contenteditable=true], .menu")
      },
      ignoreMutation: () => true,
      selectNode: () => dom.classList.add("picked"),
      deselectNode: () => dom.classList.remove("picked"),
    }
  }
}

/** an input that writes its value to the block as you type, and isn't redrawn while it has focus */
function bind(el, set) {
  el.addEventListener("input", () => set(el.value))
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && el.tagName === "INPUT") {
      e.preventDefault()
      el.dispatchEvent(new CustomEvent("next", { bubbles: true }))
    }
  })
}
const keep = (el, v) => {
  if (document.activeElement !== el && el.value !== v) el.value = v
}

// ---- a question: what people give it ----
const Ask = Node.create({
  name: "ask",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({
    key: { default: "" },
    label: { default: "" },
    type: { default: "text" },
    required: { default: false, parseHTML: (el) => el.hasAttribute("data-required"), renderHTML: (a) => (a.required ? { "data-required": "" } : {}) },
    hint: { default: "" },
    options: json("options", []),
    needs: json("needs", []),
  }),
  parseHTML: () => [{ tag: "div[data-ask]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ask": "" })],
  addNodeView() {
    return blockView((v) => {
      v.dom.className = "blk ask"
      v.dom.setAttribute("data-block", "ask")
      const draw = () => {
        const a = v.node.attrs
        const t = FIELD_TYPES[a.type] ?? FIELD_TYPES.text
        v.dom.innerHTML = `
          <div class="ask-head">
            <input class="ask-label" value="${esc(a.label)}" placeholder="Type a question" maxlength="80" aria-label="Question" spellcheck="true">
            <button type="button" class="req${a.required ? " on" : ""}" aria-pressed="${a.required}" title="${a.required ? "Required: it can't run without this" : "Optional: click to make it required"}">${a.required ? "Required" : "Optional"}</button>
            <button type="button" class="kind" aria-haspopup="menu" title="Change the kind of answer">${icon(t.icon)}<span>${t.name}</span>${icon("down")}</button>
            <button type="button" class="x" title="Remove this question" aria-label="Remove this question">${icon("x")}</button>
          </div>
          ${a.type === "document" ? `<div class="needs-ed"><p class="needs-h">Requirements <span>it must cover, checked when it arrives</span></p>${a.needs.map((o, i) => `<label class="opt need"><span class="o-dot sq"></span><input value="${esc(o)}" data-n="${i}" placeholder="like: names the audience" maxlength="120" aria-label="Requirement ${i + 1}"><button type="button" class="n-x" data-n="${i}" aria-label="Remove requirement ${i + 1}">${icon("x")}</button></label>`).join("")}${a.needs.length < 8 ? `<button type="button" class="n-add">${icon("plus")}Add a requirement</button>` : ""}</div>` : ""}
          ${a.type === "choice" ? `<div class="opts">${(a.options.length ? a.options : [""]).map((o, i) => `<label class="opt"><span class="o-dot"></span><input value="${esc(o)}" data-i="${i}" placeholder="Option ${i + 1}" maxlength="60" aria-label="Option ${i + 1}"><button type="button" class="o-x" data-i="${i}" aria-label="Remove option ${i + 1}">${icon("x")}</button></label>`).join("")}<button type="button" class="o-add">${icon("plus")}Add an option</button></div>` : `<div class="well${a.type === "long" ? " tall" : a.type === "file" || a.type === "document" ? " file" : a.type === "date" ? " date" : ""}">${a.type === "file" || a.type === "document" ? icon("upload") : a.type === "date" ? icon("clock") : ""}<input class="ask-hint" value="${esc(a.hint)}" placeholder="${esc(t.hint)}: write a hint people see here" maxlength="160" aria-label="Hint"></div>`}
          <div class="warns">${warns(a)}</div>`
        bind(v.dom.querySelector(".ask-label"), (label) => v.set({ label }))
        v.dom.querySelector(".ask-hint") && bind(v.dom.querySelector(".ask-hint"), (hint) => v.set({ hint }))
        v.dom.querySelector(".req").addEventListener("click", () => v.set({ required: !v.node.attrs.required }))
        v.dom.querySelector(".x").addEventListener("click", () => v.remove())
        v.dom.querySelector(".kind").addEventListener("click", (e) => kindMenu(e.currentTarget, v))
        for (const inp of v.dom.querySelectorAll(".opt:not(.need) input"))
          bind(inp, (val) => {
            const o = [...(v.node.attrs.options.length ? v.node.attrs.options : [""])]
            o[Number(inp.dataset.i)] = val
            v.set({ options: o })
          })
        for (const x of v.dom.querySelectorAll(".o-x"))
          x.addEventListener("click", () => {
            const o = [...v.node.attrs.options]
            o.splice(Number(x.dataset.i), 1)
            v.set({ options: o })
          })
        v.dom.querySelector(".o-add")?.addEventListener("click", () => {
          v.set({ options: [...(v.node.attrs.options.length ? v.node.attrs.options : [""]), ""] })
          requestAnimationFrame(() => [...v.dom.querySelectorAll(".opt:not(.need) input")].at(-1)?.focus())
        })
        for (const inp of v.dom.querySelectorAll(".need input"))
          bind(inp, (val) => {
            const n = [...v.node.attrs.needs]
            n[Number(inp.dataset.n)] = val
            v.set({ needs: n })
          })
        for (const x of v.dom.querySelectorAll(".n-x"))
          x.addEventListener("click", () => {
            const n = [...v.node.attrs.needs]
            n.splice(Number(x.dataset.n), 1)
            v.set({ needs: n })
          })
        v.dom.querySelector(".n-add")?.addEventListener("click", () => {
          // an empty row is there already (a new Document starts with one): it's the one to type in
          if (v.node.attrs.needs.at(-1) !== "") v.set({ needs: [...v.node.attrs.needs, ""] })
          requestAnimationFrame(() => [...v.dom.querySelectorAll(".need input")].at(-1)?.focus())
        })
        v.dom.addEventListener("next", (e) => {
          if (e.target.matches(".need input")) return v.dom.querySelector(".n-add")?.click()
          if (e.target.matches(".opt input")) return v.dom.querySelector(".o-add")?.click()
          v.dom.querySelector(".ask-hint")?.focus()
        })
      }
      // typing in a box doesn't redraw it (the caret stays); anything else does
      const refresh = (was) => {
        const a = v.node.attrs
        if (was.type !== a.type || was.required !== a.required || was.options.length !== a.options.length || was.needs.length !== a.needs.length) return draw()
        const w = v.dom.querySelector(".warns")
        if (w.innerHTML !== warns(a)) w.innerHTML = warns(a)
        keep(v.dom.querySelector(".ask-label"), a.label)
        const h = v.dom.querySelector(".ask-hint")
        h && keep(h, a.hint)
        for (const inp of v.dom.querySelectorAll(".opt:not(.need) input")) keep(inp, a.options[Number(inp.dataset.i)] ?? "")
        for (const inp of v.dom.querySelectorAll(".need input")) keep(inp, a.needs[Number(inp.dataset.n)] ?? "")
      }
      return { draw, refresh }
    })
  },
})

/** what keeps a question from being saved, said under it */
const warns = (a) => (!a.label.trim() ? `<p class="warn">Give it a question, or it isn't saved.</p>` : a.type === "choice" && a.options.filter((o) => o.trim()).length < 2 ? `<p class="warn">A choice needs two options or more before it's saved.</p>` : "")

function kindMenu(btn, v) {
  menu(btn, Object.entries(FIELD_TYPES).map(([k, t]) => ({ label: t.name, icon: t.icon, on: v.node.attrs.type === k, run: () => v.set({ type: k, options: k === "choice" && !v.node.attrs.options.length ? ["", ""] : v.node.attrs.options }) })))
}

/** a small menu under a button (a kind of answer, a check, an agent): one at a time, Escape or a click away closes it */
export function menu(anchor, items) {
  document.querySelector(".menu.pop")?.remove()
  const m = document.createElement("div")
  m.className = "menu pop"
  m.setAttribute("role", "menu")
  m.innerHTML = items.map((it, i) => it.html ? `<div class="menu-id" role="presentation">${it.html}</div>` : it.sep ? '<hr class="menu-sep" role="separator">' : it.head ? `<p class="menu-h" role="presentation">${esc(it.head)}</p>` : `<button type="button" role="menuitemradio" aria-checked="${!!it.on}" data-i="${i}">${it.icon ? icon(it.icon) : ""}<span class="grow">${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</span>${it.on ? icon("check") : ""}</button>`).join("")
  document.body.append(m)
  const r = anchor.getBoundingClientRect()
  const top = r.bottom + 6 + m.offsetHeight > innerHeight ? r.top - 6 - m.offsetHeight : r.bottom + 6
  m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`
  m.style.top = `${Math.max(8, top)}px`
  const close = () => {
    m.remove()
    removeEventListener("pointerdown", away, true)
    removeEventListener("keydown", key, true)
    anchor.focus?.()
  }
  const away = (e) => !m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target) && close()
  const key = (e) => {
    const bs = [...m.querySelectorAll("button")]
    const at = bs.indexOf(document.activeElement)
    if (e.key === "Escape") e.preventDefault(), close()
    if (e.key === "ArrowDown") e.preventDefault(), bs[(at + 1) % bs.length].focus()
    if (e.key === "ArrowUp") e.preventDefault(), bs[(at - 1 + bs.length) % bs.length].focus()
  }
  m.addEventListener("click", (e) => {
    const b = e.target.closest("button")
    if (!b) return
    close()
    items[Number(b.dataset.i)].run()
  })
  addEventListener("pointerdown", away, true)
  addEventListener("keydown", key, true)
  ;(m.querySelector('[aria-checked="true"]') ?? m.querySelector("button"))?.focus()
}

// ---- the lines of how it works: each a sentence with its value in it ----
/** a line: an icon, words, the value; `lead` is its first words, `body(v)` the rest as HTML, `wire(v)` its events */
function line(name, { attrs, lead, ico, body, wire, cls = "", fixed = false }) {
  return Node.create({
    name,
    group: "block",
    atom: true,
    draggable: !fixed,
    selectable: true,
    addAttributes: () => attrs,
    parseHTML: () => [{ tag: `div[data-${name}]` }],
    renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { [`data-${name}`]: "" })],
    addNodeView() {
      return blockView((v) => {
        v.dom.className = `blk line ${cls}`
        v.dom.setAttribute("data-block", name)
        const draw = () => {
          v.dom.innerHTML = `<span class="l-ic">${icon(typeof ico === "function" ? ico(v) : ico)}</span><span class="l-lead">${typeof lead === "function" ? lead(v) : lead}</span><span class="l-body">${body(v)}</span>${fixed ? "" : `<button type="button" class="x" title="Remove" aria-label="Remove">${icon("x")}</button>`}`
          v.dom.querySelector(".x")?.addEventListener("click", () => v.remove())
          wire?.(v, draw)
        }
        const refresh = (was) => {
          const t = v.dom.querySelector("input.l-text")
          if (t && Object.keys(v.node.attrs).every((k) => k === "text" || v.node.attrs[k] === was[k])) return keep(t, v.node.attrs.text)
          draw()
        }
        return { draw, refresh }
      })
    },
  })
}

const HandsBack = line("handsBack", {
  attrs: { text: { default: "" } },
  ico: "hand",
  lead: "It hands back",
  cls: "out",
  body: (v) => `<input class="l-text" value="${esc(v.node.attrs.text)}" placeholder="what it delivers, like a 9:16 MP4 with captions" maxlength="200" aria-label="What it hands back">`,
  wire: (v) => bind(v.dom.querySelector(".l-text"), (text) => v.set({ text })),
})

const Check = line("check", {
  attrs: { step: { default: "plan" } },
  ico: "stop",
  lead: "Check with me",
  cls: "check g-set",
  body: (v) => `<button type="button" class="pick" aria-haspopup="menu">${esc(CHECKS[v.node.attrs.step]?.[0] ?? v.node.attrs.step)}${icon("down")}</button><span class="l-note">${esc(CHECKS[v.node.attrs.step]?.[1] ?? "")}</span>`,
  wire: (v) => v.dom.querySelector(".pick").addEventListener("click", (e) => menu(e.currentTarget, Object.entries(CHECKS).map(([k, [l, s]]) => ({ label: l, sub: s, on: v.node.attrs.step === k, run: () => v.set({ step: k }) })))),
})

const Tools = line("tools", {
  fixed: true,
  attrs: { auto: { default: true }, tools: json("tools", ["edit", "judge"]) },
  ico: "tool",
  lead: "Tools",
  cls: "tools g-set",
  body: (v) => {
    const on = new Set(v.node.attrs.tools)
    return `<span class="chips">${Object.entries(TOOLS).map(([k, [l, s]]) => `<button type="button" class="tchip${on.has(k) ? " on" : ""}" data-k="${k}" aria-pressed="${on.has(k)}" title="${esc(s)}">${on.has(k) ? icon("check") : icon("plus")}${esc(l)}</button>`).join("")}</span><span class="l-note">${v.node.attrs.auto ? "Chosen from what it does, until you pick." : `You picked these. <button type="button" class="linkish" data-auto>Choose from what it does</button>`}</span>`
  },
  wire: (v) => {
    for (const c of v.dom.querySelectorAll(".tchip"))
      c.addEventListener("click", () => {
        const on = new Set(v.node.attrs.tools)
        on.has(c.dataset.k) ? on.delete(c.dataset.k) : on.add(c.dataset.k)
        v.set({ auto: false, tools: Object.keys(TOOLS).filter((k) => on.has(k)) })
      })
    v.dom.querySelector("[data-auto]")?.addEventListener("click", () => v.set({ auto: true }))
  },
})

const Budget = line("budget", {
  attrs: { usd: { default: null }, period: { default: "month" } },
  ico: "clock",
  lead: "Spend up to",
  cls: "budget g-add",
  body: (v) => `<label class="money"><span>$</span><input class="l-usd num" inputmode="decimal" value="${v.node.attrs.usd ?? ""}" placeholder="25" aria-label="Dollars"></label><button type="button" class="pick" aria-haspopup="menu">${PERIODS[v.node.attrs.period] ?? "a month"}${icon("down")}</button><span class="l-note">On paid tools and raea's models. It's told what's left, and stops when it's spent.</span>`,
  wire: (v) => {
    const u = v.dom.querySelector(".l-usd")
    u.addEventListener("input", () => {
      const n = u.value.trim() === "" ? null : Number(u.value.replace(/[$,\s]/g, ""))
      if (n === null || (Number.isFinite(n) && n >= 0)) v.set({ usd: n })
    })
    v.dom.querySelector(".pick").addEventListener("click", (e) => menu(e.currentTarget, Object.entries(PERIODS).map(([k, l]) => ({ label: l, on: v.node.attrs.period === k, run: () => v.set({ period: k }) }))))
  },
})

/** what the page knows of the account, set by the dashboard before it mounts one: the agents (a hand-off), the skills,
 *  integrations and libraries a loadout picks from, and how to open or make a skill */
export const ctx = {
  kind: "agent",
  self: null,
  agents: [],
  skills: [],
  integrations: [],
  libraries: [],
  recommended: null,
  /** the skill's page */
  openSkill: (_id) => {},
  /** a new skill, made in the API: resolves to it */
  newSkill: async () => null,
  /** the agent's Input: a skill's page names its fields (@) */
  input: [],
}

const Handoff = line("handoff", {
  attrs: { to: { default: null } },
  ico: "share",
  lead: "When it's done, hand it to",
  cls: "handoff g-add",
  body: (v) => {
    const r = ctx.agents.find((x) => x.id === v.node.attrs.to)
    return `<button type="button" class="pick" aria-haspopup="menu">${r ? `<span class="head xs" style="background-image:${r.head}"></span>${esc(r.name)}` : "pick an agent"}${icon("down")}</button><span class="l-note">${r ? `What it delivers becomes ${esc(r.name)}'s brief.` : "What it delivers becomes the next agent's brief."}</span>`
  },
  wire: (v) =>
    v.dom.querySelector(".pick").addEventListener("click", (e) => {
      const others = ctx.agents.filter((x) => x.id !== ctx.self)
      menu(e.currentTarget, others.length ? others.map((r) => ({ label: r.name, on: v.node.attrs.to === r.id, run: () => v.set({ to: r.id }) })) : [{ label: "No other agents yet", run: () => {} }])
    }),
})

/** chips you turn on and off from a list the account has: integrations, libraries */
function picks(name, { lead, ico, of, none, note, manage }) {
  return line(name, {
    attrs: { ids: json("ids", []) },
    ico,
    lead,
    cls: `${name} g-add`,
    body: (v) => {
      const on = new Set(v.node.attrs.ids)
      const all = of()
      const chips = all.map((x) => `<button type="button" class="tchip${on.has(x.id) ? " on" : ""}" data-k="${esc(x.id)}" aria-pressed="${on.has(x.id)}" title="${esc(x.sub ?? "")}">${on.has(x.id) ? icon("check") : icon("plus")}${esc(x.name)}</button>`)
      return `<span class="chips">${chips.join("") || `<span class="muted">${esc(none)}</span>`}</span><span class="l-note">${note(v.node.attrs.ids.length)} <a class="linkish" href="${manage[0]}">${manage[1]}</a></span>`
    },
    wire: (v) => {
      for (const c of v.dom.querySelectorAll(".tchip"))
        c.addEventListener("click", () => {
          const on = new Set(v.node.attrs.ids)
          on.has(c.dataset.k) ? on.delete(c.dataset.k) : on.add(c.dataset.k)
          v.set({ ids: of().map((x) => x.id).filter((k) => on.has(k)) })
        })
    },
  })
}
const Uses = picks("uses", {
  lead: "Connected to",
  ico: "key",
  of: () => ctx.integrations,
  none: "Nothing connected to this account yet.",
  note: (n) => (n ? "It reaches the client's systems through these, and nothing else of theirs." : "Off: it sees none of the client's own systems."),
  manage: ["#/settings/integrations", "Integrations"],
})
const Works = picks("works", {
  lead: "Works from",
  ico: "folder",
  of: () => ctx.libraries,
  none: "No libraries yet.",
  note: (n) => (n ? "It finds footage and files here, and files what it delivers in the first." : "Off: it files what it delivers in the main library."),
  manage: ["#/library", "Library"],
})

const Bots = line("bots", {
  fixed: true,
  attrs: { instances: { default: null } },
  ico: "bot",
  lead: "At once",
  cls: "bots g-set",
  body: (v) => {
    const me = ctx.agents.find((x) => x.id === ctx.self)
    const bots = me?.bots ?? []
    const busy = bots.filter((b) => b.working).length
    return `<label class="money"><input class="l-n num" inputmode="numeric" value="${v.node.attrs.instances ?? ""}" placeholder="No limit" aria-label="How many at once"></label><span class="l-note">Each is a bot of its own, with its own computer and memory, made when work needs one. ${bots.length ? `${bots.length} so far${busy ? `, ${busy} working` : ""}: ${bots.map((b) => esc(b.name)).join(", ")}.` : ""}</span>`
  },
  wire: (v) => {
    const n = v.dom.querySelector(".l-n")
    n.addEventListener("input", () => {
      if (n.value.trim() === "") return v.set({ instances: null })
      const k = Number(n.value)
      if (Number.isInteger(k) && k >= 1 && k <= 20) v.set({ instances: k })
    })
  },
})

/** a skill's page: where its input is (its agent's page, the same for each of its skills) */
const InputNote = line("inputNote", {
  fixed: true,
  attrs: {},
  ico: "form",
  lead: "Its input",
  cls: "out",
  body: () => {
    const a = ctx.agents.find((x) => x.id === ctx.self)
    return `<span class="l-note">is on ${a ? `<a class="linkish" href="#/a/${esc(a.id)}">${esc(a.name)}'s page</a>` : "its agent's page"}, the same for every skill it has: ${ctx.input.length ? esc(ctx.input.map((f) => f.label).join(", ")) : "what it needs"}.</span>`
  },
})

const When = line("when", {
  attrs: { text: { default: "" } },
  ico: "clock",
  lead: "Use it for",
  cls: "out",
  body: (v) => `<input class="l-text" value="${esc(v.node.attrs.text)}" placeholder="when it fits, like a client's product ad from their takes" maxlength="400" aria-label="When to use it">`,
  wire: (v) => bind(v.dom.querySelector(".l-text"), (text) => v.set({ text })),
})

// ---- a skill on an agent's page: what it asks, hands back and checks, and a way to open it ----
const SkillCard = Node.create({
  name: "skill",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({ id: { default: null } }),
  parseHTML: () => [{ tag: "div[data-skill]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-skill": "" })],
  addNodeView() {
    return blockView((v) => {
      v.dom.className = "blk skillrow"
      v.dom.setAttribute("data-block", "skill")
      const draw = () => {
        const k = ctx.skills.find((x) => x.id === v.node.attrs.id)
        v.dom.innerHTML = `<button type="button" class="sr-open"${k ? "" : " disabled"}>${icon("form")}<span>${k ? esc(k.name) : "A skill that's gone"}</span></button><button type="button" class="x" title="Take it off" aria-label="Take it off">${icon("x")}</button>`
        if (k) v.dom.querySelector(".sr-open").addEventListener("click", () => ctx.openSkill(k.id))
        v.dom.querySelector(".x").addEventListener("click", () => v.remove())
      }
      return { draw }
    })
  },
})

// ---- \`/\`: the block menu, and \`@\`: a question named in its words ----
/** the slash menu's items for the page: an agent's loadout, or a skill's brief */
function items(editor) {
  const has = (n) => editor.$nodes(n)?.length > 0
  const checks = new Set((editor.$nodes("check") ?? []).map((c) => c.node.attrs.step))
  const next = Object.keys(CHECKS).find((k) => !checks.has(k)) ?? "plan"
  const check = { title: "Check with me", sub: "A step it stops at for a yes", icon: "stop", keys: "review approve check stop human", insert: { type: "check", attrs: { step: next } } }
  const text = [
    { title: "Text", sub: "Plain words, for it to read", icon: "para", keys: "paragraph text", run: (c) => c.setParagraph() },
    { title: "Heading", sub: "A section", icon: "text", keys: "heading title h2", run: (c) => c.setHeading({ level: 2 }) },
    { title: "List", sub: "Steps or rules", icon: "grid", keys: "bullet list steps", run: (c) => c.toggleBulletList() },
  ].map((x) => ({ ...x, group: "Text" }))
  if (ctx.kind === "skill") {
    const how = [
      { title: "It hands back", sub: "What it delivers", icon: "hand", keys: "output deliver result hands back", insert: { type: "handsBack" }, focus: ".l-text", once: "handsBack" },
      { title: "Use it for", sub: "When a project fits this skill", icon: "clock", keys: "when description use", insert: { type: "when" }, focus: ".l-text", once: "when" },
      check,
    ].map((x) => ({ ...x, group: "How it works" }))
    return [...how.filter((x) => !x.once || !has(x.once)), ...text]
  }
  // an agent's page is only its instructions: skills, connections, libraries, spend and hand-on are its Setup card
  if (ctx.kind === "agent") return text
  const on = new Set((editor.$nodes("skill") ?? []).map((n) => n.node.attrs.id))
  const skills = [
    ...ctx.skills.filter((k) => !on.has(k.id)).map((k) => ({ title: k.name, sub: k.description || "A skill", icon: "form", keys: `skill ${k.name}`, insert: { type: "skill", attrs: { id: k.id } } })),
    { title: "A new skill", sub: "Its instructions, what it hands back, its checks", icon: "plus", keys: "skill new brief form", make: true },
  ].map((x) => ({ ...x, group: "Give it a skill" }))
  const how = [
    { title: "Connected to", sub: "The client's systems it may reach", icon: "key", keys: "integrations connections mcp slack drive", insert: { type: "uses", attrs: { ids: [] } }, once: "uses" },
    { title: "Works from", sub: "The libraries it finds files in", icon: "folder", keys: "library libraries files footage", insert: { type: "works", attrs: { ids: [] } }, once: "works" },
    { title: "Spend up to", sub: "A budget a day, week, month or project", icon: "clock", keys: "budget spend limit money cost", insert: { type: "budget", attrs: { usd: null, period: "month" } }, focus: ".l-usd", once: "budget" },
    { title: "Hand it on", sub: "Another agent takes what it delivers", icon: "share", keys: "handoff hand next chain agent", insert: { type: "handoff" }, once: "handoff" },
  ].map((x) => ({ ...x, group: "How it works" }))
  return [...skills, ...how.filter((x) => !x.once || !has(x.once)), ...text]
}

/** a popup list at the caret, for `/` and `@` (Tiptap's suggestion render) */
function popup({ empty }) {
  let el, list, at = 0, props
  const draw = () => {
    list = props.items
    at = Math.min(at, Math.max(0, list.length - 1))
    let group = null
    el.innerHTML = list.length
      ? list
          .map((it, i) => {
            const g = it.group && it.group !== group ? `<div class="m-group">${esc((group = it.group))}</div>` : ""
            return `${g}<button type="button" class="m-item${i === at ? " on" : ""}" data-i="${i}" role="option" aria-selected="${i === at}">${icon(it.icon)}<span class="grow"><b>${esc(it.title)}</b><small>${esc(it.sub ?? "")}</small></span></button>`
          })
          .join("")
      : `<div class="m-empty">${esc(empty)}</div>`
    el.querySelector(".m-item.on")?.scrollIntoView({ block: "nearest" })
  }
  const place = () => {
    const r = props.clientRect?.()
    if (!r) return
    const h = el.offsetHeight
    el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${r.bottom + 8 + h > innerHeight ? Math.max(8, r.top - 8 - h) : r.bottom + 8}px`
  }
  return {
    onStart(p) {
      props = p
      at = 0
      el = document.createElement("div")
      el.className = "menu slash"
      el.setAttribute("role", "listbox")
      el.addEventListener("mousedown", (e) => e.preventDefault())
      el.addEventListener("click", (e) => {
        const b = e.target.closest(".m-item")
        if (b) props.command(list[Number(b.dataset.i)])
      })
      document.body.append(el)
      draw()
      place()
    },
    onUpdate(p) {
      props = p
      draw()
      place()
    },
    onKeyDown({ event }) {
      if (event.key === "ArrowDown") return (at = (at + 1) % Math.max(1, list.length)), draw(), true
      if (event.key === "ArrowUp") return (at = (at - 1 + list.length) % Math.max(1, list.length)), draw(), true
      if (event.key === "Enter" || event.key === "Tab") {
        if (!list.length) return false
        props.command(list[at])
        return true
      }
      if (event.key === "Escape") return el.remove(), true
      return false
    },
    onExit() {
      el?.remove()
    },
  }
}

const match = (q, it) => !q || `${it.title} ${it.keys ?? ""} ${it.group ?? ""}`.toLowerCase().includes(q.toLowerCase())
const Slash = Extension.create({
  name: "slash",
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: new PluginKey("slash"),
        char: "/",
        // "/new skill", "/short answer": names have spaces in them
        allowSpaces: true,
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== "title",
        items: ({ query, editor }) => items(editor).filter((it) => match(query, it)),
        command: ({ editor, range, props: it }) => {
          if (it.run) return it.run(editor.chain().focus().deleteRange(range)).run()
          // a new skill is made first (it's the account's, not the page's), then put where the /command was
          if (it.make) {
            editor.chain().focus().deleteRange(range).run()
            const at = editor.state.selection.from
            ctx.newSkill().then((k) => k && editor.chain().insertContentAt(Math.min(at, editor.state.doc.content.size), { type: "skill", attrs: { id: k.id } }).run())
            return
          }
          // a block goes in where the line was: a line that held only the /command is replaced, else it goes after it
          const $from = editor.state.doc.resolve(range.from)
          const para = $from.depth === 1 ? $from.parent : null
          const empty = para?.type.name === "paragraph" && para.content.size === range.to - range.from
          let at
          if (empty) {
            at = $from.before()
            editor.chain().focus().insertContentAt({ from: at, to: $from.after() }, it.insert).run()
          } else {
            at = $from.after(1) - (range.to - range.from)
            editor.chain().focus().deleteRange(range).insertContentAt(at, it.insert).run()
          }
          if (it.focus)
            requestAnimationFrame(() => {
              const dom = editor.view.nodeDOM(at)
              dom?.querySelector?.(it.focus)?.focus()
            })
        },
        render: () => popup({ empty: "No block by that name. Keep typing, or Escape." }),
      }),
    ]
  },
})

const AskMention = Mention.extend({ name: "mention" }).configure({
  HTMLAttributes: { class: "mention" },
  renderText: ({ node }) => `@${node.attrs.label ?? node.attrs.id}`,
  renderHTML: ({ node, options }) => ["span", mergeAttributes({ "data-type": "mention", class: "mention", "data-id": node.attrs.id }, options.HTMLAttributes), `@${node.attrs.label ?? node.attrs.id}`],
  suggestion: {
    char: "@",
    items: ({ query, editor }) =>
      fieldsFor(editor.state.doc)
        .filter((a) => a.label.trim())
        .map((a) => ({ title: a.label, sub: `${FIELD_TYPES[a.type]?.name ?? "Answer"}: from its input`, icon: FIELD_TYPES[a.type]?.icon ?? "text", id: a.key || keyOf(a.label), label: a.label, group: "Its input" }))
        .filter((it) => match(query, it)),
    command: ({ editor, range, props: it }) => editor.chain().focus().insertContentAt(range, [{ type: "mention", attrs: { id: it.id, label: it.label } }, { type: "text", text: " " }]).run(),
    render: () => popup({ empty: "Its agent's Input has no field by that name." }),
  },
})

// ---- the handle beside a block: + to add a line, ⋮⋮ to drag it ----
const Handle = Extension.create({
  name: "handle",
  addOptions: () => ({ add: true }),
  addProseMirrorPlugins() {
    const editor = this.editor
    const canAdd = this.options.add
    return [
      new Plugin({
        key: new PluginKey("handle"),
        view(view) {
          const h = document.createElement("div")
          h.className = "gutter"
          h.innerHTML = `<button type="button" class="g-add" aria-label="Add a line below" title="Add a line below">${icon("plus")}</button><button type="button" class="g-drag" draggable="true" aria-label="Drag to move" title="Drag to move, click to select">${icon("grip")}</button>`
          const host = view.dom.parentElement
          if (!canAdd) h.querySelector(".g-add").remove()
          host.append(h)
          let block = null
          const top = (el) => {
            let n = el
            while (n && n.parentElement !== view.dom) n = n.parentElement
            return n
          }
          const posOf = (el) => {
            const p = view.posAtDOM(el, 0)
            const $p = view.state.doc.resolve(Math.min(p, view.state.doc.content.size))
            return $p.depth ? $p.before(1) : p
          }
          const show = (el) => {
            block = el
            if (!el || el.matches("h1.title")) return h.classList.remove("on")
            const r = el.getBoundingClientRect(), hr = host.getBoundingClientRect()
            const lineH = el.classList.contains("blk") ? 34 : parseFloat(getComputedStyle(el).lineHeight) || 24
            h.style.top = `${r.top - hr.top + (el.classList.contains("ask") ? 14 : 0) + Math.max(0, (Math.min(lineH, r.height) - 28) / 2)}px`
            h.classList.add("on")
          }
          const move = (e) => {
            if (h.contains(e.target)) return
            const x = Math.max(view.dom.getBoundingClientRect().left + 8, e.clientX)
            const hit = document.elementFromPoint(x, e.clientY)
            const el = hit && view.dom.contains(hit) ? top(hit) : null
            if (el) show(el)
          }
          host.addEventListener("mousemove", move)
          host.addEventListener("mouseleave", (e) => !h.contains(e.relatedTarget) && h.classList.remove("on"))
          h.querySelector(".g-add")?.addEventListener("click", () => {
            if (!block) return
            const pos = posOf(block)
            const after = pos + view.state.doc.nodeAt(pos).nodeSize
            editor.chain().insertContentAt(after, { type: "paragraph", content: [{ type: "text", text: "/" }] }).setTextSelection(after + 2).focus().run()
          })
          const drag = h.querySelector(".g-drag")
          drag.addEventListener("click", () => block && editor.chain().setNodeSelection(posOf(block)).focus().run())
          drag.addEventListener("dragstart", (e) => {
            if (!block) return
            const pos = posOf(block)
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
            const slice = view.state.selection.content()
            view.dragging = { slice, move: true }
            e.dataTransfer.effectAllowed = "move"
            e.dataTransfer.setData("text/plain", block.textContent ?? "")
            e.dataTransfer.setDragImage(block, 8, 12)
          })
          drag.addEventListener("dragend", () => h.classList.remove("on"))
          return {
            update: () => block && !view.dom.contains(block) && h.classList.remove("on"),
            destroy: () => (host.removeEventListener("mousemove", move), h.remove()),
          }
        },
      }),
    ]
  },
})

// ---- the profile <-> the page ----
const asksIn = (doc) => {
  const out = []
  doc.forEach((n) => n.type.name === "ask" && out.push(n.attrs))
  return out
}
/** the fields a page's words can name (@): its agent's Input */
const fieldsFor = () => ctx.input

/** the job's text as blocks: blank lines part paragraphs, "## " a heading, "- " a list, "@Label" a question named */
function proseOf(job, fields) {
  const labels = fields.map((f) => f.label).sort((a, b) => b.length - a.length)
  const inline = (s) => {
    const out = []
    let rest = s
    while (rest) {
      const i = rest.indexOf("@")
      const hit = i < 0 ? null : labels.find((l) => rest.startsWith(l, i + 1))
      if (i < 0 || !hit) {
        const cut = i < 0 ? rest.length : i + 1
        out.push(rest.slice(0, cut))
        rest = rest.slice(cut)
        continue
      }
      if (i) out.push(rest.slice(0, i))
      const f = fields.find((x) => x.label === hit)
      out.push({ type: "mention", attrs: { id: f.key, label: f.label } })
      rest = rest.slice(i + 1 + hit.length)
    }
    // merge the bits of text, drop the empty ones
    const merged = []
    for (const b of out) typeof b === "string" && typeof merged.at(-1) === "string" ? (merged[merged.length - 1] += b) : merged.push(b)
    return merged.filter((b) => b !== "").map((b) => (typeof b === "string" ? { type: "text", text: b } : b))
  }
  const blocks = []
  for (const para of String(job ?? "").split(/\n\s*\n/)) {
    const lines = para.split("\n").filter((l) => l.trim())
    if (!lines.length) continue
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      blocks.push({ type: "bulletList", content: lines.map((l) => ({ type: "listItem", content: [{ type: "paragraph", content: inline(l.replace(/^[-*]\s+/, "")) }] })) })
      continue
    }
    const h = /^(#{2,3})\s+(.*)$/.exec(lines[0])
    if (h && lines.length === 1) {
      blocks.push({ type: "heading", attrs: { level: h[1].length }, content: inline(h[2]) })
      continue
    }
    blocks.push({ type: "paragraph", content: inline(lines.join(" ")) })
  }
  return blocks
}

/** an agent's page: its name and its instructions (its setup is the Setup card under the name, saved on its own) */
export function readAgent(a) {
  return {
    type: "doc",
    content: [
      { type: "title", content: a.name ? [{ type: "text", text: a.name }] : [] },
      ...(proseOf(a.job, ctx.input).length ? proseOf(a.job, ctx.input) : [{ type: "paragraph" }]),
      { type: "paragraph" },
    ],
  }
}

/** a skill's page, the form people fill in: its name, its instructions, its questions, what it hands back, its checks */
export function readSkill(k) {
  return {
    type: "doc",
    content: [
      { type: "title", content: k.name ? [{ type: "text", text: k.name }] : [] },
      { type: "when", attrs: { text: k.description ?? "" } },
      ...(proseOf(k.instructions, ctx.input).length ? proseOf(k.instructions, ctx.input) : [{ type: "paragraph" }]),
      { type: "inputNote" },
      { type: "handsBack", attrs: { text: k.output ?? "" } },
      ...k.checks.map((step) => ({ type: "check", attrs: { step } })),
      { type: "paragraph" },
    ],
  }
}

/** text of a block's inline content, mentions as @Label (by the question's label now, if it was renamed) */
function textOf(node, labels) {
  let s = ""
  node.forEach((c) => {
    if (c.isText) s += c.text
    else if (c.type.name === "mention") s += `@${labels.get(c.attrs.id) ?? c.attrs.label ?? c.attrs.id}`
    else if (c.type.name === "hardBreak") s += "\n"
  })
  return s
}

/** the page's prose as text (blank lines between blocks, ## headings, - lists, @Label for a question) */
function proseText(doc, labels) {
  const prose = []
  doc.forEach((n) => {
    const t = n.type.name
    if (t === "paragraph") prose.push(textOf(n, labels).trim())
    else if (t === "heading") prose.push(`${"#".repeat(n.attrs.level)} ${textOf(n, labels).trim()}`)
    else if (t === "bulletList" || t === "orderedList") {
      const ls = []
      n.forEach((li) => li.forEach((p) => ls.push(`- ${textOf(p, labels).trim()}`)))
      prose.push(ls.join("\n"))
    } else if (t === "blockquote") n.forEach((p) => prose.push(textOf(p, labels).trim()))
  })
  return prose.filter(Boolean).join("\n\n")
}
const titleOf = (doc) => {
  let name = ""
  doc.forEach((n) => n.type.name === "title" && (name = n.textContent.trim()))
  return name
}

/** an agent's page as what PATCH /v1/agents/:id takes, and what won't be saved yet */
export function writeAgent(doc) {
  const name = titleOf(doc)
  // its setup (skills, rules, connections, libraries, spend, hand-on) is the Setup card and its settings the side
  // column, each saved on its own: the page saves only its name and instructions
  const problems = []
  if (!name) problems.push("Give it a name at the top.")
  return {
    profile: { ...(name ? { name } : {}), job: proseText(doc, new Map(ctx.input.map((f) => [f.key, f.label]))) },
    problems,
  }
}

/** a skill's page as what PATCH /v1/skills/:id takes, and what won't be saved yet (its brief stays as it is: a
 *  project's questions are its agent's Input) */
export function writeSkill(doc) {
  const labels = new Map(ctx.input.map((a) => [a.key, a.label]))
  const name = titleOf(doc)
  let output = "", description = ""
  const checks = []
  doc.forEach((n) => {
    const t = n.type.name
    if (t === "handsBack") output ||= n.attrs.text.trim()
    else if (t === "when") description ||= n.attrs.text.trim()
    else if (t === "check") checks.push(n.attrs.step)
  })
  const problems = []
  if (!name) problems.push("Give it a name at the top.")
  return {
    profile: { ...(name ? { name } : {}), description, instructions: proseText(doc, labels), output, checks: [...new Set(checks)] },
    problems,
  }
}

// ---- an agent's Input: its own small document, pinned above the page ----
/** the fields a finished question block makes (a label; a choice's two options), as PATCH's `input` takes them */
const fieldOf = (a) => ({ ...(a.key ? { key: a.key } : {}), label: a.label.trim(), type: a.type, required: a.required, hint: a.hint.trim(), options: a.type === "choice" ? a.options.map((o) => o.trim()).filter(Boolean) : [], needs: a.type === "document" ? a.needs.map((o) => o.trim()).filter(Boolean) : []})
const finished = (a) => a.label.trim() && (a.type !== "choice" || a.options.filter((o) => o.trim()).length >= 2)
export const readInput = (fields) => ({ type: "doc", content: fields.map((f) => ({ type: "ask", attrs: { key: f.key, label: f.label, type: f.type, required: f.required, hint: f.hint, options: f.options, needs: f.needs ?? [] } })) })
export function writeInput(doc) {
  const asks = asksIn(doc)
  const input = asks.filter(finished).map(fieldOf)
  const problems = []
  if (asks.length > input.length) problems.push(`${asks.length - input.length === 1 ? "A field isn't" : "Some fields aren't"} finished, so ${asks.length - input.length === 1 ? "it isn't" : "they aren't"} saved yet.`)
  if (!input.length) problems.push("It needs one field at least.")
  return { input, problems }
}
const InputDoc = Node.create({ name: "doc", topNode: true, content: "ask*" })
export function mountInput(el, { content, onChange }) {
  return new Editor({
    element: el,
    content,
    extensions: [InputDoc, StarterKit.configure({ document: false, heading: false, bulletList: false, orderedList: false, listItem: false, blockquote: false, codeBlock: false, code: false, horizontalRule: false, link: false, trailingNode: false }), Ask, Handle.configure({ add: false })],
    // only its fields' own boxes take typing: a key or a paste on the document itself (a field picked) never replaces it
    editorProps: { attributes: { class: "doc input-doc", "aria-label": "Its input: the fields every project needs" }, handleTextInput: () => true, handleKeyPress: () => true, handlePaste: () => true },
    onUpdate: ({ editor: ed, transaction }) => !transaction.getMeta("quiet") && onChange?.(ed),
  })
}
/** a new field at the end of the Input, its label ready to type */
export function addField(editor, type) {
  const at = editor.state.doc.content.size
  editor.chain().insertContentAt(at, { type: "ask", attrs: { type, options: type === "choice" ? ["", ""] : [], needs: type === "document" ? [""] : [] } }).run()
  requestAnimationFrame(() => editor.view.nodeDOM(at)?.querySelector?.(".ask-label")?.focus())
}

// ---- the editor ----
export function mount(el, { content, onChange, under = null }) {
  const editor = new Editor({
    element: el,
    under,
    content,
    extensions: [
      Doc,
      Title,
      StarterKit.configure({ document: false, heading: { levels: [2, 3] }, codeBlock: false, code: false, horizontalRule: false, link: { openOnClick: false, autolink: true }, trailingNode: { node: "paragraph" } }),
      Placeholder.configure({
        showOnlyCurrent: true,
        includeChildren: false,
        placeholder: ({ node, editor: ed }) =>
          node.type.name === "title" ? "Name it" : node.type.name === "heading" ? "A heading" : ed.state.doc.childCount <= 4 ? (ctx.kind === "skill" ? "How to do it, for it to read. Type / to add how it works, @ to name a field of its input." : "Anything else it should know, in plain words. @ names a field of its input.") : "Type / for a block, @ to name a field of its input",
      }),
      Ask,
      HandsBack,
      Check,
      InputNote,
      Tools,
      Budget,
      Handoff,
      Uses,
      Works,
      Bots,
      When,
      SkillCard,
      AskMention,
      Slash,
      Handle,
    ],
    editorProps: { attributes: { class: "doc", spellcheck: "true", "aria-label": ctx.kind === "skill" ? "The skill's page" : "The agent's page", "aria-multiline": "true", role: "textbox" } },
    onUpdate: ({ editor: ed, transaction }) => !transaction.getMeta("quiet") && onChange?.(ed),
  })
  return editor
}

/** after a save: each question gets the key the API gave it, so renaming it later keeps its webhook's key */
export function settleKeys(editor, fields = []) {
  const tr = editor.state.tr
  let i = 0
  editor.state.doc.forEach((n, pos) => {
    if (n.type.name !== "ask") return
    const a = n.attrs
    const ok = a.label.trim() && (a.type !== "choice" || a.options.filter((o) => o.trim()).length >= 2)
    if (!ok) return
    const f = fields[i++]
    if (f && !a.key) tr.setNodeMarkup(pos, undefined, { ...a, key: f.key })
  })
  if (tr.docChanged) editor.view.dispatch(tr.setMeta("quiet", true).setMeta("addToHistory", false))
}

export { TextSelection }
