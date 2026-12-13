// A list drawn by key. The pages drew a list by writing all of it again (innerHTML), so one new card, a count that
// moved or a file that finished loading rebuilt every card: its pictures loaded again, a video under the pointer lost
// its place, the scroll jumped (11-30, Shane: "it keeps loading unloading"). Here each child has a key and its markup;
// a child whose markup is what it was is left exactly as it is, one that changed is replaced alone, and the order is
// mended by moving, not by drawing.
//   keyed(parent, [{ key, html }])  -> how many children were made or replaced (0: nothing was touched)
// Each html is one element. A child the list no longer has is removed.
const make = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild }
export function keyed(parent, items) {
  const have = new Map()
  for (const el of [...parent.children]) {
    const k = el.dataset.key
    if (k != null && !have.has(k)) have.set(k, el)
    else el.remove()
  }
  let changed = 0, prev = null
  const used = new Set()
  for (const it of items) {
    if (used.has(it.key)) continue
    used.add(it.key)
    let el = have.get(it.key)
    if (!el || el.__html !== it.html) {
      const n = make(it.html)
      if (!n) continue
      n.dataset.key = it.key
      n.__html = it.html
      if (el) el.replaceWith(n)
      el = n
      changed++
    }
    const at = prev ? prev.nextElementSibling : parent.firstElementChild
    if (el !== at) parent.insertBefore(el, at)
    prev = el
  }
  for (const [k, el] of have) if (!used.has(k)) el.remove()
  return changed
}
/** write an element's markup only when it isn't what's there (so nothing in it loads or scrolls again) */
export function setHtml(el, html) {
  if (!el || el.__html === html) return false
  el.innerHTML = html
  el.__html = html
  return true
}
