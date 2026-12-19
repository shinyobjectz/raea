// The server owns mode. A stale response must never put a private run on the board.
export const onProjectBoard = p => !p.mode
export const filterProjects = projects => projects.filter(onProjectBoard)
export const whyShort = (e) => { const s = String(e || "").replace(/^(Gemini|Claude|Codex|OpenCode)\s*:\s*/i, "").split(/(?<=[.!?])\s/)[0].replace(/\.$/, "").trim(); return s.length > 90 ? `${s.slice(0, 88)}…` : s }
export function startNotice(p, workflow) {
  const test = p.mode === "test"
  if (p.status === "failed") {
    const reason = whyShort(p.error)
    return `${test ? "Private test" : "Project"} saved. Start failed.${reason ? " " + reason : ""}`
  }
  if (!test) return `Added to ${workflow}`
  if (p.status === "queued") return "Private test queued"
  return p.status === "working" ? "Private test started" : "Private test saved"
}
// Form validation stays on the open sheet so a failed submit keeps the draft.
export function requireProjectInput(ok, message) {
  if (!ok) throw new Error(message)
}
export function checkWorkspace(before, now) {
  requireProjectInput(before === now, "Reopen this form in the original workspace.")
}
/** Keep file positions in the source report. Signed link text and display names can change over time. */
export function filesByVersion(reports, names) {
  const versions = []
  for (const [report, r] of reports.entries()) {
    const options = (r.links ?? []).flatMap((url, i) => {
      const id = /^https?:\/\/[^/]+\/f\/[\w-]+\/(file-[0-9a-f]{24})(?:\?|$)/.exec(url)?.[1]
      return id ? [{ value: String(i), label: names[id] || `File ${i + 1}` }] : []
    })
    if (options.length) versions.unshift({ report, at: r.at, step: r.step, options })
  }
  return versions
}

/** Only an authenticated workspace request can open this archive. Stream straight to disk where possible. */
export async function savePrivateZip(project, version, request, save) {
  const name = (project.title.replace(/[^\w .-]+/g, " ").trim().slice(0, 120) || "Videos") + ".zip"
  const handle = await globalThis.showSaveFilePicker?.({ suggestedName: name, types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }] })
  const response = await request(`/v1/projects/${encodeURIComponent(project.id)}?export=${encodeURIComponent(version)}`)
  requireProjectInput(response.status !== 409, "Refresh this review and try again.")
  requireProjectInput(response.ok && response.body && response.headers.get("content-type") === "application/zip", "The archive is unavailable.")
  if (!handle) return save(await response.blob(), name)
  await response.body.pipeTo(await handle.createWritable())
}
