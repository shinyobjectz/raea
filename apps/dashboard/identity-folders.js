import { api, esc, state } from "/app.js"
import { icon, toast } from "/ui.js"
import { pick } from "/select.js"
import { footagePicker, identitySources, sourceHint, sourceShortcut } from "./source-draft.js"
import { sourceURL } from "./space-model.js"

/** One scoped list for the identity page and its project picker. Never change the write destination. */
export async function identityFolders(host, client, settings) {
  const {page, row, set, applyFilter, active} = settings
  const ws = state.ws, id = client.id
  const current = () => host.isConnected && ws === state.ws && active()
  const endpoint = "/v1/libraries/footage"
  const canSave = page.access.admin && page.s?.you?.kind==="session" && page.s.you.email && !page.s.you.agent
  const renderList = options => {
    if (!current()) return
    const shown = identitySources(options)
    const available = options.filter(o=>o.folderKey && !o.saved)
    const add = canSave && available.length ? '<button type="button" class="change" data-save-folder>Save shortcut</button>' : ""
    host.innerHTML = set([
      row({ic:icon("folder"),title:"Folder shortcuts",sub:"Saved folders appear first for this identity. Saving keeps files in place, grants no access and leaves project selections unchanged.",right:add}),
      ...shown.map((o,n)=>{
        const link = sourceURL(o.library,o.folder,id)
        const right = canSave && o.folderKey ? `<button type="button" class="change" data-shortcut="${n}">${o.saved?"Remove shortcut":"Save"}</button>` : ""
        const why = sourceHint(o) || "Identity library"
        return row({ic:icon(o.folder?"folder":"layers"),title:`<a href="${esc(link)}">${esc(o.name)}</a>`,
          sub:esc([why,o.client?"":"Workspace",o.files+" file"+(o.files===1?"":"s"),o.indexed+" indexed"].filter(Boolean).join(" · ")),right})
      }),
      !shown.length && row({title:"No saved or suggested sources yet",sub:"Choose an available workspace folder in the project picker."})
    ])
    applyFilter()
    const save = async o => {
      if (!o || !current()) return
      const buttons = host.querySelectorAll("button")
      buttons.forEach(b=>b.disabled=true)
      try {
        const request = api(endpoint,{method:"POST",ws,body:JSON.stringify(sourceShortcut(id,o))})
        page.sources = {id,request}
        const result = await request
        if (!result.data) throw Error("Refresh the source list and try again.")
        renderList(result.data)
      } catch (e) {
        if (current()) { page.sources = null; toast(e.message) }
        buttons.forEach(b=>b.disabled=false)
      }
    }
    for (const button of host.querySelectorAll("[data-shortcut]")) button.onclick = ()=>save(shown[button.dataset.shortcut])
    const button = host.querySelector("[data-save-folder]")
    if (button) button.onclick = async () => {
      const choices = available.map((o,n)=>({value:String(n),label:o.name,hint:sourceHint(o),driveFolder:o.driveFolder}))
      const key = await pick(button,{...footagePicker(null),multi:false,options:choices,label:"Save a folder shortcut",title:"Save for "+client.name})
      if (key!=null) await save(available[key])
    }
  }
  try {
    // Loading projects and accounts redraws this panel. Share one read across those renders.
    if (page.sources?.id !== id) page.sources = {id,request:api(endpoint+"?client="+encodeURIComponent(id),{ws})}
    const result = await page.sources.request
    renderList(result.data ?? [])
  } catch {
    if (!current()) return
    page.sources = null
    host.innerHTML = set([row({title:"Sources unavailable",right:'<button class="change" type="button">Try again</button>'})])
    host.querySelector("button").onclick=()=>identityFolders(host, client, settings)
  }
}
