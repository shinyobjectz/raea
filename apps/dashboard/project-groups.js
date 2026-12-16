// Presentation only. A disclosure never changes ids, stages, membership, or the scope of a decision.
// Inputs stay in this call. Only ids and counts go to the page.
function group(list, keyOf, expanded) {
  const groups = new Map()
  for (const item of list) {
    const key = keyOf(item)
    if (key == null) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  const folds = new Map(), inside = new Set()
  for (const [key, [head, ...rest]] of groups) {
    if (!rest.length) continue
    const open = expanded.has(head.id)
    folds.set(head.id, { open, count: rest.length, related: key[0] === "r" })
    if (!open) for (const p of rest) inside.add(p.id)
  }
  return { visible: list.filter(p => !inside.has(p.id)), folds }
}

// Deliberately delimited series are navigational groups, never inferred versions.
// Do not use bare titles, common tags, or a client alone as identity.
function series(p, scope) {
  const name = p.title?.split(" · ")
  return name?.length > 1 && name[0].trim() && p.agent
    ? "r" + JSON.stringify([...scope, p.agent, name[0].trim()]) : null
}

const groupedUpload = p => p.waiting?.decides === "ack" || (p.mode === "test" && p.private_review) || !p.waiting

export function projectGroups(list, expanded, searching = false) {
  if (searching) return group(list, () => null, expanded)
  const byId = new Map(list.map(p => [p.id, p]))
  const roots = new Map()
  for (const p of list) {
    let root = p
    const path = new Set([p.id])
    while (byId.has(root.from)) {
      const parent = byId.get(root.from)
      if (path.has(parent.id) || parent.mode !== p.mode || parent.client !== p.client) break
      root = parent
      path.add(root.id)
    }
    if (root !== p) for (const id of path) roots.set(id, root.id)
  }
  return group(list, p => {
    if (["working", "queued", "failed", "needs_info"].includes(p.status)) return null
    const scope = [p.mode, p.client, p.status, p.waiting?.step, p.waiting?.on ?? p.assignee, p.waiting?.decides, p.waiting?.intent, p.private_review]
    if (roots.has(p.id)) return "f" + JSON.stringify([...scope, roots.get(p.id)])
    scope.push(p.from)
    // An outside upload often has an empty or boilerplate brief. Group these only as a named series.
    if (p.from === "outside") return groupedUpload(p) ? series(p, scope) : null
    // An identical workflow submission can come through either the form or an agent.
    if (p.from && p.agent && p.input?.trim() && !p.attachments?.length) {
      return "b" + JSON.stringify([...scope, p.agent, p.skill, p.input, p.expected, p.links, p.matrix, p.tags])
    }
    return null
  }, expanded)
}

export const informational = e => e.kind === "check" && e.intent === "fyi"
export function inboxGroups(entries, expanded, day, searching = false) {
  const attention = [], working = [], updates = [], rest = []
  for (const e of entries) {
    if (e.band === "working") working.push(e)
    else if (e.band !== "waiting") rest.push(e)
    else if (informational(e)) updates.push(e)
    else attention.push(e)
  }
  // Keep all decisions, failures, active runs, and conversations visible. Historical groups stay on their day.
  const result = group([...attention, ...working, ...updates, ...rest], e => {
    if (searching || e.hidden || !e.project || e.comments?.count) return null
    if (e.band === "waiting" && informational(e)) return series(e, [e.band, e.client, e.step])
    if (e.band === "feed" && !e.open && e.kind === "delivered") return series(e, [e.band, e.client, day(e.at)])
    return null
  }, expanded)
  return { ...result, attention: attention.length, updates: updates.length }
}

export function groupLabel(fold, related = "related project") {
  const item = fold.related ? related : "other attempt"
  return (fold.open ? "Hide " : "Show ") + fold.count + " " + item + (fold.count === 1 ? "" : "s")
}

// Board activity already arrives in reverse chronological order. Keep the original row
// and its report link intact when opening the rest of a project's activity.
export function activityGroups(rows, expanded, projects = []) {
  const keys = new Map(projects.map(p => [p.id, p.from === "outside" && p.waiting && groupedUpload(p)
    ? series(p, [p.mode, p.client, p.status, p.waiting.step, p.waiting.on]) : null]))
  const key = row => keys.get(row.p) ?? row.p
  const counts = new Map()
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
  const seen = new Map()
  return rows.flatMap(row => {
    const id = key(row), n = counts.get(id) - 1
    if (seen.has(id)) return expanded.has(seen.get(id)) ? [row] : []
    seen.set(id, row.p)
    const open = expanded.has(row.p)
    return n ? [{ ...row, more: { open, label: (open ? "Hide " : "Show ") + n + " earlier update" + (n === 1 ? "" : "s") } }] : [row]
  })
}

// A path in a worker's output folder is not a browser URL. Keep the review link and file
// count available without treating that path as a preview or enabling inline approval.
export const previewable = url => /^(?:https?:\/\/|\/(?!\/)|blob:)/i.test(url ?? "")
