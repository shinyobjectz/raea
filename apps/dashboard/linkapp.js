// Signing raea.app in to raea cloud (docs/app-v3.md): the app opens this page in the browser, where the person is
// already signed in, as #/link?port=<its host's>&state=<a one-time value>. On a click, the API hands this page a
// session of its own for the app (POST /auth/app/hand: the cookie, x-requested-with, this site's origin), and the page
// posts it to the app's host on this machine (http://127.0.0.1:<port>/host/cloud-signin), which checks the state and
// keeps it in the keychain. Nothing is put in a URL.
import { api, esc, BASE } from "/app.js"

const page = {
  title: "Sign in raea.app",
  // the same page with another link (only the hash changed): drawn again
  open(arg) { if (this.el) this.mount(this.el, arg) },
  async mount(el, arg) {
    this.el = el
    const q = new URLSearchParams(String(arg || "").replace(/^\?/, ""))
    const port = Number(q.get("port")), state = q.get("state") || ""
    const ok = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[A-Za-z0-9_-]{16,128}$/.test(state)
    if (!ok) { el.innerHTML = `<div class="lk"><b>This link isn't from raea.app</b><p>Open it from raea.app: Add a cloud workspace.</p></div>`; return }
    const s = await api("/auth/session").catch(() => null)
    if (!s?.email) { el.innerHTML = `<div class="lk"><b>Sign in first</b><p>Sign in to raea cloud in this browser, then open the link from raea.app again.</p></div>`; return }
    el.innerHTML = `<div class="lk"><b>Sign raea.app in to ${esc(s.workspace?.name ?? "raea cloud")}?</b>
      <p>raea.app on this computer will work in ${esc(s.workspace?.name ?? "your workspace")} as ${esc(s.email)}, with what you can do here.</p>
      <button type="button" class="lk-go" id="lk-go">Sign in raea.app</button><p class="lk-small">You can sign it out from raea.app's Settings.</p></div>`
    el.querySelector("#lk-go").onclick = async (e) => {
      e.target.disabled = true
      const r = await fetch(`${BASE}/auth/app/hand`, { method: "POST", credentials: "include", headers: { "x-requested-with": "raea-studio" } }).then((x) => x.json()).catch(() => null)
      if (!r?.session) { el.querySelector(".lk").innerHTML = `<b>That didn't work</b><p>${esc(r?.error?.message ?? "Try again from raea.app.")}</p>`; return }
      const f = document.createElement("form")
      f.method = "POST"
      f.action = `http://127.0.0.1:${port}/host/cloud-signin`
      for (const [k, v] of Object.entries({ state, session: r.session, workspace: r.workspace, email: r.email })) {
        const i = document.createElement("input")
        i.type = "hidden"; i.name = k; i.value = v ?? ""
        f.appendChild(i)
      }
      document.body.appendChild(f)
      f.submit()
    }
  },
}
export default page

if (!document.getElementById("lk-css")) {
  const s = document.createElement("style")
  s.id = "lk-css"
  s.textContent = `
.lk { max-width: 440px; margin: 14vh auto 0; padding: 28px; border-radius: 16px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 20px 40px -24px rgba(20,20,22,.25); text-align: center; }
.lk b { font-size: 17px; font-weight: 600; color: var(--ink); }
.lk p { margin: 10px 0 0; font-size: 14px; line-height: 1.55; color: var(--ink-3); }
.lk-go { margin-top: 20px; height: 40px; padding: 0 20px; border: 0; border-radius: 10px; background: var(--brand-fill, var(--ink)); color: var(--on-brand, #fff); font: 600 14px var(--sans); cursor: pointer; }
.lk-go:disabled { opacity: .5; }
.lk .lk-small { font-size: 12px; }
`
  document.head.append(s)
}
