import { APP_NAMES, icon, logo } from "/ui.js"
import { footageApp, footagePicker, folderLink, sourceHint, sourceContext } from "/source-draft.js"
import { pick } from "/select.js"

// Both inputs use the same drop card, compact search and upload action.
export function attachmentBar(id, placeholder, sources = false) {
  return `<div class="brf-bar"><span class="brf-s"><i class="brf-s1">${icon("search", 15)}</i><i class="brf-s2">${icon(sources ? "folder" : "file", 16)}</i></span>
    <input id="${id}" role="combobox" aria-autocomplete="list" aria-expanded="false"${sources ? "" : ` aria-controls="${id}-r"`} autocomplete="off" spellcheck="false" placeholder="${placeholder}">
    <span class="brf-srcs" aria-hidden="true"></span>
    <button type="button" class="brf-up" aria-label="${sources ? "Upload footage" : "Upload"}">${icon("upload", 15)}<span>Upload</span></button>
    <input type="file" multiple hidden${sources ? ' accept="video/*"' : ""}></div>`
}

export const placeKey = p => `${p.library}/${p.folder ?? ""}`
const count = n => n == null ? "" : `${n} file${n === 1 ? "" : "s"}`
const parts = p => (p.name ?? "").split(" › ")
function sourceIcon(place, size, catalog) {
  const app = footageApp(place, catalog)
  if (!app || !Object.hasOwn(APP_NAMES,app)) return icon(place.folder ? "folder" : "layers", size)
  const name = APP_NAMES[app]
  return `<span role="img" aria-label="${name}" title="${name}">${logo(app,size)}</span>`
}

function detail(p) {
  const parents = parts(p).slice(0,-1)
  // Keep the angle next to the folder name, even when long paths truncate on a phone.
  if (parents.length > 2) parents.unshift(parents.pop())
  return [count(p.files), ...parents].filter(Boolean).join(" · ")
}

export function sourcePicker(host, keep, {api, current, apply, paste, remove, review}) {
  const bar = host.querySelector(".brf-bar"), q = bar.querySelector('[role="combobox"]')
  const list = host.querySelector(".brf-ft-l")
  const providers = new Set((keep.catalog ?? []).filter(l => !l.client || l.client === keep.client)
    .flatMap(l => (l.sources ?? []).filter(s => s.direction !== "out").map(s => s.app)))
  bar.querySelector(".brf-srcs").innerHTML = [icon("layers",14), ...[...providers].slice(0,3).map(a=>logo(a,14))].map(m=>`<i>${m}</i>`).join("")
  let controller
  const idle = () => bar.classList.toggle("idle", !controller && list.hidden && host.querySelector(".brf-ft-linked").hidden)
  function draw() {
    list.replaceChildren()
    for (const [index,p] of current().entries()) {
      if (p.by === "upload" && !keep.client) continue // Space uploads can be reviewed as a group.
      const row = document.createElement("li")
      row.className = "brf-item ok"
      row.title = [p.name, p.why].filter(Boolean).join("\n")
      row.innerHTML = `<span class="brf-ic">${sourceIcon(p,16,keep.catalog)}</span><span class="brf-n"><b></b><small></small></span><button type="button" class="brf-x" aria-label="Remove source">${icon("close",13)}</button>`
      row.querySelector("b").textContent = parts(p).at(-1)
      row.querySelector("small").textContent = detail(p) || (p.only ? count(p.only.length) : "Library")
      row.querySelector("button").onclick = () => remove(p)
      if(keep.client) {
        const open=document.createElement("button")
        open.type="button"
        open.className="brf-browse"
        open.dataset.place=index
        open.setAttribute("aria-label","Browse "+(parts(p).at(-1)||"source"))
        open.onclick=()=>review.browse(index)
        open.innerHTML=icon("chev",15)
        const info=row.querySelector(".brf-n")
        info.before(open)
        open.prepend(info)
      }
      list.append(row)
    }
    list.hidden = !list.childElementCount
    idle()
  }
  async function open() {
    if (controller) return
    controller = new AbortController()
    idle()
    let all = []
    const selected = current().map(placeKey)
    const options = footagePicker(selected, async () => {
      const query = new URLSearchParams(sourceContext(keep))
      const path = "/v1/libraries/footage" + (query.size ? "?"+query : "")
      all = (await api(path)).data ?? []
      return {items: all.map(o => ({
        value: placeKey(o), label: o.folder ? parts(o).at(-1) : `All of ${o.name}`,
        group: [parts(o)[0], o.client || "Workspace"].join(" · "),
        icon: sourceIcon(o,15),
        hint: [sourceHint(o), o.synced === "drive" ? "Drive sync" : o.synced ? "Sync" : o.driveFolder ? "Drive folder" : "", detail(o)].filter(Boolean).join(" · "),
        driveFolder: o.driveFolder,
      }))}
    })
    const keys = await pick(bar, {...options, input:q, signal:controller.signal})
    controller = null
    q.value = ""
    if (keys) {
      const removed = selected.filter(k=>!keys.includes(k))
      const added = all.filter(o=>keys.includes(placeKey(o)) && !selected.includes(placeKey(o)))
      if (added.length || removed.length) apply(removed, added)
    }
    idle()
  }
  q.addEventListener("focus", open)
  q.addEventListener("click", open)
  q.addEventListener("input", e => { e.stopPropagation(); open() })
  q.addEventListener("keydown", e => { if (e.key === "ArrowDown" && !controller) { e.preventDefault(); open() } })
  q.addEventListener("paste", e => {
    const url = e.clipboardData.getData("text/plain").trim()
    const folder = keep.client && folderLink(url)
    if (!folder) return
    e.preventDefault()
    controller?.abort()
    q.blur()
    paste(url, folder)
  })
  bar.addEventListener("mousedown", e => {
    if (!e.target.closest("input,button")) { e.preventDefault(); q.focus(); open() }
  })
  return {draw, idle, dispose:()=>controller?.abort()}
}
