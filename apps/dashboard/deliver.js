// What a project is delivering, as one model every view reads (11-28, Shane: "make it CRYSTAL CLEAR how and what is
// being delivered to review, deductively and latest first, not showing a bunch of revision rounds and weird groupings
// and text boxes"; "when I click in from a feed item or a project card, what am I seeing").
//
// A project is seen at three levels, the same at every status:
//   the project   what's asked and what's needed from you (the side: its one action, Approve / Send edits / Reopen)
//   all its ads   the round being delivered now, latest first: concepts, each a row of its ads (the canvas)
//   one ad        played, with its versions and sizes inside it, never beside it (the player)
// It opens at the widest level that has something to see: nothing made yet, the work (or the plan to approve); one ad,
// that ad; two or more, all of them. A status changes the side's action, never the levels.
//
// An ad is a file's name without its version, size and finish (filetags.js partsOf; files are named
// client_concept_variant_v#_size, raea check's naming pack): every version and size of it is one ad, its cover the
// newest version in the round's first size. A concept is the agent's group (board.ts) when it gave groups, else the
// part of the names its ads share. An earlier round's file that is one of this round's ads is an earlier version inside
// that ad. Rounds are numbered "Round 1", "Round 2" ... by the stops that showed pictures, and the canvas shows one at a
// time, picked from a menu over it (11-30, Shane: "Rounds ... a dropdown in the nav of the canvas not another group, and
// 'Round n' the format for managing revision rounds"); an earlier round's own ads are seen by picking it.
// A contact sheet (name.sheet.jpg, or "_sheet") is a finish of its ad, never an ad of its own, and a video of an ad is
// its cover before any still of it.
//
//   deliveryOf({ rounds: [{ step, files: [{ src, name, kind }], board? }], delivered?: [{ src, name, kind }], pick? })
//     pick   the round to show: its number, or "delivered"; none, the newest (what it delivered, once it has)
//     -> { head: { ads, sizes, round, label, step, rounds: [{ key, label, step }] }, concepts: [{ title, ads }], earlier: [],
//          files, src }   (src: what it was made from, so a round picked from head.rounds is deliveryOf({ ...src, pick }))
//   ad: { key, title, cover, files, versions, sizes }   file: { src, name, kind, size, v, ad, i }  (i: its index in files)

// a name's parts: its words (its tags), version, size (9:16, or 1080×1920) and finish; `tagged` when it's named by the
// convention (underscores). mewlington_grandma_hook2_v2_9x16.mp4 is grandma, hook2 (after its client), v2, 9:16
const FINISH = new Set(["master", "final", "hq", "lq", "proxy", "export", "sheet", "contact", "contactsheet", "thumb", "poster"])
export const kindByName = (n) => (/\.(mp4|mov|webm|m4v)$/i.test(n) ? "video" : /\.(png|jpe?g|webp|gif|avif)$/i.test(n) ? "image" : /\.html?$/i.test(n) ? "playable" : "file")
export function partsOf(name) {
  const base = String(name || "").replace(/\.[a-z0-9]{2,4}$/i, "")
  const words = []
  let v = 0, size = "", finish = ""
  for (const w of base.split(/[-_ .]+/).filter(Boolean)) {
    const lw = w.toLowerCase()
    let m
    if ((m = /^(\d{1,4})x(\d{1,4})$/.exec(lw))) { size = Number(m[1]) <= 32 && Number(m[2]) <= 32 ? `${m[1]}:${m[2]}` : `${m[1]}×${m[2]}`; continue }
    if ((m = /^v(\d{1,3})$/.exec(lw))) { v = Number(m[1]); continue }
    if (FINISH.has(lw)) { finish = lw; continue }
    words.push(w)
  }
  return { words, v, size, finish, tagged: base.includes("_") }
}

// what an ad can be: a video, a still, or a playable ad (an .html page `raea playable` made, played in a phone)
const PICTURE = new Set(["video", "image", "playable"])
/** a playable's network packages (NAME-applovin.html, NAME-google.zip …) are a finish of it, folded under it as its
 *  packages, never ads of their own (12-02: a stop that showed a playable and its five packages drew no canvas at all) */
const NET = /^(.*)-(applovin|unity|google|meta|facebook|moloco|mintegral|tiktok|liftoff|ironsource|vungle|snapchat)\.(html?|zip)$/i
function foldPackages(fs) {
  const stem = (n) => String(n || "").replace(/(-preview)?\.html?$/i, "")
  const out = fs.map((f) => ({ ...f }))
  const plays = out.filter((f) => f.kind === "playable" && !NET.test(f.name || ""))
  if (!plays.length) return out
  return out.filter((f) => {
    const m = NET.exec(f.name || "")
    const to = m && plays.find((p) => stem(p.name) === m[1])
    if (to) (to.packages ??= []).push({ src: f.src, name: f.name, network: m[2].toLowerCase() })
    return !to
  })
}
// a word with a letter or number after it, as people say them: "hooka" is Hook A, "angle1" is Angle 1
const SERIES = /^(hook|alt|angle|cut|take|var|variant|option|opt|concept|version|scene|shot|ad|edit|int|interview|story|look)([a-z]|\d+)$/i
export const tagOf = (w) => {
  const s = SERIES.exec(w)
  const t = s ? `${s[1]} ${/\d/.test(s[2]) ? s[2] : s[2].toUpperCase()}` : w.replace(/^([a-z]+)(\d+)$/i, "$1 $2")
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const words = (ws) => ws.map(tagOf).join(" · ")
/** where an ad's own part of its name starts: its last hook, alt or take word ("hooka" in mashup_nycpetparents_hooka_…);
 *  none: -1 */
const ownAt = (ws) => { for (let i = ws.length - 1; i > 0; i--) if (/^(hook|alt|take|var|variant|option|opt|cut|edit|look)([a-z]|\d+)$/i.test(ws[i])) return i; return -1 }
/** an agent's group title without what the cards say for themselves: "Angle 1: Last Vet Bill — Pickle (3 Hooks, 9:16)"
 *  is "Angle 1: Last Vet Bill — Pickle" */
export const conceptTitle = (t) => String(t || "").replace(/\s*\([^)]*\)\s*$/, "").replace(/\s*[,·—-]\s*(\d+\s*(hooks?|cuts?|ads?|versions?)|\d+:\d+)\s*$/i, "").trim()
const extless = (n) => String(n || "").replace(/\.[a-z0-9]{2,4}$/i, "")
const common = (lists) => {
  if (!lists.length) return 0
  let n = 0
  while (lists.every((l) => l.length > n + 1 && l[n] === lists[0][n])) n++
  return n
}

export function deliveryOf({ rounds = [], delivered = [], pick } = {}) {
  const src = { rounds, delivered }
  const pics = (fs) => foldPackages(fs).filter((f) => PICTURE.has(f.kind))
  const same = (a, b) => a.files.length === b.files.length && a.files.every((f, j) => f.src === b.files[j].src)
  // a round per stop that showed pictures; a stop that showed the same files again is the same round
  // (each file keeps its place among the stop's links as `at`: the agent's groups count by it)
  const shown = rounds.map((r) => ({ ...r, files: pics((r.files || []).map((f, at) => ({ ...f, at }))) })).filter((r) => r.files.length).filter((r, j, all) => !j || !same(r, all[j - 1]))
  const done = pics(delivered)
  // each round's name: "Round n", n counting the stops at the newest round's step (the sign-off it keeps coming back to,
  // as compare.js counts them); a stop at another step (a plan's stills) is called by its step
  const stepOf = (r) => String(r?.step || "").split(":")[0].trim()
  const main = stepOf(shown.at(-1)).toLowerCase()
  let n = 0
  const names = shown.map((r) => (stepOf(r).toLowerCase() === main ? `Round ${++n}` : stepOf(r) || `Round ${++n}`))
  // the menu over the canvas: what it delivered, then each round, newest first
  const menu = [...(done.length ? [{ key: "delivered", label: "Delivered", step: "Delivered" }] : []), ...shown.map((r, j) => ({ key: j + 1, label: names[j], step: r.step })).reverse()]
  // the round shown: the one picked; else what it delivered, once it has; else the newest
  // (a pick by { report }: the round that stop's files are in, the last shown at or before it)
  if (pick && typeof pick === "object") {
    const j = shown.findLastIndex((r) => r.report != null && r.report <= pick.report)
    pick = j >= 0 ? j + 1 : undefined
  }
  const at = pick === "delivered" || (pick == null && done.length) ? (done.length ? -1 : shown.length - 1) : Math.min(Math.max(1, Number(pick) || shown.length), shown.length) - 1
  const now = at < 0 ? { step: "Delivered", files: done, board: null, delivered: true } : shown[at]
  const before = (at < 0 ? shown : shown.slice(0, at)).slice().reverse()
  const files = []
  const add = (f, extra) => { const x = { ...f, ...extra, i: files.length }; files.push(x); return x }
  if (!now) return { head: { ads: 0, sizes: [], round: 0, label: "", rounds: [] }, concepts: [], earlier: [], files, src }

  // each file's parts; a name not by the convention is an ad of its own
  const read = (f, j) => {
    const p = partsOf(f.name || "")
    // by the convention, or near it: a version or a size in it (cut-9x16-v2 is cut, v2, 9:16)
    const named = p.words.length > 0 && (p.tagged || p.v > 0 || !!p.size)
    return { p, named, key: named ? p.words.map((w) => w.toLowerCase()).join("_") : `#${j}:${f.src}` }
  }
  const cur = now.files.map((f, j) => ({ f, j, ...read(f, j) }))
  // the client: a first word every named file shares, left off what's shown (kept in the key)
  const named = cur.filter((c) => c.named && c.p.words.length > 1)
  const client = named.length > 1 && named.length === cur.length && named.every((c) => c.p.words[0].toLowerCase() === named[0].p.words[0].toLowerCase()) ? 1 : 0
  const shownWords = (c) => c.p.words.slice(client).map((w) => w.toLowerCase())

  // the ads, in the order the round shows them
  const ads = new Map()
  cur.forEach((c, j) => {
    if (!ads.has(c.key)) ads.set(c.key, { key: c.key, c, files: [], at: j })
    ads.get(c.key).files.push(add(c.f, { size: c.p.size, v: c.p.v, ad: c.key }))
  })
  // the round's first size: the one most of its files are in
  const tally = new Map()
  for (const f of files) if (f.size) tally.set(f.size, (tally.get(f.size) ?? 0) + 1)
  const first = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""

  // concepts: the agent's groups, else the names' shared front part
  const groups = []
  const board = now.board?.groups?.length ? now.board.groups : null
  if (board) {
    const taken = new Set()
    for (const g of board) {
      // a group names files by their place among the stop's links (a document or a non-picture link among them counts)
      const keys = [...new Set((g.files || []).map((n) => cur.find((c) => (c.f.at ?? c.j) === n)?.key).filter((k) => k && !taken.has(k)))]
      keys.forEach((k) => taken.add(k))
      if (keys.length) groups.push({ title: conceptTitle(g.title), keys })
    }
    const rest = [...ads.keys()].filter((k) => !taken.has(k))
    if (rest.length) groups.push({ title: groups.length ? "Others" : "", keys: rest })
  } else {
    const by = new Map()
    for (const [k, a] of ads) {
      const ws = a.c.named ? shownWords(a.c) : []
      const g = ws.length > 1 ? ws[0] : ""
      if (!by.has(g)) by.set(g, [])
      by.get(g).push(k)
    }
    for (const [g, keys] of by) {
      const lists = keys.map((k) => shownWords(ads.get(k).c))
      // what its ads share; one ad alone, what comes before its hook (mashup_nycpetparents before hooka)
      const n = keys.length > 1 ? Math.max(1, common(lists)) : ownAt(lists[0]) > 0 ? ownAt(lists[0]) : 1
      groups.push({ title: g ? words(lists[0].slice(0, n)) : "", keys })
    }
    // one concept is no grouping at all: its name says nothing the head doesn't
    if (groups.length === 1) groups[0].title = ""
  }

  // earlier rounds: a file of one of these ads is an earlier version inside it; the rest are seen by picking their round
  // the same file shown again at a later stop is this round's, not an earlier one
  const path = (u) => String(u || "").split("?")[0]
  const shownNow = new Set(now.files.map((f) => path(f.src)))
  for (const r of before)
    r.files.forEach((f, j) => {
      if (shownNow.has(path(f.src))) return
      const c = read(f, j)
      if (c.named && ads.has(c.key)) ads.get(c.key).files.push(add(f, { size: c.p.size, v: c.p.v, ad: c.key, earlier: true }))
    })

  // each ad: its title (what its name says past its concept), cover, versions and sizes
  const concepts = groups.map((g) => {
    const lists = g.keys.map((k) => shownWords(ads.get(k).c))
    // an ad's own part: past what its concept's ads share, or (one ad alone) from its hook word
    const n = g.keys.length > 1 ? common(lists) : ownAt(lists[0]) > 0 ? ownAt(lists[0]) : g.title && !board ? 1 : 0
    return {
      title: g.title,
      ads: g.keys.map((k, m) => {
        const a = ads.get(k)
        const ws = lists[m].slice(n)
        const title = a.c.named ? words(ws.length ? ws : lists[m]) || extless(a.c.f.name) : extless(a.c.f.name) || `Cut ${a.at + 1}`
        const vs = [...new Set(a.files.map((f) => f.v))].sort((x, y) => x - y)
        const top = Math.max(...a.files.filter((f) => !f.earlier).map((f) => f.v))
        const latest = a.files.filter((f) => !f.earlier && f.v === top)
        // a video of it before a still (a contact sheet), then the round's first size
        const moving = latest.filter((f) => f.kind === "video")
        const pool = moving.length ? moving : latest
        const cover = pool.find((f) => f.size === first) ?? pool[0]
        return { key: k, title, cover, files: a.files, versions: vs.filter((v) => v), sizes: [...new Set(latest.map((f) => f.size).filter(Boolean))] }
      }),
    }
  })
  const all = concepts.flatMap((c) => c.ads)
  const sizes = [...new Set(all.flatMap((a) => a.sizes))]
  const round = at < 0 ? 0 : at + 1
  const label = at < 0 ? "Delivered" : names[at]
  return { head: { ads: all.length, sizes, round, label, step: now.step, rounds: menu }, concepts, earlier: [], files, src }
}

/** each name of one round as the review says it: its concept's title, then its own ("Angle 1 · Vetbill · Pickle · Hook A
 *  · Hostlines"); a name not by the convention, itself without its extension */
export function titlesOf(names) {
  const d = deliveryOf({ rounds: [{ step: "", files: names.map((n, j) => ({ src: `#${j}`, name: n, kind: "video" })) }] })
  const by = new Map()
  for (const c of d.concepts) for (const a of c.ads) for (const f of a.files) by.set(f.src, [c.title, a.title].filter(Boolean).join(" · "))
  return names.map((n, j) => by.get(`#${j}`) ?? extless(n))
}

/** The layout and download always refer to the current videos, even while browsing an older round. */
export function videoSet({ p, files, deliverables }) {
  const done = p.status === "done"
  const cuts = done ? deliverables : p.status === "needs_you" ? files : null
  if (!(cuts?.length > 1) || (done && cuts.some((d) => d.kind !== "video"))) return null
  const round = p.reports?.at(-1)
  const at = done ? p.updated_at : round?.at
  const available = p.downloads !== false && at && cuts.every((d) => /\/f\/[\w-]+\/file-/.test(d.src))
  const version = `${done ? "delivery" : "review"}-${at}`
  const guest = !p.mode && /^https:\/\/[^/]+\/review\//.test(p.review_url)
  const zip = available && guest ? `${p.review_url}?export=${version}` : null
  const member = available && !done && p.mode === "test" && p.private_review
  return { canvas: !done && !!round?.board?.groups?.length, count: cuts.length, zip, ...(member ? { privateZip: version } : {}) }
}
export const canBrowseCanvas = (s) => !s.ctx.workspaceReview && (!s.ctx.guest || !!videoSet(s))

/** A final test review has the same stopping point in chat and on the canvas. */
export const exportDecision = p => p.private_review ? "private" : p.waiting?.delivery_state

export function showPrivateStop(project, buttons, hint) {
  if (!project.private_review) return false
  buttons.textContent = "Private test"
  hint.hidden = false
  hint.textContent = "Feedback stays in this test. Choose “Keep files” to start a new production review."
  return true
}

/** Hide both the composer and its thread list only on a team acknowledgement. */
export const informationalOnly = (p, ctx) => p.status === "needs_you" && p.waiting?.decides === "ack" && !ctx.guest && !p.private_review

// A stop can list both the renderer path and its hosted copy. Resolve only
// exact, unambiguous pairs within this stop, before choosing current versions.
export function reviewCopies(files, origin) {
  const groups = new Map(), aliases = new Map(), slots = new Map()
  for (const f of files) {
    if (kindByName(f.name) !== "video" || !f.key) continue
    const local = f.key.startsWith("sandbox:/")
    if (!local && !(origin && f.key.startsWith(origin + "/") &&
        /^\/f\/[\w-]+\/file-[a-f0-9]+$/i.test(f.key.slice(origin.length)))) continue
    if (!groups.has(f.name)) groups.set(f.name, { local: new Map(), hosted: new Map() })
    const group = groups.get(f.name)
    // Re-signing a file does not introduce a second candidate.
    const bucket = local ? group.local : group.hosted
    bucket.set(f.key, f)
  }
  let ambiguous = false
  for (const { local, hosted } of groups.values()) {
    if (!local.size || !hosted.size) continue
    if (local.size !== 1 || hosted.size !== 1) { ambiguous = true; continue }
    const from = local.keys().next().value, to = hosted.values().next().value
    aliases.set(from, to.key)
    slots.set(to.key, to)
  }
  const seen = new Set()
  const resolved = files.flatMap(f => {
    const key = aliases.get(f.key) ?? f.key
    const copy = slots.get(key)
    if (!copy || copy.name !== f.name) return [f]
    if (seen.has(key)) return []
    seen.add(key)
    return [copy]
  })
  return { files: resolved, aliases, ambiguous }
}

// Only explicit version markers can collapse cuts. Keep aspect ratios and unversioned variants distinct.
export function versionKey(file) {
  const {words,v,size}=partsOf(file.name)
  return v&&words.length?JSON.stringify([words.map(w=>w.toLowerCase()),size,file.name.split(".").at(-1).toLowerCase()]):null
}
// Keep a message scoped to the files it mentioned, including newer revisions of the same format.
export function referencedCuts(files,media,key) {
  const path=f=>key(f.url||f.src)
  const sources=new Set(media.map(path)),versions=new Set(media.map(versionKey).filter(Boolean))
  return files.flatMap((f,i)=>sources.has(path(f))||versions.has(versionKey(f))?[i]:[])
}
export function currentVersions(files) {
  const slots=new Map(),out=[]
  for(const file of files) {
    const key=versionKey(file)
    if(!key){out.push(file);continue}
    const at=slots.get(key)
    if(at===undefined){slots.set(key,out.length);out.push(file)}
    else if(partsOf(out[at].name).v<partsOf(file.name).v)out[at]=file
  }
  return out
}
// Only restore prior versions of a named cut actually present in this review.
export function cutHistory(files,earlier){
  const current=currentVersions(files)
  const latest=new Map(current.map(f=>[versionKey(f),partsOf(f.name).v]))
  const seen=new Set(current.map(f=>f.src))
  return current.concat([...files,...earlier].filter(f=>{
    const k=versionKey(f)
    if(!k||!latest.has(k)||seen.has(f.src)||partsOf(f.name).v>=latest.get(k))return false
    seen.add(f.src)
    return true
  }))
}
export const feedbackCount=(ctx,edits,notes)=>ctx.workspaceReview&&!ctx.guest?edits+notes:0

// The original filename remains the search and download key. These are display labels only.
export function aspect(w,h) {
  if(!(w>0&&h>0))return ""
  for(const [a,b] of [[1,1],[9,16],[16,9],[4,5],[5,4],[2,3],[3,2],[3,4],[4,3],[21,9],[9,21]]){
    if(Math.abs(w*b/(h*a)-1)<.006)return a+":"+b
  }
  let x=w,y=h
  while(y)[x,y]=[y,x%y]
  return w/x+":"+h/x
}
export function cutMeta(file){
  const {words,size,v,finish}=partsOf(file.name)
  const [w,h]=size.split(/[×:]/).map(Number)
  const role=String(file.role||"").toLowerCase()
  const tags=(file.tags||[]).map(t=>t?.tag||t).filter(t=>typeof t==="string")
  let badge=role==="inspiration"?"Example":role==="final"||finish==="final"?"Final":""
  const title=[]
  const matrix=/^d\d+$/i.test(words[0])&&/^\d+$/.test(words[1])&&words.length>3
  if(matrix)tags.push(words[0].toUpperCase())
  for(let i=matrix?2:0;i<words.length;i++){
    const word=words[i], pair=word+(words[i+1]||"")
    if(/^(example|reference|rough|draft|preview)$/i.test(word)){
      badge=tagOf(word.toLowerCase())
      if(/^roughcut$/i.test(pair))i++
    }else if(/^(win|loss)$/i.test(word))tags.push(tagOf(word.toLowerCase()))
    else if(matrix&&/^[hc]\d+$/i.test(word))tags.push((/^h/i.test(word)?"Hero":"Cutdown")+" · "+word.slice(1)+"s")
    else if(SERIES.test(word))tags.push(tagOf(word))
    else if(SERIES.test(pair)){tags.push(tagOf(pair));i++}
    else title.push(word.replace(/([a-z])([A-Z])/g,"$1 $2"))
  }
  const name=title.join(" ")||tags.shift()||""
  return {name,badge:badge||(v?"V"+v:file.tag?"Source":finish==="export"?"Export":"Cut"),
    ratio:aspect(file.width,file.height)||aspect(w,h),tags:[...new Set(tags)]}
}
export function groupMeta(title,rows,labels=[]){
  const tags=Array.isArray(labels)?labels.filter(t=>typeof t==="string"):[]
  const name=title.replace(/^(D\d+)\s*[·–—]\s*/i,(_,id)=>{tags.push(id);return ""}).replace(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu,(_,tag)=>{tags.push(tag.replaceAll("_"," "));return ""}).trim()
  for(const tag of rows[0]?.tags||[])if(rows.every(f=>f.tags.includes(tag)))tags.push(tag)
  return {name:name||title,tags:[...new Set(tags)]}
}
