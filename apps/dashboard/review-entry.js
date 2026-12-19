// Match positions in the shared report to the visible versions. A document before a video
// counts as a position, and signed links can change while the review is open.
export function sections(files, board, index = n=>n) {
  const left = new Set(files.map((_,i) => i)), groups = []
  for (const row of board?.groups ?? []) {
    const indices = (row.files || []).map(index).filter(i => left.delete(i))
    if (indices.length) groups.push({title:row.title,files:indices})
  }
  if (left.size) groups.push({title:groups.length ? "More results" : "", files:[...left]})
  return groups
}
export function reviewSections(report,files,stacks,key) {
  const order = new Map()
  stacks.forEach((g,i)=>g.versions.forEach(v=>{
    for (const n of [...v.items,...Object.values(v.master)]) order.set(key(files[n].src),i)
  }))
  return sections(stacks,report?.board,n=>{
    const url=report?.links?.[n]
    return url ? order.get(key(url)) : undefined
  })
}
export function requestedCut(files, target, key, aliases) {
  if (!target) return -1
  const id = key(target)
  return files.findIndex(f => key(f.src) === (aliases?.get(id) ?? id))
}
export function galleryFirst(s) {
  return s.ctx.guest && s.p.status==="needs_you" && !!s.files?.length && !s.autoCanvas && !s.ctx.open
}

/** a project review follows its container. Small embedded docks always use review.css's narrow rules (its
 *  max-width media blocks) copied once under .rv-docked, so the two never drift apart */
let docked = false
export function dockStyles() {
  if (docked) return
  const sheet = [...document.styleSheets].find((s) => /\/review\.css(\?|$)/.test(s.href ?? ""))
  let rules
  try { rules = sheet?.cssRules } catch { return }
  if (!rules) return
  docked = true
  const out = []
  const under = (sel) => sel.split(",").map((x) => x.trim()).filter(Boolean).flatMap((x) => [`.rv-docked ${x}`, ...(/^[.[:#]/.test(x) ? [`.rv-docked${x}`] : [])]).join(", ")
  for (const m of rules) {
    if (!(m instanceof CSSMediaRule) || !/max-width:\s*(900|760)px/.test(m.conditionText ?? m.media?.mediaText ?? "")) continue
    for (const x of m.cssRules) if (x instanceof CSSStyleRule) out.push(`${under(x.selectorText)} { ${x.style.cssText} }`)
  }
  const el = document.createElement("style")
  el.dataset.rvDocked = ""
  // the panel has its own close: no Back, no crumb to the page it isn't over
  el.textContent = `${out.join("\n").replaceAll(".rv-docked", ".rv-compact")}\n@container review (max-width:719px) { ${out.join("\n")} }
.rv.rv-docked { position: absolute; inset: 0; z-index: 1; }
.rv-docked .rv-back, .rv-docked #rv-crumb-from, .rv-docked #rv-crumb-from + .rv-sep { display: none; }
.rv-docked .rv-top { padding-left: 14px; }
/* the canvas takes the stage's place, not the whole column: the thread, its comments and the decisions stay under it */
.rv.rv-docked .rv-main:has(> .rv-canvas) { position: relative; }
.rv.rv-docked .rv-canvas { position: absolute; inset: 0 12px auto; height: min(64vh, 620px); border-radius: 14px; }`
  document.head.append(el)
}
