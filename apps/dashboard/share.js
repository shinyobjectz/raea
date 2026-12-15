// A project's Share (11-27, Shane: "the review link flow should be from share and share is publish or review link";
// "make the context menu from there sexier, not so boring, like the info context menu"). One card under the Share
// button, a sibling of About's: Review link (copy, open, its password and expiry) and Publish (the accounts it can go
// to, by their logos). review.js draws the button and opens it; what each does is the project's own actions (ctx.act).
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"
import { logo } from "/ui.js"
import * as PUB from "/publishcard.js"

const DONE = ["done", "delivered"]
/** the networks shown when nothing is connected yet: what Publish can reach */
const NETWORKS = ["tiktok", "instagram", "youtube", "linkedin", "x"]

/** whether a project has anything to share from here */
export const canShare = (p, ctx) => !ctx.guest && (p.mode === "test" ? !!ctx.act?.promote && p.status === "needs_you" : !!(p.review_url || ctx.act?.publish || ctx.act?.fork))

export function buttonHtml(p) {
  if (p?.mode === "test") return `<button class="rv-share" id="rv-share" title="Choose files for production review">${glyph("copy", 15)}<span>Keep files</span></button>`
  return `<button class="rv-share" id="rv-share" aria-haspopup="dialog" aria-expanded="false" title="Send it to a client for review, or publish it">${glyph("share", 15)}<span>Share</span></button>`
}

/** the card: drawn each time it opens, so the link and accounts are current */
export function cardHtml(p, ctx, accts) {
  const delivered = DONE.includes(p.status)
  const linked = (accts?.accounts ?? []).slice(0, 5)
  const marks = (linked.length ? linked.map((a) => a.provider) : NETWORKS).map((n) => `<i class="shr-net">${logo(n, 26)}</i>`).join("")
  const pubWhy = !ctx.act?.publish ? "" : p.publish?.post ? "Already posted from this project" : !delivered ? "Once it's delivered" : accts?.upgrade ? "Part of raea Pro" : ""
  return `<div class="shr-card">
    ${p.review_url ? `<div class="shr-opt" data-k="link">
      <div class="shr-tile link">${glyph("link", 18)}</div>
      <div class="shr-body">
        <b>Review link</b>
        <p>They watch it and comment on the frame. No account needed.</p>
        <div class="shr-acts">
          <button class="shr-go" data-sh="copy">${glyph("copy", 14)}<span>Copy link</span></button>
          ${ctx.act?.linkHere?.() ? "" : `<button class="shr-ghost" data-sh="open">${glyph("external", 14)}<span>Open</span></button>`}
          ${ctx.act?.linkSettings ? `<button class="shr-ghost" data-sh="settings" title="A password, or a date it stops working">${glyph("lock", 14)}<span>Password, expiry</span></button>` : ""}
        </div>
      </div>
    </div>` : ""}
    ${ctx.act?.publish ? `<div class="shr-opt" data-k="publish">
      <div class="shr-tile pub">${glyph("send", 18)}</div>
      <div class="shr-body">
        <b>Publish</b>
        <p>${linked.length ? "Post it to your accounts, now or scheduled." : "Post it to TikTok, Instagram, YouTube and more, now or scheduled."}</p>
        <div class="shr-nets">${marks}</div>
        <div class="shr-acts">
          <button class="shr-go" data-sh="publish" ${pubWhy ? "disabled" : ""}>${glyph("send", 14)}<span>Publish…</span></button>
          ${pubWhy ? `<small class="shr-why">${esc(pubWhy)}</small>` : ""}
        </div>
      </div>
    </div>` : ""}
      ${ctx.act?.fork ? `<div class="shr-opt" data-k="fork">
      <div class="shr-tile fork">${glyph("arrowUpRight", 18)}</div>
      <div class="shr-body">
        <b>Fork</b>
        <p>A new project that starts from this one's brief and what it delivered. This one stays as it is.</p>
        <div class="shr-acts"><button class="shr-ghost" data-sh="fork">${glyph("arrowUpRight", 14)}<span>Fork…</span></button></div>
      </div>
    </div>` : ""}
  </div>`
}

/** opens the card under `btn`, inside `host` (the header); returns a closer */
export async function open(host, btn, p, ctx, { copyLink, openLink }) {
  if (p.mode === "test") return ctx.act?.promote?.()
  close(host)
  const pop = document.createElement("div")
  pop.className = "rv-pop shr-pop"
  pop.id = "rv-sharepop"
  pop.setAttribute("role", "dialog")
  pop.setAttribute("aria-label", "Share")
  const place = () => {
    const h = host.getBoundingClientRect(), b = btn.getBoundingClientRect()
    pop.style.right = `${Math.max(8, h.right - b.right)}px`
    pop.style.top = `${b.bottom - h.top + 8}px`
  }
  const draw = (accts) => { pop.innerHTML = cardHtml(p, ctx, accts) }
  draw(null)
  host.append(pop)
  place()
  btn.setAttribute("aria-expanded", "true")
  pop.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-sh]")
    if (!b || b.disabled) return
    const k = b.dataset.sh
    close(host)
    if (k === "copy") await copyLink()
    else if (k === "open") await openLink()
    else if (k === "settings") ctx.act.linkSettings()
    else if (k === "publish") await ctx.act.publish()
    else if (k === "fork") await ctx.act.fork()
  })
  // the accounts come after: the card shows at once with the networks, then the person's own accounts
  if (ctx.act?.publish) PUB.accounts().then((a) => { if (pop.isConnected) draw(a) }).catch(() => {})
}

export function close(host) {
  host.querySelector("#rv-sharepop")?.remove()
  host.querySelector("#rv-share")?.setAttribute("aria-expanded", "false")
}
