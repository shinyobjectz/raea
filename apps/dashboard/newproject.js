// New project (Shane, 11-23: "even filling out a new project form should feel interesting"): one step on the sheet.
// What it's about is typed straight in, big, with no box around it; then its brief (dropped, uploaded, or found in the
// library or a connected app as it's typed: brief.js); then any question it needs answered; then the optional ones as
// one quiet row of tokens (tokens.js). The head says which workflow it's on, with its agent.
// A project is always on a workflow (11-25, Shane: "i cant start a project without a workflow or board"): it's that
// workflow's form (POST /v1/triggers/:id/fire { values, attachments }), the same form a client fills in at its link,
// and it can't be sent until what the workflow requires is answered (the API refuses it too). It starts on the answers
// as given. A refusal keeps everything typed on the sheet, with why, to try again. Every workspace has a workflow (the
// API makes "Projects" when there's none).
//   newProject({ prefill })   picks the workflow (or Ideate), then asks its questions
//   projectOn(b, prefill)     the same, on one workflow (boards.js fillIn)
// Each resolves the project, or null.
import { sourceDraft, folderLink, projectFields, briefText, briefValues } from "/source-draft.js"
import { formRoute } from "/space-model.js"
import { flow, step, choose, field, release } from "/sheet.js"
import { toast, icon } from "/ui.js"
import { api, esc, state, visit } from "/app.js"
import { checkWorkspace, requireProjectInput, startNotice } from "/project-mode.js"
import * as B from "/boards.js"
import * as F from "/flow.js"
import { briefField } from "/brief.js"
import { tokens } from "/tokens.js"
import { partyRow } from "/whopick.js"

const IDEATE = "__ideate"
/** the general agent in Chat, told it's a project to start: it asks what it needs, picks the workflow and starts it
 *  (12-02, Shane: "make it so chat is also a way to start a project") */
const CHAT = "__chat"
const CHAT_ASK = "Start a new project with me. Ask me what it's for, pick the workflow it belongs on, write the brief with me, start it, and then stay with it: "

/** where its uploads and synced folders go: the libraries, and the workflow's client's first one by default (else Main) */
async function keepFor(client, workflow) {
  const catalog=(await api("/v1/libraries")).data ?? []
  const ls=catalog.filter(l=>client ? l.client===client : !l.client)
  const library = (client && ls.find((l) => l.client === client)?.id) || ls.find((l) => l.id === "lb-main")?.id || ls[0]?.id || null
  // the main library's Briefs and Decks folders (library.ts MAIN_FOLDERS): where a session's brief and deck are filed.
  // One renamed or deleted isn't there to file into, and the file goes in the library's top
  const top = library === "lb-main" ? await api("/v1/folders?library=lb-main").then((j) => (j.data ?? []).filter((f) => !f.parent), () => []) : []
  const named = (n) => top.find((f) => f.name.toLowerCase() === n)?.id ?? null
  return { client, workflow, catalog, libraries: ls.map((l) => ({ id: l.id, name: l.name })), library, folders: { brief: named("briefs"), deck: named("decks") } }
}
/** each folder picked to sync becomes a sync into the library and runs now (one already there just runs); each sync's
 *  place, for the project's footage */
async function syncInto(library, syncs) {
  const out = []
  if (!library) return out
  for (const s of syncs ?? []) {
    try {
      const L = await api(`/v1/libraries/${library}/sources`, { method: "POST", body: JSON.stringify({ ...s, direction: "in" }) })
        .catch((e) => (/already/.test(e.message) ? api(`/v1/libraries/${library}`) : Promise.reject(e)))
      const src = (L.sources ?? []).find((x) => x.app === s.app && (s.ref && x.ref ? x.ref === s.ref : x.path.toLowerCase() === s.path.toLowerCase()))
      if (src) { out.push({ library, source: src.id }); api(`/v1/libraries/${library}/syncs/${src.id}/run`, { method: "POST" }).catch(() => {}) }
    } catch (e) { toast(`Couldn't sync ${s.path}: ${e.message}`) }
  }
  return out
}
const syncsOf = (d) => (d?.syncs ?? []).filter((y) => y.on).map((y) => y.place)

export function newProject({ prefill = "", tags } = {}) {
  return flow(async () => {
    const { boards } = await B.load()
    // Ideate is always offered, first (Shane, 11-24): an ideation session, placed by its agent
    const b = await pickBoard(boards)
    if (!b) return null
    if (b === CHAT) return visit(`#/chats/new?ask=${encodeURIComponent(CHAT_ASK + (prefill ? `${prefill} ` : ""))}`)
    return b === IDEATE ? ideate(prefill, tags) : projectOn(b, prefill, { tags })
  })
}

/** the workflows a project can start on: forms that aren't paused */
const startable = (boards) => boards.filter((b) => b.kind === "form" && !b.paused)

/** Ideate, or which workflow it's for (each asks for what its projects need) */
function pickBoard(boards) {
  const on = startable(boards)
  return choose({
    title: "New project", size: "wide",
    // Ideate is the free-form way in; each workflow is its own form (11-25, Shane: "it's the workflows, as that's what
    // defines the form you'd open next ... where Ideate would be more free form")
    options: [
      { value: IDEATE, label: "Ideate", icon: icon("ideate", 18), hint: "Free form: talk or type what you want, and it shapes the brief" },
      { value: CHAT, label: "Chat", icon: icon("chat", 18), hint: "Tell the agent what you want: it picks the workflow, starts the project and stays with it" },
      ...(on.length ? [{ heading: "Or start from a workflow's form" }] : []),
      ...on.map((b) => ({ value: b.id, label: b.name, icon: B.boardIcon(b, 18), hint: [b.fields.length ? `Asks ${b.fields.length} question${b.fields.length === 1 ? "" : "s"}` : "No questions", b.agentName && `${b.agentName} works it`].filter(Boolean).join(" · ") })),
    ],
  }).then((id) => (id === IDEATE || id === CHAT ? id : on.find((b) => b.id === id) ?? null))
}

/** which workflow an Ideate session placed nowhere goes on: the only one, else the person picks */
async function pickWorkflow() {
  const on = startable((await B.load(true)).boards)
  if (on.length <= 1) return on[0] ?? null
  const id = await choose({ title: "Which workflow is it for?", size: "wide", options: on.map((b) => ({ value: b.id, label: b.name, icon: B.boardIcon(b, 18), hint: b.agentName })) })
  return on.find((b) => b.id === id) ?? null
}

/** a project on a workflow: its lead question big, then its brief (its File or Document question, or one of its own
 *  when it has none), then the questions it needs, then the optional ones as tokens */
export function projectOn(b, prefill = "", { form = false, campaign = null, tags, client = null, draft = null, handoff = null } = {}) {
  // Ideate on: New project is an ideation session, the brief talked through on a page of its own; the form is for when there's no voice here
  const ws = state.ws
  if (b.voice && !form) return voiceFirst(b, prefill, tags)
  return flow(async () => {
    const sources = F.sourcesOf(b)
    const keep = await keepFor(client || b.client, b.id)
    checkWorkspace(ws,state.ws)
    if (campaign) {
      if (!keep.libraries.some((l) => l.id === campaign.library)) { toast("The campaign’s library is unavailable"); return null }
      keep.library = campaign.library
      keep.folders = {}
    }
    const { named, doc, lead, rest } = projectFields(b)
    const needed = rest.filter((f) => f.required), quiet = rest.filter((f) => !f.required)
    const v = await step({
      title: "New project", label: `New project on ${b.name}`, ok: "Start project", size: "wide",
      kicker: `${B.boardIcon(b, 14)}<b>${esc(b.name)}</b>`,
      build(body, ctx) {
        style()
        const p = ctx.prior?.draft ?? draft?.answers ?? {}
        const xs = [] // [question, field]
        const name = named && field({ type: "title", label: "Project name", placeholder: "Project name", required: true, max: 120,
          value: p.__title ?? (campaign || draft?.answers ? prefill : "") })
        if (name) {
          name.el.classList.add("lead")
          body.append(top(name.el))
        } else if (lead) {
          const x = field({ type: "title", multiline: true, label: lead.label, placeholder: lead.label, value: p[lead.key] ?? prefill, required: !!lead.required })
          x.el.classList.add("lead")
          xs.push([lead, x])
          body.append(top(x.el))
        }
        const text = draft?.text ?? (named ? briefText(b, prefill) : lead ? "" : prefill)
        const brief = briefField({
          label: named ? "Brief" : doc?.label ?? "Brief", required: !!doc?.required, hint: named ? "" : doc?.hint ?? "",
          write: doc?.type !== "file", value: p.__brief ?? campaign ?? { ...(draft ?? sourceDraft(prefill)), text },
          keep, touch:ctx.touch, canConnect: () => ws === state.ws,
        })
        if (doc) xs.push([doc, brief])
        body.append(brief.el)
        // a needed question starts empty (nothing is picked for you); the rest wait in the tokens
        for (const f of needed) {
          const x = field({ ...B.toUi(f, sources[f.key]), hint: f.hint || "", value: p[f.key] ?? (f.type === "choice" ? "" : undefined) })
          xs.push([f, x])
          body.append(x.el)
        }
        const tk = quiet.length ? tokens(quiet.map((f) => ({ ...B.toUi(f, sources[f.key]), kind: f.type ?? "text" })), p) : null
        if (tk) body.append(tk.el)
        // who signs it off (the workflow's, else You) and who is in the loop (apps/dashboard/docs/home.feature HM3)
        const who = partyRow({ assignee: p.__who?.assignee ?? b.assignee, loop: p.__who?.loop ?? b.loop })
        body.append(who.el)
        const now = () => {
          const values = {}
          const title = name ? name.get() : undefined
          const g = brief.get()
          for (const [f, x] of xs) if (f !== doc) values[f.key] = x.get()
          Object.assign(values, tk?.get() ?? {})
          // a workflow with no Document question still takes a brief pasted as text: a value by a name it has no
          // question for goes to the agent with the project ("Sent with it", intake.ts rest)
          Object.assign(values,briefValues(doc,g))
          return { title, values, who: who.get(), attachments: g.links.filter(l=>!keep.client || (!folderLink(l.url) && (!l.saved || g.footage.some(p=>p.picks?.some(i=>i.item===l.saved))))).map(({name,url})=>({name,url})), library: g.library, syncs: g.syncs, footage: g.footage ?? [], draft: { ...values, __title: title, __brief: brief.draft(), __who: who.get() } }
        }
        return {
          footer: brief.footer,
          value() {
            const bad = [...(name ? [name] : []), ...xs.map(([, x]) => x), ...(doc ? [] : [brief])].filter((x) => x.check())
            if (bad.length) { bad[0].focus(); return undefined }
            return now()
          },
          draft: () => now(),
          focus: () => name ? name.target() : xs[0]?.[1].target?.() ?? null,
          dispose: () => { brief.dispose(); tk?.dispose() },
        }
      },
      submit: handoff ? undefined : submit,
    })
    if (!handoff || !v) return v
    // Local validation has passed. Leave the Space usable while the server starts the run.
    release()
    return handoff(v, () => submit(v))
    async function submit(v) {
      // a File or Document question is answered by its attachments; only what was written for it goes in its value
      const values = Object.fromEntries(Object.entries(v.values).filter(([, x]) => x !== "" && x != null && !(Array.isArray(x) && !x.length)))
      // a folder synced now is part of its footage: the sync is made first, so the project is pointed at its folder
      checkWorkspace(ws, state.ws)
      const synced = await syncInto(v.library, v.syncs)
      checkWorkspace(ws, state.ws)
      const footage = [...v.footage, ...synced]
      const route = formRoute(b, client)
      const p = await api(route.path, { method: "POST", body: JSON.stringify({ ...route.fields, values, tags, title: v.title, ...(campaign ? { plan: campaign.id } : {}), ...(v.who.assignee ? { assignee: v.who.assignee } : {}), ...(v.who.loop.length ? { loop: v.who.loop } : {}), ...(v.attachments.length ? { attachments: v.attachments } : {}), ...(footage.length ? { footage } : {}) }) })
      if (ws !== state.ws) return null
      toast(startNotice(p, b.name))
      if (p.mode) return null
      if (!tags?.length && B.current() !== "all") B.setCurrent(b.id)
      return p
    }
  })
}

/** Ideate, from the + or New project: an ideation session on no workflow (voicebox.js), whose agent decides where it
 *  goes (Shane, 11-24: "have the agent assume what project to put it in, maybe create a workflow, or create a board for
 *  it if needed"). Each one starts fresh; a past one comes back from the composer's Past sessions. */
export async function ideate(prefill = "", tags) {
  const vb = await import("/voicebox.js")
  const keep = await keepFor(null)
  release()
  return startFrom(vb, await vb.openVoicebox({ board: null, prefill, keep, resolveWorkflow }), tags)
}

/** a workflow's form, as the composer takes it, by its id */
const resolveWorkflow = async (id) => (await B.load(true)).boards.find((b) => b.id === id && b.kind === "form") ?? null

/** what a session submitted, started: on the workflow it was on, or where its agent placed it (an existing workflow, or
 *  a new one made now with Ideate on, worked by the agent new workflows get, with a new board showing it when it asked
 *  for one); placed nowhere, on the workflow picked then (there's no project without one). The brief goes in as its brief, brief.ts / script.ts
 *  attached, and the session is marked as having started it. */
/** a session tagged with a project and placed on no workflow starts a project from that one (POST …/fork): the same
 *  agent, client, skill and files, with what it was given and delivered, and this brief as what to make now. A project
 *  still working can't be forked: null, and the brief starts on its own, naming it */
async function follow(r) {
  const files = r.attachments.length ? `\n\nAttached:\n${r.attachments.map((a) => `- ${a.name}: ${a.url}`).join("\n")}` : ""
  return api(`/v1/projects/${r.project.id}/fork`, { method: "POST", body: JSON.stringify({ ...(r.title ? { title: r.title } : {}), note: `${r.markdown}${files}`.slice(0, 4000) }) }).catch(() => null)
}

async function startFrom(vb, r, tags, space) {
  if (!r) return null
  const pl = r.placement
  let p, where = "To do", on = null
  try {
    let wf = r.workflow ? { id: r.workflow, name: r.workflowName ?? "its workflow", fields: null } : pl?.workflow ? await resolveWorkflow(pl.workflow) : null
    // placed nowhere but tagged with a project: it follows that project (a fork), when it can be forked
    if (!space && !wf && !pl?.newWorkflow && r.project && (p = await follow(r))) {
      where = `To do, following “${r.project.name}”`
    } else {
      // placed nowhere: a project is always on a workflow, so it goes on one picked now
      if (!wf && !pl?.newWorkflow) {
        const w = await pickWorkflow()
        if (!w) throw new Error("there's no workflow to start it on")
        wf = { id: w.id, name: w.name, fields: w.fields }
      }
      if (!wf && pl?.newWorkflow) {
        const { agents } = await B.load(true)
        const ag = agents.find((a) => !a.primary) ?? agents[0]
        if (!ag) throw new Error("there's no agent to work it")
        const t = await api(`/v1/agents/${ag.id}/triggers`, { method: "POST", body: JSON.stringify({ kind: "form", name: pl.newWorkflow, voice: true, ...(pl.client ? { client: pl.client } : {}) }) })
        wf = { id: t.id, name: t.name, fields: t.input ?? t.brief ?? [] }
      }
      if (!r.workflow && pl?.newBoard) await api("/v1/boards", { method: "POST", body: JSON.stringify({ name: pl.newBoard, tags: { workflows: [wf.id], clients: [], agents: [] }, workflow: wf.id }) }).catch((e) => toast(`Couldn't make the board: ${e.message}`))
      // on its own workflow, or placed on this one before Submit: the answers it took are this workflow's
      let values = { ...r.values }
      if (!r.workflow && r.placedOn !== wf.id) {
        values = {}
        // a project it names but couldn't follow (still working) is named in the brief
        values[vb.briefKey(wf.fields ?? []) ?? "brief"] = r.project ? `For the project "${r.project.name}" (${r.project.id}).\n\n${r.markdown}` : r.markdown
      }
      const draft=sourceDraft([r.markdown,...Object.values(values).filter(v=>typeof v==="string")].join("\n"),space?.draft?.files,[...r.attachments,...(space?.draft?.links??[])])
      if(space || draft.links.some(a=>folderLink(a.url))){
        const chosen=await resolveWorkflow(wf.id)
        requireProjectInput(chosen,"Open the saved session and choose the workflow again.")
        const { doc } = projectFields(chosen)
        const text=doc && typeof values[doc.key]==="string"?values[doc.key]:r.markdown
        const made=await projectOn(chosen,r.title||"",{form:true,tags,client:space?.client,draft:{...draft,answers:values,text}})
        if(made)r.clear(made.id)
        return made
      }
      p = await api(`/v1/triggers/${wf.id}/fire`, { method: "POST", body: JSON.stringify({ values, tags, ...(r.attachments.length ? { attachments: r.attachments } : {}) }) })
      where = wf.name
      on = wf.id
    }
  } catch (e) {
    toast(`Couldn't start it: ${e.message}. The session is saved under Past sessions`)
    return null
  }
  // who signs it off for the client (the agent's sign_off): the project's assignee, sent its review link at each check
  let to = ""
  if (r.signoff?.email && p?.id) {
    to = await api(`/v1/projects/${p.id}`, { method: "PATCH", body: JSON.stringify({ assignee: { via: "email", id: r.signoff.email, ...(r.signoff.name ? { name: r.signoff.name } : {}) } }) })
      .then(() => `; ${r.signoff.name ?? r.signoff.email} signs it off`, (e) => `; couldn't set who signs it off (${e.message})`)
  }
  r.clear(p?.id)
  toast(`Added to ${where}${to}`)
  if (on && r.workflow && B.current() !== "all") B.setCurrent(on)
  return p
}

/** an ideation session on a workflow (voicebox.js): any sheet goes, the composer takes the page, and what it submits starts the project */
export async function voiceFirst(b, prefill, tags, space) {
  const vb = await import("/voicebox.js")
  const on = vb.rehearsing() || (await api("/v1/voicebox").then((j) => !!j.available).catch(() => false))
  if (!on) return projectOn(b, prefill, { form: true, tags, ...space })
  const keep = await keepFor(space?.client || b.client, b.id)
  release()
  return startFrom(vb, await vb.openVoicebox({ board: b, prefill, keep, resolveWorkflow }), tags, space)
}

/** the headline: what's typed big */
function top(...els) {
  const d = document.createElement("div")
  d.className = "np-top"
  d.append(...els)
  return d
}

let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="np-css">
.np-top { display: flex; flex-direction: column; gap: 10px; padding: 4px 0 2px; }
.np-top .sh-f.need .sh-hero { font: 450 17px/1.5 var(--sans); letter-spacing: -.008em; color: var(--ink-2, #44434a); }
.np-top .sh-f.need .sh-hero::placeholder { color: #b4b3b8; }
.np-top .sh-f.lead .sh-hero { font: 600 24px/1.3 var(--sans); letter-spacing: -.02em; }
</style>`)
}
