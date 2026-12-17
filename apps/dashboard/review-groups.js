import { partsOf, titlesOf } from "/deliver.js"
import { fileKey } from "/notes.js"

/** an ad, in its versions and sizes (11-23, Shane: "versions aren't stacked, they are replaced, and only variations
 *  like aspect ratios show a stack. versioning is something to go back to"). A name with its sizes (9x16, 1080x1920),
 *  version (v2) and finish (master, final) taken out is its ad. An ad shows its latest version; older ones are picked
 *  from its version menu. A version's sizes are its stack. A master is the same cut as its version at a higher bitrate
 *  (Spirequell's masters matched their v1 frame for frame), so it's that file's master, not a tile of its own.
 *  -> [{ key, name, versions: [{ v, items: [index…] (one per size), master: {index: masterIndex} }] (oldest first),
 *       cur (the version on show), items (cur's), label(index) (its size, when the version has several) }] */
const FINISH = new Set(["master", "final", "hq", "lq", "proxy", "export"])
function variantOf(name) {
  const base = name.replace(/\.[a-z0-9]{2,4}$/i, "")
  const keep = []
  let v = 1, size = "", finish = ""
  for (const w of base.split(/[-_ .]+/)) {
    const lw = w.toLowerCase()
    let m
    if ((m = /^(\d{1,4})x(\d{1,4})$/.exec(lw))) { size = Number(m[1]) <= 32 && Number(m[2]) <= 32 ? `${m[1]}:${m[2]}` : `${m[1]}×${m[2]}`; continue }
    if ((m = /^v(\d{1,3})$/.exec(lw))) { v = Number(m[1]); continue }
    if (FINISH.has(lw)) { finish = lw; continue }
    keep.push(w)
  }
  return { key: keep.join("-").toLowerCase() || base.toLowerCase(), v, finish, size }
}
export function reviewGroups(ds, selection) {
  const by = new Map()
  ds.forEach((d, i) => {
    const x = variantOf(d.name || "")
    if (!by.has(x.key)) by.set(x.key, { key: x.key, vs: new Map() })
    const vs = by.get(x.key).vs
    if (!vs.has(x.v)) vs.set(x.v, new Map())
    const sizes = vs.get(x.v)
    const at = sizes.get(x.size) ?? {}
    if (x.finish) at.master = i
    else at.plain = i
    sizes.set(x.size, at)
  })
  const gs = [...by.values()].map((g) => ({
    key: g.key,
    versions: [...g.vs.entries()].sort((a, b) => a[0] - b[0]).map(([v, sizes]) => {
      // the tallest first (9:16, then 1:1, then 16:9): an ad's main cut leads its stack
      const tall = (sz) => { const m = /^(\d+)[:×](\d+)$/.exec(sz); return m ? Number(m[2]) / Number(m[1]) : 0 }
      const rows = [...sizes.entries()].sort((a, b) => tall(b[0]) - tall(a[0]) || a[0].localeCompare(b[0]))
      const items = rows.map(([, at]) => at.plain ?? at.master)
      const master = Object.fromEntries(rows.filter(([, at]) => at.plain != null && at.master != null).map(([, at]) => [at.plain, at.master]))
      const size = Object.fromEntries(rows.map(([sz, at]) => [at.plain ?? at.master, sz]))
      return { v, items, master, size }
    }),
  }))
  const short = shortNames(gs.map((g) => ({ name: g.key })))
  // named by the convention (client_concept_variant_v#_size, raea check's naming pack): its tags, "Grandma · Hook 2"
  const latest = gs.map((g) => ds[g.versions[g.versions.length - 1].items[0]]?.name || "")
  const tags = titlesOf(latest)
  gs.forEach((g, k) => {
    g.name = selection?.adNames?.get(fileKey(ds[g.versions[g.versions.length - 1].items[0]]?.src ?? "")) ?? (partsOf(latest[k]).tagged ? tags[k] : short[k])
    const want = selection?.vsel?.[g.key]
    g.cur = g.versions.find((x) => x.v === want) ?? g.versions[g.versions.length - 1]
    g.items = g.cur.items
    g.label = (i) => { const ver = g.versions.find((x) => x.items.includes(i)); return ver && ver.items.length > 1 ? ver.size[i] || "" : "" }
    g.latest = g.versions[g.versions.length - 1]
  })
  return gs
}
/** the part of a name that tells it apart: what every deliverable's name shares at its start goes (up to a - or _) */
function shortNames(ds) {
  if (ds.length < 2) return ds.map((d) => d.name)
  let pre = ds[0].name
  for (const d of ds) while (pre && !d.name.startsWith(pre)) pre = pre.slice(0, -1)
  const cut = Math.max(pre.lastIndexOf("-"), pre.lastIndexOf("_"), pre.lastIndexOf(" ")) + 1
  return ds.map((d) => d.name.slice(cut) || d.name)
}
