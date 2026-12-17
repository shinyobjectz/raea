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
export function requestedCut(files, target, key) {
  return target ? files.findIndex(f=>key(f.src)===key(target)) : -1
}
export function galleryFirst(s) {
  return s.ctx.guest && s.p.status==="needs_you" && !!s.files?.length && !s.autoCanvas && !s.ctx.open
}
