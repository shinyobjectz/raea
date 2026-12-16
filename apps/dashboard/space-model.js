import { matcher } from "./project-tags.js"

export function inSpace(space, list) {
  const matches = matcher(space.tags)
  return list.filter(p => !p.mode && !cleared(p) &&
    (matches(p) || space.include.includes(p.id) && (!p.client || space.tags.clients.includes(p.client))))
}
export const cleared = p => !!p.cleared && p.cleared.status === p.status
export const projectRef = (id, list) => list.find(p => p.id === id)
export function formRoute(b, client) {
  if (client && b.client && b.client !== client) throw Error("The workflow belongs to a different client.")
  return client && !b.client
    ? {path:"/v1/projects", fields:{client, workflow:b.id, from:"dashboard"}}
    : {path:`/v1/triggers/${b.id}/fire`,fields:{}}
}

export function timeline(projects, events, turns) {
  const linked = new Map(projects.map(p => [p.id,p]))
  const seen = new Set(), shown = new Set(), rows = []
  for (const event of events) {
    const project = linked.get(event.project)
    if (!project || event.hidden || seen.has(event.id)) continue
    seen.add(event.id)
    shown.add(project.id)
    rows.push({at:event.at, project, event})
  }
  for (const project of projects) if (!shown.has(project.id)) rows.push({at:project.updated_at, project})
  for (const turn of turns) rows.push({at:turn.at || turn.created_at || Date.now(), turn})
  return rows.sort((a,b) => a.at - b.at)
}

export function sections(files, board) {
  const left = new Set(files.map((_,i) => i)), groups = []
  for (const row of board?.groups ?? []) {
    const indices = row.files.filter(i => left.delete(i))
    if (indices.length) groups.push({title:row.title,files:indices})
  }
  if (left.size) groups.push({title:groups.length ? "More results" : "", files:[...left]})
  return groups
}

export const unreadHere = (projects, waiting) => waiting.some(e =>
  !e.hidden && !e.seen && projects.some(p => p.id === e.project))

// Suggest a specific form only when the person names it. The message is still theirs to send.
export function suggestedForm(forms, draft) {
  const text = draft.trim().toLowerCase()
  const found = forms.filter(w => w.name && text.includes(w.name.toLowerCase()))
  return found.length === 1 ? found[0] : null
}
