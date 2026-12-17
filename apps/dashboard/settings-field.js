import { toast } from "/ui.js"

/** a word or two changed where it's shown: Enter keeps it (Cmd+Enter in a paragraph), Esc puts it back, leaving keeps it */
export function editField(load, el, { value, multiline = false, placeholder = "", save }) {
  if (el.querySelector("input, textarea")) return
  const f = document.createElement(multiline ? "textarea" : "input")
  f.className = "inl-field" + (multiline ? " multi" : "")
  f.value = value ?? ""
  f.placeholder = placeholder
  if (multiline) f.rows = Math.min(8, Math.max(3, (value ?? "").split("\n").length + 1))
  const was = el.innerHTML
  el.replaceChildren(f)
  f.focus()
  f.select?.()
  let done = false
  const finish = async (keep) => {
    if (done) return
    done = true
    const v = f.value.trim()
    if (!keep || v === (value ?? "").trim()) { el.innerHTML = was; return }
    f.disabled = true
    try { await save(v); await load() } catch (e) { toast(`Couldn't: ${e.message}`); el.innerHTML = was }
  }
  f.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); finish(false) }
    else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(true) }
  }
  f.onblur = () => finish(true)
  f.onclick = (e) => e.stopPropagation()
}
