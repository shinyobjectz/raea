// A project's review link, copied or opened (11-25). In raea cloud it's the project's own (review_url). In a workspace
// on the person's computer that link opens only on that computer, so handing it out would be a dead link: there the
// app puts what the project delivered on one of raea's own review links (raeaDesktop.reviewLink: the file goes to the
// person's raea storage), which is part of Pro and Studio. On a plan without it, or signed out, the person is told
// that, with the way to it (plan.js), instead of being given a link nobody else can open.
import { api } from "/app.js"
import { ask, copy, toast } from "/ui.js"
import { upgrade } from "/plan.js"

const D = () => globalThis.raeaDesktop
/** whether this project's own link opens only on this computer */
export const onlyHere = (p) => !!D()?.onThisComputer?.() || /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(p?.review_url ?? "")
/** the menu's words for it: "(Pro)" isn't said, the block is shown when it's asked for */
export const hasLink = (p) => !!p?.review_url

/** the link to hand out: the project's own, or one made for what it delivered; null when there is none to give (and
 *  the person has been told why) */
export async function linkFor(p) {
  if (!onlyHere(p) || !D()?.reviewLink) return p.review_url
  const items = await api(`/v1/library?project=${p.id}`).then((j) => j.data || []).catch(() => [])
  // what it delivered; else, at a stop, what the stop showed (a cut, a still, a sound to answer: 11-26, Shane sent a
  // client the picture he was responding to and got this computer's address)
  // ...and once it's past its stop (approved, Done), what it showed last: a `raea show` review keeps its video only on its
  // reports, so an approved one said "Nothing to send for review yet" while the video played (11-27, the app tour)
  const lastShown = p.status === "needs_you" ? p.waiting?.links ?? [] : [...(p.reports ?? [])].reverse().find((r) => r?.links?.length)?.links ?? []
  const media = (src) => /\.(mp4|mov|webm|m4v|png|jpe?g|gif|webp|mp3|wav|m4a|aac|ogg)(\?|$)/i.test(String(src).split("#")[0])
  const shown = [...lastShown.filter(media), ...lastShown.filter((s) => !media(s))].map((src) => ({ src, name: decodeURIComponent(src.split("?")[0].split("/").pop() || "") }))
  const f = items.find((i) => i.kind === "delivery" && i.type === "video" && i.src) ?? items.find((i) => i.kind === "delivery" && /^(image|audio)$/.test(i.type ?? "") && i.src) ?? shown[0]
  if (!f) { await ask({ title: "Nothing to send for review yet", body: "A review link plays what the project delivered or what it's showing you now: a video, a still or a sound. This project has neither yet. Until it does, it can be reviewed here on this computer.", ok: "OK" }); return null }
  toast("Making a review link…")
  let r
  try { r = await D().reviewLink({ project: p.id, link: f.src, title: String(p.title ?? f.name ?? "Review").replace(/\s+/g, " ").trim().slice(0, 120) }) } catch (e) { toast(`Couldn't make a review link: ${e.message}`); return null }
  if (r?.plan_required) { await upgrade("share", { code: "plan_required", message: r.message }); return null }
  if (r?.signed_out) { if (await ask({ title: "Sign in to send a review link", body: "A review link keeps the file in your raea storage so anyone you send it to can open it. Sign in to raea first; review links come with Pro and Studio.", ok: "Open Settings" })) location.hash = "#/app"; return null }
  return r?.url ?? null
}
export async function copyLink(p) { const u = await linkFor(p); if (u) copy(u, "Review link copied") }
export async function openLink(p) { const u = await linkFor(p); if (u) window.open(u, "_blank", "noopener") }
