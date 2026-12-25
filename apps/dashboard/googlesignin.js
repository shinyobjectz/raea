// Sign in with Google, in the dashboard (11-24, Shane: "I don't want people having to do it themselves"). The Google
// sign-in runs in a browser on raea cloud's agent VM (sdk/cloud server/google-screen.ts), and this sheet shows that browser
// live (noVNC's viewer, novnc.js, over the API's ticketed WebSocket: src/harness/google-screen.ts). The person signs
// in there as anywhere, 2-step verification and all; Google's last step lands on the agent VM itself, so nothing is copied
// or pasted. Meanwhile the sheet asks the API whether it's done (POST .../sign-in/ID with no address) and closes on
// the connection it made.
import { step } from "/sheet.js"
import { api } from "/app.js"
import { geminiLogo } from "/ui.js"

/** the screen's size on the server: the viewer scales it down to fit the sheet */
const W = 960, H = 760

const css = `
.gsi { display: grid; gap: 10px; }
.gsi-frame { position: relative; width: 100%; aspect-ratio: ${W} / ${H}; border-radius: 12px; overflow: hidden; background: var(--col, #f1efea); box-shadow: 0 0 0 1px var(--line, #e6e5e1); }
.gsi-view { position: absolute; inset: 0; }
.gsi-view > div { background: transparent !important; }
.gsi-wait { position: absolute; inset: 0; display: grid; place-items: center; align-content: center; gap: 14px; color: var(--ink-3, #75747b); font-size: 14px; transition: opacity .25s; }
.gsi-wait[hidden] { display: none; }
.gsi-ring { width: 44px; height: 44px; border-radius: 50%; border: 2px solid var(--line, #e6e5e1); border-top-color: var(--ink, #141416); animation: gsi-spin 1s linear infinite; }
.gsi-say { display: flex; align-items: center; gap: 8px; color: var(--ink-3, #75747b); font-size: 13px; min-height: 1.4em; }
.gsi-say b { color: var(--ink, #141416); font-weight: 600; }
@keyframes gsi-spin { to { transform: rotate(360deg) } }
@media (prefers-reduced-motion: reduce) { .gsi-ring { animation: none } }
`

let styled = false
const style = () => {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.textContent = css
  document.head.append(s)
}

/** a Google sign-in in the agent VM's own browser, started and shown at once (Chrome takes a while to come up on the agent VM,
 *  so the sheet opens first): the connection it made; { fallback: si } when the agent VM has no browser for it (the caller
 *  goes on with the person's own browser and the pasted address); or undefined if it was closed first. `keep` is what
 *  the connection is kept as (label, client) */
export function googleScreen(keep = {}) {
  style()
  let rfb = null, stopped = false
  return step({
    title: "Sign in with Google",
    lede: "Sign in with the Google account that has your Google AI plan. This is Google's own page, running in raea cloud, so it connects by itself when you're done.",
    ok: null,
    cancel: "Cancel",
    size: "stage",
    build(b, ctx) {
      const box = document.createElement("div")
      box.className = "gsi"
      box.innerHTML = `<div class="gsi-frame"><div class="gsi-view"></div><div class="gsi-wait"><i class="gsi-ring"></i><span>Opening Google's sign-in…</span></div></div><div class="gsi-say">${geminiLogo(14)}<span>Starting a secure browser in raea cloud. This takes a few seconds.</span></div>`
      b.append(box)
      const view = box.querySelector(".gsi-view"), wait = box.querySelector(".gsi-wait"), say = box.querySelector(".gsi-say span")
      const tell = (html) => { say.innerHTML = html }

      let si
      // an agent VM that was asleep takes longer to wake (about 40 s seen 11-24): say so rather than look stuck
      const slow = setTimeout(() => { if (!si && !stopped) wait.querySelector("span").textContent = "Waking up raea cloud's computer. The first sign-in can take up to a minute." }, 8000)
      const start = api("/v1/settings/models/google/sign-in", { method: "POST", body: JSON.stringify({ screen: true }) })
      // the agent VM's browser, live, once it's up; the view takes the keyboard and pointer while it's focused
      Promise.all([start, import("/novnc.js")]).then(([s, { RFB }]) => {
        si = s
        clearTimeout(slow)
        if (stopped) return
        if (!si.screen) return ctx.answer({ fallback: si })
        tell("Waiting for you to sign in")
        rfb = new RFB(view, si.screen)
        rfb.scaleViewport = true
        rfb.resizeSession = false
        rfb.focusOnClick = true
        rfb.background = "transparent"
        rfb.addEventListener("connect", () => { wait.hidden = true; rfb.focus() })
        rfb.addEventListener("disconnect", (e) => {
          if (stopped) return
          wait.hidden = false
          wait.querySelector("span").textContent = e.detail?.clean ? "Google's sign-in has closed." : "Lost the connection to the sign-in. Close this and try again."
          wait.querySelector(".gsi-ring").hidden = true
        })
        waitDone()
      }, (e) => { wait.querySelector(".gsi-ring").hidden = true; wait.querySelector("span").textContent = `Couldn't start the sign-in: ${e.message}` })

      // ask until the agent VM has a credential (the API waits up to 25 s a time), then keep it
      const waitDone = async () => {
        while (!stopped) {
          try {
            const r = await api(`/v1/settings/models/google/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(keep) })
            if (stopped) return
            if (r?.pending) continue
            tell(`<b>Connected.</b> Checking Gemini answers…`)
            ctx.answer(r)
            return
          } catch (e) {
            if (stopped) return
            tell(`Couldn't finish the sign-in: ${e.message}`)
            return
          }
        }
      }

      return {
        value: () => undefined,
        dispose() {
          stopped = true
          clearTimeout(slow)
          try { rfb?.disconnect() } catch {}
        },
      }
    },
  })
}
