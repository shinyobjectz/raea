// Saved boards can narrow each association and require several free-form project tags.
const kinds = ["workflows", "clients", "agents"]
const clean = (s) => s.normalize("NFC").trim().replace(/\s+/gu, " ")
const key = (s) => clean(s).toLowerCase()
export function tagOptions(tags) {
  const seen = new Map()
  for (const t of tags) if (key(t) && !seen.has(key(t))) seen.set(key(t), clean(t))
  return [...seen.values()]
}
export function tagDelta(before, after) {
  const diff = (a, b) => a.filter((t) => !b.some((s) => key(t) === key(s)))
  return { add: diff(after, before), remove: diff(before, after) }
}
export const pickedFilters = (t) => kinds.flatMap((k) => (t[k] ?? []).map((id) => `${k}:${id}`))
export function boardFilters(selected, tags) {
  const out = { workflows: [], clients: [], agents: [] }
  for (const value of selected) {
    const i = value.indexOf(":"), kind = value.slice(0, i)
    if (kinds.includes(kind)) out[kind].push(value.slice(i + 1))
  }
  if (tags.length) out.project_tags = tags
  return out
}
export function matcher(tags = {}) {
  const t = { workflows: [], clients: [], agents: [], ...tags }
  const wanted = t.project_tags?.map(key) ?? []
  return (p) =>
    (!t.workflows.length || t.workflows.includes(p.from ?? "")) &&
    (!t.clients.length || t.clients.includes(p.client ?? "")) &&
    (!t.agents.length || t.agents.includes(p.agent)) &&
    wanted.every((tag) => p.tags?.some((s) => key(s) === tag))
}

/** A sheet field shared by the project and the board. A typed name also counts when Save is clicked directly. */
export function tagField(initial, known, filter = false) {
  return { key: "project_tags", type: "custom", make: () => {
    let tags = tagOptions(initial)
    const el = document.createElement("div")
    el.className = "sh-f"
    el.innerHTML = `<label class="sh-l" for="pj-tag"><span>Project tags</span></label>
      <div class="sh-box"><input id="pj-tag" autocomplete="off" list="pj-known" maxlength="80" placeholder="Find or add a tag"></div>
      <datalist id="pj-known"></datalist><small class="sh-h"></small>`
    const input = el.querySelector("input"), box = el.querySelector(".sh-box")
    el.querySelector("small").textContent = filter ? "Show projects with all these tags. New projects on this board get them too." : "Press Enter after each tag. A project can appear on several boards."
    const draw = () => {
      for (const item of box.querySelectorAll(".sh-tag")) item.remove()
      for (const tag of tags) {
        const chip = document.createElement("span")
        chip.className = "sh-tag"
        chip.innerHTML = "<span></span><button type='button'>×</button>"
        chip.firstChild.textContent = tag
        chip.lastChild.setAttribute("aria-label", `Remove ${tag}`)
        chip.lastChild.onclick = () => { tags = tags.filter((t) => t !== tag); draw(); input.focus() }
        input.before(chip)
      }
      const available = tagDelta(tags, tagOptions([...known, ...initial])).add
      el.querySelector("datalist").replaceChildren(...available.map((t) => new Option(t, t)))
      el.dispatchEvent(new Event("input", { bubbles: true }))
    }
    const get = () => tagOptions([...tags, input.value])
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault()
        e.stopPropagation()
        tags = get()
        input.value = ""
        draw()
      }
    }
    draw()
    return { el, get, check: () => null, focus: () => input.focus(), target: () => input }
  } }
}
