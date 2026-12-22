// Adding a library sync: which tool, the place in it picked from the tool's own live list (sources.js placeLoader: a
// Drive folder or shared drive, a Dropbox or Box folder, each of which can be gone into, a Slack channel, a Frame.io
// project), and which way. A place can be typed too when its tool's list can't come (an expired connection says so in
// the list, with the way to reconnect it). A place that isn't there yet can be made from the list's foot, in the tool's
// own words (sources.js placeMaker: a Drive folder or shared drive, a Dropbox or Box folder, a Slack channel), and it's
// picked as if it had been chosen. Air and S3 aren't offered: their syncs don't run yet (sync-run.ts).
// Resolves { app, path, ref?, direction } (ref: the place's id in the tool, when it was picked), or null.
import { identityKit } from "/space-model.js"
import { logo } from "/ui.js"
import { select } from "/select.js"
import { step, field as sheetField, release } from "/sheet.js"
import { esc } from "/app.js"
import { PLACES, placeLoader, placeMaker, connections, statusIn, statusWords, nameOf } from "/sources.js"

/** each tool's place, in its own words, and what a typed one looks like */
const PLACE = {
  store: { label:"Store listing URL", noun:"listing", typed:"https://play.google.com/store/apps/details?id=…" },
  drive: { label: "Folder", noun: "folder", typed: "Inkwhorl UA › 02 Games" },
  dropbox: { label: "Folder", noun: "folder", typed: "Clients › Inkwhorl" },
  box: { label: "Folder", noun: "folder", typed: "Deliveries › 2026" },
  frameio: { label: "Project", noun: "project", typed: "Inkwhorl UA reviews" },
  slack: { label: "Channel", noun: "channel", typed: "#ua-creative" },
  // not offered (libraries.js leaves them out of the tools): kept so a sync of theirs from before is labelled right
  s3: { label: "Bucket and path", noun: "path", typed: "s3://inkwhorl-ua/renders" },
  air: { label: "Board", noun: "board", typed: "Embertoffee › Summer" },
}
/** what a tool's place is called ("Folder", "Channel", "Project") */
export const placeLabel = (app) => PLACE[app]?.label ?? "Place"
const CSS = `
/* the place's own lines stay grey when it's the one in error: only the error line is red */
.sa-alt, .sa-path { font-size: 12px; line-height: 1.4; color: var(--ink-3, #75747b); }
.sa-alt { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
.sh-f.bad .sa-req { color: var(--bad, #b42318); }
.sa-alt button { background: none; border: 0; padding: 0; font: inherit; color: var(--ink); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
.sa-alt button:hover, .sa-alt a:hover { text-decoration-color: var(--ink); }
.sa-alt a { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
.sa-path { color: var(--ink-2, #44434a); }
`
let styled = false

export function addSyncDialog({ apps, directions, app: first = "drive" }) {
  if (!styled) { styled = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s) }
  return step({
    title: "Add a sync", ok: "Add sync",
    build(body) {
      body.innerHTML = `<div class="sh-f" data-tool><label class="sh-l" id="sa-tool-l">Tool</label></div>
        <div class="sh-f" data-place><label class="sh-l" id="sa-place-l"></label><div data-slot></div><small class="sa-path" hidden></small><small class="sh-h sa-req" hidden></small><small class="sa-alt"></small></div>`
      const place = body.querySelector("[data-place]")
      const slot = place.querySelector("[data-slot]")
      const pathLine = place.querySelector(".sa-path"), req = place.querySelector(".sa-req"), alt = place.querySelector(".sa-alt")
      let app = apps[first] ? first : Object.keys(apps)[0]
      let typing = false
      let field = null // the place's dropdown, or its text box
      const way = sheetField({ key: "direction", label: "Which way", type: "choice", segmented: true, options: Object.entries(directions).map(([value, label]) => ({ value, label })) })
      const conns = connections().catch(() => [])
      let known = []

      const tool = select({
        label: "Tool",
        value: app,
        options: Object.keys(apps).map((a) => ({ value: a, label: apps[a], icon: logo(a, 15), hint: PLACES[a] ? "" : `${PLACE[a]?.label ?? "Its place"} typed in` })),
        onChange: (v) => { app = v; typing = false; drawPlace() },
      })
      tool.setAttribute("aria-labelledby", "sa-tool-l")
      body.querySelector("[data-tool]").append(tool)
      body.append(way.el)

      function drawPlace() {
        const P = PLACE[app] ?? { label: "Place", noun: "place", typed: "" }
        const load = placeLoader(app)
        way.el.hidden=app==="store"
        place.querySelector("#sa-place-l").textContent = P.label
        place.classList.remove("bad")
        req.hidden = true
        pathLine.hidden = true
        slot.textContent = ""
        if (load && !typing) {
          field = select({
            load,
            drill: true,
            top: nameOf(app),
            create: placeMaker(app) ?? undefined,
            label: P.label,
            placeholder: `Pick a ${P.noun}`,
            note: `${nameOf(app)} ${P.noun}s`,
            empty: `No ${P.noun}s found`,
            emptyHint: `Nothing in this ${nameOf(app)} is shared with the connected account yet.`,
            onChange: () => {
              req.hidden = true
              place.classList.remove("bad")
              const x = field.item()
              pathLine.textContent = x?.path && x.path !== x.label ? x.path : ""
              pathLine.hidden = !pathLine.textContent
            },
          })
          field.setAttribute("aria-labelledby", "sa-place-l")
          slot.append(field)
          // a connection that can't list says so here, before the list is opened
          const st = statusIn(known, app), n = esc(nameOf(app))
          alt.innerHTML = st === "active" ? `<span>From your ${n}.${PLACES[app] === "folders" ? " Use › to look inside a folder, or make a new one at the bottom of the list." : placeMaker(app) ? ` You can make a new ${P.noun} at the bottom of the list.` : ""}</span><button type="button" data-type>Type it instead</button>`
            : `<span>${st === "expired" ? `The ${n} connection has expired.` : st === "waiting" ? `${n} is still connecting.` : `${n} isn't connected.`}</span><a href="#/settings" data-fix>${st === "expired" ? "Reconnect it" : "Open Settings"}</a><button type="button" data-type>Type it instead</button>`
        } else {
          field = document.createElement("input")
          field.type = "text"
          field.className = "sh-in"
          field.placeholder = P.typed
          field.setAttribute("aria-labelledby", "sa-place-l")
          field.addEventListener("input", () => { req.hidden = true; place.classList.remove("bad") })
          slot.append(field)
          alt.innerHTML = app==="store" ? "Sync the public icon and screenshots daily. No account needed." : load ? `<span>As ${esc(nameOf(app))} names it.</span><button type="button" data-pick>Pick from the list instead</button>` : `<span>As ${esc(nameOf(app))} names it: raea can't list ${esc(nameOf(app))} yet.</span>`
        }
        alt.querySelector("[data-fix]")?.addEventListener("click", () => release())
        alt.querySelector("[data-type]")?.addEventListener("click", () => { typing = true; drawPlace(); field.focus() })
        alt.querySelector("[data-pick]")?.addEventListener("click", () => { typing = false; drawPlace(); field.focus() })
      }
      drawPlace()
      // each tool's connection, said in the tool list and under the place once it's known
      conns.then((c) => {
        known = c
        tool.setOptions(Object.keys(apps).map((a) => ({ value: a, label: apps[a], icon: logo(a, 15), hint: PLACES[a] ? statusWords[statusIn(c, a)] : `${PLACE[a]?.label ?? "Its place"} typed in` })))
        if (!typing && body.isConnected && PLACES[app]) drawPlace()
      })

      return {
        value() {
          // nothing picked or typed holds it back, said under it
          if (!String(field.value ?? "").trim()) {
            req.textContent = field.tagName === "INPUT" ? `Say which ${PLACE[app]?.noun ?? "place"}` : `Pick a ${PLACE[app]?.noun ?? "place"}`
            req.hidden = false
            place.classList.add("bad")
            field.focus()
            return undefined
          }
          if(app==="store"){
            let listing
            try { listing=identityKit(field.value).listing } catch { listing=null }
            if(listing)return {app,path:listing,direction:"in"}
            req.textContent="Paste a Google Play or Apple App Store listing link."
            req.hidden=false
            place.classList.add("bad")
            field.focus()
            return undefined
          }
          const direction = way.get() || "in"
          if (field.tagName === "INPUT") return { app, path: field.value.trim(), direction }
          const x = field.item()
          return x ? { app, path: x.path ?? x.label, ref: x.id, direction } : undefined
        },
        focus: () => tool,
      }
    },
  })
}
