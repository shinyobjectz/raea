// Board mode is a view of one workspace. The server owns project mode even after a rename, fork or tag edit.
export const projectKey = (testing) => testing ? "/v1/projects?mode=test&limit=100" : "projects"
export const onProjectBoard = (p, testing = false) => testing ? p.mode === "test" : !p.mode
export const filterProjects = (projects, testing) => projects.filter(p => onProjectBoard(p, testing))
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
export function checkTestApi(page) {
  requireProjectInput(page?.mode === "test" && Array.isArray(page.data) && page.data.every(p => p.mode === "test"), "This workspace cannot start a private test yet.")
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

export function testOption(test, fixed, people) {
  const label = document.createElement("label")
  label.style.cssText = "display:flex;align-items:flex-start;gap:9px;cursor:pointer;font-size:14px;line-height:1.5"
  label.innerHTML = `<input type="checkbox" style="margin:4px 0;accent-color:var(--brand)"><span>Test project
    <small class="sh-h" style="display:block">No client notifications, delivery or publishing. Uploaded source files go to the workspace library.</small></span>`
  const input = label.querySelector("input")
  input.checked = test
  input.disabled = fixed
  const refresh = () => { people.style.display = input.checked ? "none" : "" }
  input.onchange = refresh
  refresh()
  return { el: label, get: () => input.checked }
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
