import { backLink } from "/space-navigation.js"
import { api, esc, state, statusWord } from "/base.js"
import { icon, toast } from "/ui.js"
import { thumbImg } from "/thumbs.js"
import { eventMedia } from "./inbox-event.js"
import { sections } from "./space-model.js"

import { threadURL } from "./space-model.js"
import { more, bindMenu, projectActions } from "/space-actions.js"
export { threadURL }
export const reviewURL = p => "#/review/" + p.id
const label = (file, i) => (file.name || "Result " + (i+1)).replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g," ")
export function preview(file) {
  if (!file) return icon("folder", 22)
  const video = file.type === "video" || /\.(mov|mp4|m4v|webm)(\?|$)/i.test(file.url)
  return thumbImg(file.src || file.url, video ? "video" : "image")
}

export function output(p, events) {
  const report = p.reports?.at(-1) || p.waiting
  const event = events.find(e => e.project === p.id && e.kind === "check" && !e.hidden && (!report?.at || e.at === report.at))
  const files = event ? eventMedia(event) : []
  if (!files.length) for (const link of report?.links ?? []) {
    if (typeof link === "string") files.push(...eventMedia({files:[{url:link}]}))
  }
  return {report,files}
}
export function gallery(files, indices) {
  return indices.map(i => `<button type="button" data-cut="${i}" title="${esc(label(files[i],i))}">
    <span>${preview(files[i])}${icon("play",17)}</span><b>${esc(label(files[i],i))}</b></button>`).join("")
}

export async function documentPage(host, ctx, project) {
  const {space, events, ws, viewer} = ctx
  const {report,files} = output(project,events)
  ctx.files = files
  const path = `/v1/boards/spaces/${project.id}`
  const key = "overview:" + JSON.stringify([ws,viewer,project.id])
  const [{Editor,StarterKit,Placeholder}, saved] = await Promise.all([import("/vendor/tiptap.js"), api(path,{ws})])
  if (!host.isConnected) return
  let draft = null
  try { draft = JSON.parse(sessionStorage.getItem(key)) } catch { toast("Could not recover a draft.") }
  let version = draft?.version ?? saved.version
  let dirty = !!draft
  host.innerHTML = `<div class="sp-bar">${backLink(space?threadURL(space):"#/activity/projects",space?.name||"Projects")}
    <strong class="sp-flex">Project</strong><a href="${reviewURL(project)}">${icon("layers")} Review</a>${more(project.title)}</div>
    <div class="sp-format">
    <button data-cmd="undo" title="Undo">${icon("undo")}</button><button data-cmd="redo" title="Redo">${icon("again")}</button>
    <button data-cmd="toggleHeading" title="Heading">H</button><button data-cmd="toggleBold" title="Bold"><strong>B</strong></button>
    <button data-cmd="toggleItalic" title="Italic"><i>I</i></button><button data-cmd="toggleBulletList" title="Bulleted list">• ≡</button>
    <button data-cmd="toggleOrderedList" title="Numbered list">1 ≡</button><button data-cmd="toggleBlockquote" title="Quote">❞</button>
    <select aria-label="Overview history"></select><button class="sp-save">Save</button></div>
    <div class="sp-paper"><article>
      <small>${esc(space?.name||"Projects")} · ${esc(report?.intent === "fyi" ? "For review" : statusWord(project.status))}</small>
      <h1>${esc(project.title)}</h1><div class="sp-editor"></div><small role="status"></small>
      <section class="sp-results"><h2>Results</h2>
      ${files.length ? `<p>${files.length} ${files.length===1?"file":"files"}</p>` :
        `<p>${report ? "Open the review to inspect the latest result." : "No results yet."}</p>`}
      ${sections(files, report?.board).map(g=>`<h3>${esc(g.title)}</h3><div class="sp-grid">${gallery(files,g.files)}</div>`).join("")}</section>
    </article></div>`
  bindMenu(host.querySelector(".sp-bar"),()=>projectActions(ctx,project,"document"))
  const select = host.querySelector("select"), save = host.querySelector(".sp-save"), note = host.querySelector('[role="status"]')
  const history = latest => {
    select.replaceChildren()
    for (let i=latest;i>0;i--) select.add(new Option("v"+i, i))
    select.hidden = latest < 1
  }
  history(saved.latest)
  const pending = () => {
    save.disabled = !dirty
    note.textContent = dirty ? "Unsaved overview" : version ? "Saved · v" + version : ""
    if (dirty) try { sessionStorage.setItem(key, JSON.stringify({doc:editor.getJSON(),version})) }
    catch { note.textContent = "Save before leaving. Browser storage is full." }
  }
  const editor = new Editor({
    element:host.querySelector(".sp-editor"), content:draft?.doc || saved.doc || "",
    extensions:[StarterKit.configure({heading:{levels:[1,2,3]},link:false,codeBlock:false,horizontalRule:false}),
      Placeholder.configure({placeholder:"What are we making? What did we decide?"})],
    onUpdate() { dirty = true; pending() },
  })
  pending()
  for (const b of host.querySelectorAll("[data-cmd]")) b.onclick = () => {
    const cmd = b.dataset.cmd
    const chain = editor.chain().focus()
    if (cmd === "toggleHeading") chain.toggleHeading({level:2}).run()
    else chain[cmd]().run()
  }
  select.onchange = async () => {
    const n = Number(select.value)
    if (dirty && !confirm("Replace your unsaved draft with this version?")) { select.selectedIndex = 0; return }
    save.disabled = select.disabled = true
    try {
      const v = await api(path+"?version="+n,{ws})
      if (!host.isConnected) return
      version = v.latest
      editor.commands.setContent(v.doc)
      dirty = n !== v.latest
      if (!dirty) sessionStorage.removeItem(key)
      history(v.latest)
      select.value = String(n)
      pending()
    } catch(e) { toast(e.message); pending() } finally { select.disabled = false }
  }
  save.onclick = async () => {
    save.disabled = select.disabled = true
    const doc = editor.getJSON()
    try {
      const v = await api(path,{ws,method:"PUT",body:JSON.stringify({version,doc})})
      version = v.version
      if (sessionStorage.getItem(key) && JSON.stringify(JSON.parse(sessionStorage.getItem(key)).doc)===JSON.stringify(doc)) sessionStorage.removeItem(key)
      if (!host.isConnected) return
      dirty = !editor.isDestroyed && JSON.stringify(editor.getJSON()) !== JSON.stringify(doc)
      history(version)
      pending()
    } catch(e) {
      save.disabled = false
      if (e.status === 409) {
        const v = await api(path,{ws})
        history(v.latest)
        select.selectedIndex = -1
        note.textContent = "Someone saved a newer overview. Copy your changes, then choose the latest version."
      } else toast(e.message)
    } finally { select.disabled=false }
  }
  return () => editor.destroy()
}
