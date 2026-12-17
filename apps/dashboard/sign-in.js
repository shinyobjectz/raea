import { BASE, esc } from "/base.js"

/** nobody signed in (app.raea.cloud): one card with two tabs, Desktop and Cloud, as raea.io's sign-in has
 *  (apps/site/src/account/signin.tsx), so someone at the wrong one can always get to the other (Shane, 11-23). Cloud is
 *  open here: Continue with Google, back here after. raea cloud is for Enterprise customers only, so anyone else is
 *  pointed at raea.cloud's form. Desktop: the raea app's account is raea.io's. */
// raea's pixel cat, as raea.cloud's header draws it (site/index.html), for the lockup and the way to raea.io
const CAT = (size) => `<svg width="${size}" height="${size}" viewBox="-1.5 0 32 32" aria-hidden="true" style="flex:none"><path fill="currentColor" fill-rule="evenodd" d="M6 0h3v2h-1v3h1v1h1v2h1v2h1v-4h1v-2h1v-1h3v1h1v2h4v-1h1v-1h3v7h1v7h-1v1h-1v1h1v2h1v2h1v2h1v2h-1v1h-2v-1h-2v-1h-1v-1h-1v-1h-3v1h-3v2h-1v3h-1v1h-3v-1h-1v-6h-1v-1h-2v-1h-1v1h-1v2h-1v2h-1v1h-2v-1h-1v-5h1v-3h1v-4h1v-2h1v-2h1v-1h1v-3h-1v-2h-1v-4h1v-1h1zM19 11h-1v3h1zM24 11h-1v3h1z"/></svg>`
const GOOGLE = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`
export function signInScreen() {
  if (document.getElementById("signin")) return
  const back = location.href
  const go = "display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:11px 16px;border-radius:10px;background:var(--brand-fill,#141416);color:var(--on-brand,#fff);text-decoration:none;font:500 14px var(--sans)"
  const head = "font:600 22px/1.2 var(--sans);margin:0 0 6px"
  const sub = "margin:0;color:var(--ink-3,#75747b);font-size:14px"
  document.body.insertAdjacentHTML("beforeend", `<div id="signin" style="position:fixed;inset:0;z-index:2000;display:grid;place-items:center;background:var(--page,#f9f7f3)">
    <style>
      #signin [role=tablist]{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:rgba(20,20,22,.06)}
      #signin [role=tab]{all:unset;cursor:pointer;padding:6px 16px;border-radius:999px;font:500 13px/1.2 var(--sans);color:var(--ink-3,#75747b);transition:color .15s,background-color .15s}
      #signin [role=tab]:hover{color:var(--ink,#141416)}
      #signin [role=tab][aria-selected=true]{background:var(--card,#fff);color:var(--ink,#141416);box-shadow:0 1px 2px rgba(20,20,22,.14)}
      #signin [role=tab]:focus-visible{outline:2px solid var(--brand,#141416);outline-offset:2px}
      #signin [role=tabpanel]{display:flex;flex-direction:column;gap:18px;align-items:center;width:100%}
      #signin [role=tabpanel][hidden]{display:none}
      #signin a.go:hover{background:color-mix(in srgb,var(--brand-fill,#141416) 88%,#fff)!important}
      #signin .note{margin:0;color:var(--ink-3,#75747b);font-size:13px;line-height:1.5}
      #signin .note a{color:var(--ink,#141416);text-decoration:underline;text-underline-offset:3px}
    </style>
    <div style="width:min(360px,calc(100vw - 32px));text-align:center;display:flex;flex-direction:column;gap:22px;align-items:center">
      <div style="display:inline-flex;align-items:center;gap:9px;color:var(--ink,#141416);font:560 22px/1 var(--sans);letter-spacing:-0.02em" aria-label="raea cloud">${CAT(28)}<span>raea</span><span style="font-weight:400;color:var(--ink-3,#75747b);margin-left:-3px">cloud</span></div>
      <div role="tablist" aria-label="Sign in to">
        <button type="button" role="tab" id="signin-tab-desktop" aria-selected="false" aria-controls="signin-desktop" tabindex="-1">Desktop</button>
        <button type="button" role="tab" id="signin-tab-cloud" aria-selected="true" aria-controls="signin-cloud">Cloud</button>
      </div>
      <div role="tabpanel" id="signin-cloud" aria-labelledby="signin-tab-cloud">
        <div><h1 style="${head}">Sign in to raea cloud</h1><p style="${sub}">Your company's workflows, agents and reviews, with your work Google account.</p></div>
        <a class="go" href="${esc(`${BASE}/auth/login?via=google&return_to=${encodeURIComponent(back)}`)}" style="${go}">${GOOGLE}Continue with Google</a>
        <p class="note">raea cloud is open to Enterprise customers. Not one yet? <a href="https://raea.cloud/#talk">Talk to us</a></p>
      </div>
      <div role="tabpanel" id="signin-desktop" aria-labelledby="signin-tab-desktop" hidden>
        <div><h1 style="${head}">Sign in to raea</h1><p style="${sub}">The desktop app, your plan and your computers sign in on raea.io.</p></div>
        <a class="go" href="https://raea.io/account/" style="${go}">${CAT(18)}Continue to raea.io</a>
      </div>
    </div></div>`)
  const root = document.getElementById("signin")
  const tabs = [...root.querySelectorAll("[role=tab]")]
  const pick = (t) => tabs.forEach((x) => {
    const on = x === t
    x.setAttribute("aria-selected", String(on))
    x.tabIndex = on ? 0 : -1
    root.querySelector(`#${x.getAttribute("aria-controls")}`).hidden = !on
  })
  tabs.forEach((t) => t.addEventListener("click", () => pick(t)))
  // the arrow keys move between the two, as tabs do
  root.querySelector("[role=tablist]").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    const t = tabs[(tabs.indexOf(document.activeElement) + 1) % tabs.length]
    pick(t)
    t.focus()
  })
}
