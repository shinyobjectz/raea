// Each network's safe zone over a frame (Shane 11-28: "each social media platform safe zone made up for us, not just
// what aspect ratio frame over the current is"; "make sure they use the platform icon"). A placement is the shape the
// network shows full screen and the parts of it its own interface sits over on a phone: the top bar, the buttons down
// the right, the caption, sound and profile at the foot. Text, faces or a product there get covered.
// Fractions of the frame, read off the networks' 1080x1920 creative templates (TikTok Creative Center, Meta's Reels
// and Stories guides, YouTube Shorts, Snap's Spotlight); the same numbers the publish checks use (apps/app
// src/publish/specs.ts). Instagram's feed post has no buttons over it: its profile grid shows a 3:4 crop.
//   zoneSvg(id, w, h) -> the SVG markup over a picture w x h: the frame, what falls outside it dimmed, each covered
//                        part shaded and named, and the network's mark
import { socialGlyph } from "/ui.js"

/** [x, y, w, h, what sits there] */
const R = (x, y, w, h, what) => ({ x, y, w, h, what })

export const ZONES = [
  { id: "tiktok", net: "tiktok", name: "TikTok", aspect: "9:16", parts: [
    R(0, 0, 1, 0.068, "Following · For You"),
    R(0.875, 0.4, 0.125, 0.348, "Like, comment, share"),
    R(0, 0.748, 1, 0.252, "Caption, sound and the tab bar"),
  ] },
  { id: "reels", net: "instagram", name: "Instagram Reels", aspect: "9:16", parts: [
    R(0, 0, 1, 0.14, "Reels and the camera"),
    R(0.87, 0.44, 0.13, 0.21, "Like, comment, share"),
    R(0, 0.65, 1, 0.35, "Caption, audio and profile"),
  ] },
  { id: "stories", net: "instagram", name: "Instagram Stories", aspect: "9:16", parts: [
    R(0, 0, 1, 0.14, "Profile and the progress bar"),
    R(0, 0.8, 1, 0.2, "Reply and send"),
  ] },
  { id: "feed", net: "instagram", name: "Instagram feed", aspect: "4:5", parts: [], crop: { aspect: "3:4", what: "Profile grid crop" } },
  { id: "shorts", net: "youtube", name: "YouTube Shorts", aspect: "9:16", parts: [
    R(0, 0, 1, 0.1, "Search and menu"),
    R(0.86, 0.38, 0.14, 0.37, "Like, comment, share, remix"),
    R(0, 0.75, 1, 0.25, "Title, channel and subscribe"),
  ] },
  { id: "fbreels", net: "facebook", name: "Facebook Reels", aspect: "9:16", parts: [
    R(0, 0, 1, 0.14, "Reels and search"),
    R(0.87, 0.44, 0.13, 0.21, "Like, comment, share"),
    R(0, 0.65, 1, 0.35, "Caption, audio and profile"),
  ] },
  { id: "snapchat", net: "snapchat", name: "Snapchat Spotlight", aspect: "9:16", parts: [
    R(0, 0, 1, 0.08, "Header"),
    R(0.88, 0.45, 0.12, 0.35, "Reply and share"),
    R(0, 0.82, 1, 0.18, "Caption and username"),
  ] },
]
export const zoneOf = (id) => ZONES.find((z) => z.id === id) ?? null

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

/** the largest box of aspect a:b centred in w x h */
function fit(aspect, w, h) {
  const [a, b] = aspect.split(":").map(Number)
  let fw = w, fh = (w * b) / a
  if (fh > h) { fh = h; fw = (h * a) / b }
  return { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh }
}

/** the network's mark at (x, y), s px square */
function mark(net, x, y, s) {
  const g = socialGlyph(net)
  if (!g) return ""
  const k = (s * 0.6) / 24, o = s * 0.2
  return `<g class="pl-zmark" transform="translate(${x} ${y})"><rect width="${s}" height="${s}" rx="${s * 0.24}" fill="${g.bg}"/><path d="${g.d}" fill="${g.fg}" transform="translate(${o} ${o}) scale(${k})"/></g>`
}

export function zoneSvg(id, w, h) {
  const z = zoneOf(id)
  if (!z) return ""
  const f = fit(z.aspect, w, h)
  let out = `<path class="pl-gdim" fill-rule="evenodd" d="M0 0H${w}V${h}H0Z M${f.x} ${f.y}V${f.y + f.h}H${f.x + f.w}V${f.y}Z"/><rect class="pl-gline" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/>`
  const small = f.w < 260
  for (const p of z.parts) {
    const x = f.x + p.x * f.w, y = f.y + p.y * f.h, pw = p.w * f.w, ph = p.h * f.h
    out += `<rect class="pl-zone" x="${x}" y="${y}" width="${pw}" height="${ph}"><title>${esc(`${z.name}: ${p.what}`)}</title></rect>`
    // its words where they fit: across a band, or turned down a narrow column
    if (small) continue
    if (pw > ph) out += `<text class="pl-zlabel" x="${x + pw / 2}" y="${y + ph / 2}" text-anchor="middle" dominant-baseline="middle">${esc(p.what)}</text>`
    else if (ph > 90) out += `<text class="pl-zlabel" transform="translate(${x + pw / 2} ${y + ph / 2}) rotate(90)" text-anchor="middle" dominant-baseline="middle">${esc(p.what)}</text>`
  }
  if (z.crop) {
    const c = fit(z.crop.aspect, f.w, f.h)
    out += `<rect class="pl-gsafe" x="${f.x + c.x}" y="${f.y + c.y}" width="${c.w}" height="${c.h}"/><text class="pl-glabel small" x="${f.x + c.x + 6}" y="${f.y + c.y + c.h - 6}">${esc(z.crop.what)} (${z.crop.aspect})</text>`
  }
  // the network's mark and name, on the frame's free middle-left
  const s = 18, top = z.parts.find((p) => p.y === 0)
  const ly = f.y + (top ? top.h * f.h : 0) + 8
  out += mark(z.net, f.x + 8, ly, s) + `<text class="pl-glabel" x="${f.x + 8 + s + 7}" y="${ly + s / 2}" dominant-baseline="middle">${esc(z.name)}</text>`
  return out
}

/* ---------- the guides, for any picture: the player's and a still's (one menu, one drawing, kept in this browser) ---------- */

const GKEY = "raea.review.guides"
export const ASPECTS = ["16:9", "9:16", "4:5", "1:1"]
/** what's on: an aspect's frame, title and action safe, a network's zone (which takes the aspect's place) */
export function readGuides() {
  try { const g = JSON.parse(localStorage.getItem(GKEY) || "{}"); return { aspect: typeof g.aspect === "string" ? g.aspect : "", safe: !!g.safe, zone: zoneOf(g.zone)?.id ?? "" } } catch { return { aspect: "", safe: false, zone: "" } }
}
export function keepGuides(g) { try { localStorage.setItem(GKEY, JSON.stringify(g)) } catch {} }
export const guidesOn = (g) => !!(g.aspect || g.safe || g.zone)

/** the guides over a picture w x h */
export function guidesSvg(g, w, h) {
  let out = g.zone ? zoneSvg(g.zone, w, h) : ""
  if (g.aspect && !g.zone) {
    const f = fit(g.aspect, w, h)
    out += `<path class="pl-gdim" fill-rule="evenodd" d="M0 0H${w}V${h}H0Z M${f.x} ${f.y}V${f.y + f.h}H${f.x + f.w}V${f.y}Z"/><rect class="pl-gline" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/><text class="pl-glabel" x="${f.x + 8}" y="${f.y + 18}">${g.aspect}</text>`
  }
  if (g.safe) for (const [k, name] of [[0.9, "Action safe"], [0.8, "Title safe"]]) {
    const sw = w * k, sh = h * k, sx = (w - sw) / 2, sy = (h - sh) / 2
    out += `<rect class="pl-gsafe" x="${sx}" y="${sy}" width="${sw}" height="${sh}"/><text class="pl-glabel small" x="${sx + 6}" y="${sy + sh - 6}">${name}</text>`
  }
  return out
}

/** the guides menu: frames, each network's zone by its own mark, title and action safe; `set` is called with what changed */
export function guideItems(g, set, icons) {
  return [
    ...[["", "No frame guide"], ...ASPECTS.map((a) => [a, `${a} frame`])].map(([a, label]) => ({ label, icon: icons.frame, checked: !g.zone && g.aspect === a, onSelect: () => set({ aspect: a, zone: "" }) })),
    "-",
    ...ZONES.map((z) => ({ label: `${z.name} safe zone`, icon: icons.logo(z.net), checked: g.zone === z.id, onSelect: () => set({ zone: g.zone === z.id ? "" : z.id }) })),
    "-",
    { label: "Title and action safe", icon: icons.box, checked: g.safe, onSelect: () => set({ safe: !g.safe }) },
  ]
}

/** guides over a still or a video that isn't the player's: an SVG laid over `media`'s own box inside `host`, and the
 *  menu on `button`; -> stop() */
export function attachGuides(host, media, button, { dropdown, icons }) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("class", "pl-guides")
  svg.setAttribute("aria-hidden", "true")
  host.append(svg)
  let g = readGuides()
  const draw = () => {
    button.setAttribute("aria-pressed", String(guidesOn(g)))
    const nw = media.naturalWidth || media.videoWidth, nh = media.naturalHeight || media.videoHeight
    const r = media.getBoundingClientRect(), hr = host.getBoundingClientRect()
    if (!guidesOn(g) || !nw || !r.width) { svg.innerHTML = ""; return }
    const s = Math.min(r.width / nw, r.height / nh), w = nw * s, h = nh * s
    Object.assign(svg.style, { position: "absolute", left: `${r.left - hr.left + (r.width - w) / 2}px`, top: `${r.top - hr.top + (r.height - h) / 2}px`, width: `${w}px`, height: `${h}px`, pointerEvents: "none" })
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`)
    svg.innerHTML = guidesSvg(g, w, h)
  }
  dropdown(button, () => guideItems(g, (ch) => { g = { ...g, ...ch }; keepGuides(g); draw() }, icons), { align: "end" })
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null
  ro?.observe(host)
  media.addEventListener(media.tagName === "IMG" ? "load" : "loadedmetadata", draw)
  draw()
  return () => { ro?.disconnect(); svg.remove() }
}
