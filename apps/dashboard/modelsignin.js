// Settings › Models' sign-ins (settings.js): Claude by claude.com's code, a link or a pasted key; Gemini in the agent VM's own
// browser (googlesignin.js), by Google's pasted address, or a Gemini key; Codex by OpenAI's device code or an OpenAI key
// (Shane: "antigravity + claude + codex/chatgpt login"). Each is kept by the API (harness/claude.ts) after one
// short turn on it answers. `h` is the page's: act(fn, said) runs a change and reloads, load() reloads.
import { ask, form, choose, flow, toast, icon, claudeLogo, geminiLogo } from "/ui.js"
import { api } from "/app.js"
import { sharingWords, usd } from "/modelcost.js"
export { monthRows, subscriptionWords } from "/modelcost.js"

/** the tab a sign-in opens in, while the agent VM starts it (it can take a few seconds): the provider's mark in a turning
 *  ring and what's happening, in the dashboard's type and colours, light or dark; it goes on to claude.com or Google
 *  once the sign-in is ready. Opened on the click, as Safari blocks a tab opened after an await */
function connectingTab(who) {
  const tab = window.open("about:blank", "_blank")
  if (!tab) return null
  tab.opener = null
  const p = who === "google" ? { name: "Gemini", site: "Google", mark: geminiLogo(30) } : { name: "Claude", site: "claude.com", mark: claudeLogo(30) }
  const font = `${location.origin}/fonts/geist.woff2`
  tab.document.open()
  tab.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connecting ${p.name}…</title><meta name="color-scheme" content="light dark"><style>
@font-face{font-family:Geist;src:url(${font}) format("woff2");font-weight:100 900;font-display:swap}
:root{--page:#f9f7f3;--card:#fff;--ink:#141416;--ink-3:#75747b;--line:#e6e5e1;--ring:#141416}
@media (prefers-color-scheme:dark){:root{--page:#121214;--card:#1c1c1f;--ink:#f3f2ef;--ink-3:#9a99a0;--line:#2c2c30;--ring:#f3f2ef}}
*{agent VM-sizing:border-agent VM}html,body{height:100%;margin:0}
body{display:grid;place-items:center;background:var(--page);color:var(--ink);font:15px/1.5 Geist,ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{display:grid;justify-items:center;gap:22px;padding:32px;text-align:center}
.mark{position:relative;width:88px;height:88px;display:grid;place-items:center}
.tile{width:60px;height:60px;border-radius:18px;background:var(--card);border:1px solid var(--line);display:grid;place-items:center;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.06);animation:breathe 2.4s ease-in-out infinite}
.ring{position:absolute;inset:0;animation:spin 1.1s linear infinite}
.ring circle{fill:none;stroke-width:2;stroke-linecap:round}
.ring .track{stroke:var(--line)}.ring .arc{stroke:var(--ring);stroke-dasharray:70 207}
h1{margin:0;font-size:20px;font-weight:600;letter-spacing:-.01em}
p{margin:6px 0 0;color:var(--ink-3);min-height:1.5em;transition:opacity .3s}
.brand{position:fixed;bottom:22px;left:0;right:0;text-align:center;color:var(--ink-3);font-size:12.5px;letter-spacing:.02em}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes breathe{50%{transform:scale(.96)}}
@media (prefers-reduced-motion:reduce){.ring,.tile{animation:none}}
</style></head><body><main role="status" aria-live="polite">
<div class="mark"><svg class="ring" viewBox="0 0 88 88" aria-hidden="true"><circle class="track" cx="44" cy="44" r="43"/><circle class="arc" cx="44" cy="44" r="43"/></svg><div class="tile">${p.mark}</div></div>
<div><h1>Connecting ${p.name}</h1><p id="say">Starting a secure sign-in…</p></div>
</main><div class="brand">raea cloud</div></body></html>`)
  tab.document.close()
  // what it says while it waits: the agent VM is starting the sign-in, then it's on its way to the provider
  const lines = [[2500, `Getting ${p.site}'s sign-in ready…`], [7000, "Almost there. This can take a few seconds."], [16000, "Still working on it. Keep this tab open."]]
  for (const [ms, line] of lines) setTimeout(() => { try { const el = tab.document.getElementById("say"); if (el) el.textContent = line } catch {} }, ms)
  return tab
}

export function connectClaude(h) {
  return flow(async () => {
    const how = await choose({ title: "Connect Claude", body: "A Claude Pro or Max plan, or an Anthropic API key", options: [
      { value: "me", icon: icon("claude"), label: "Sign in myself", hint: "Then paste its code here" },
      { value: "link", icon: icon("send"), label: "Send someone a link", hint: "For whoever has it" },
      { value: "key", icon: icon("key"), label: "Paste a key", hint: "sk-ant-api03-…, or a token from claude setup-token" },
    ] })
    if (how === "key") {
      const v = await form({ title: "Anthropic API key", fields: [{ key: "key", label: "Key", type: "line", required: true, placeholder: "sk-ant-api03-… or sk-ant-oat01-…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Claude", required: false }], ok: "Connect" })
      if (v) await h.act(() => api("/v1/settings/models", { method: "POST", body: JSON.stringify({ ...v, key: v.key.trim() }) }), "Claude connected")
      return
    }
    if (how === "link") {
      // the link is the next step, to copy: it works once, so it's never only on the clipboard
      try { const l = await api("/v1/settings/models/claude/links", { method: "POST", body: "{}" }); await ask({ title: "Send this link", body: "It works once, for a while.", reveal: l.url, ok: "Done" }) } catch (e) { toast(`Couldn't: ${e.message}`) }
      return
    }
    if (how !== "me") return
    // the tab is opened now, on the click (Safari blocks one opened after the agent VM answers), and pointed at claude.com
    // once the sign-in has started; if it was blocked anyway, the next step has the link as a button
    const tab = connectingTab("claude")
    try {
      const si = await api("/v1/settings/models/claude/sign-in", { method: "POST", body: "{}" })
      if (tab && !tab.closed) tab.location.href = si.url
      const v = await form({
        title: "Paste the code",
        body: { text: "Copy the code claude.com shows.", link: { href: si.url, label: tab && !tab.closed ? "Open claude.com again" : "Open claude.com", icon: icon("claude") } },
        fields: [{ key: "code", label: "Code", type: "line", required: true, placeholder: "Paste the code from claude.com" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Claude", required: false }],
        ok: "Connect",
      })
      if (!v) return
      v.code = v.code.trim()
      await h.act(() => api(`/v1/settings/models/claude/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(v) }), "Claude connected")
    } catch (e) { tab?.close(); toast(`Couldn't start the sign-in: ${e.message}`) }
  })
}
/** what a Google account's check found: whether Gemini 4 Neon is among the models Google offers it */
export const neonOf = (ms) => (ms.some((m) => /neon/i.test(`${m.id} ${m.name}`)) ? "Gemini 4 Neon available" : `${ms.length} models, no Neon`)

/** while the Google sign-in waits for its address: the tab's title says so (it's the tab they come back to), the field
 *  takes focus when they do, and a pasted address that has Google's code in it is sent at once, with no button to find */
function waitForAddress() {
  const was = document.title
  document.title = "Paste the Google address · raea cloud"
  const input = () => document.getElementById("sh-f0")
  const onFocus = () => input()?.focus()
  const onPaste = (e) => {
    const box = input()
    if (!box || e.target !== box) return
    const text = (e.clipboardData?.getData("text") ?? "").trim()
    if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\/?\S*[?&]code=/.test(text)) return
    e.preventDefault()
    box.value = text
    box.dispatchEvent(new Event("input", { bubbles: true }))
    setTimeout(() => box.form?.requestSubmit(), 0)
  }
  window.addEventListener("focus", onFocus)
  document.addEventListener("paste", onPaste, true)
  return { done() { document.title = was; window.removeEventListener("focus", onFocus); document.removeEventListener("paste", onPaste, true) } }
}

export function connectGemini(h) {
  return flow(async () => {
    const how = await choose({ title: "Connect Gemini", body: "A Google AI subscription, or a key from Google AI Studio", options: [
      { value: "google", icon: icon("gemini"), label: "Sign in with Google", hint: "Google One AI Pro or Ultra" },
      { value: "key", icon: icon("key"), label: "Paste a Gemini API key", hint: "AIza…, billed by Google" },
    ] })
    if (how === "key") {
      const v = await form({ title: "Gemini API key", fields: [{ key: "key", label: "Key", type: "line", required: true, placeholder: "AIza…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Gemini", required: false }], ok: "Connect" })
      if (v) await h.act(() => api("/v1/settings/models", { method: "POST", body: JSON.stringify({ ...v, key: v.key.trim() }) }), "Gemini connected")
      return
    }
    if (how !== "google") return
    // in raea cloud's own browser, shown here (googlesignin.js): nothing to copy or paste. An agent VM without one falls
    // back to the person's browser and the pasted address, below
    const { googleScreen } = await import("/googlesignin.js")
    const made = await googleScreen()
    if (!made) return
    if (!made.fallback) { toast("Gemini connected"); h.load(); return }
    const si = made.fallback
    // as with Claude: the tab opens on the click, and goes to Google once the agent VM has a sign-in for it
    const tab = connectingTab("google")
    let back
    try {
      if (tab && !tab.closed) tab.location.href = si.url
      back = waitForAddress()
      const v = await form({
        title: "Paste the address",
        body: { text: "1. Approve on Google. 2. You land on a page saying 127.0.0.1 refused to connect. That's expected: Google sent its code to that address. 3. Copy the whole address from that tab's address bar (it starts http://127.0.0.1) and paste it here. It connects as soon as it's pasted.", link: { href: si.url, label: tab && !tab.closed ? "Open Google again" : "Open Google", icon: icon("gemini") } },
        fields: [{ key: "address", label: "Address", type: "line", required: true, placeholder: "http://127.0.0.1:…/?state=…&code=…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Gemini", required: false }],
        ok: "Connect",
      })
      back.done()
      if (!v) return
      v.address = v.address.trim()
      await h.act(() => api(`/v1/settings/models/google/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(v) }), "Gemini connected")
    } catch (e) { back?.done(); tab?.close(); toast(`Couldn't start the sign-in: ${e.message}`) }
  })
}
/** ChatGPT's Security settings, where an account turns on device code sign-in (raea cloud's link page links it too:
 *  raea-platform harness/claude.ts CHATGPT_SECURITY) */
export const CHATGPT_SECURITY = "https://chatgpt.com/#settings/Security"

/** raea cloud's code for ChatGPT refusing Codex's device code because the account has device code sign-in off */
export const DEVICE_CODE_OFF = "device_code_sign_in_off"

/** the step that says where to turn device code sign-in on; resolves true when they press Connect again */
async function turnOnDeviceCodes() {
  const again = await form({
    title: "Turn on device code sign-in",
    body: { text: "ChatGPT turned the sign-in down because device code sign-in is off for your account. Open ChatGPT's Security settings, turn on device code sign-in for Codex, then come back and press Connect again.", link: { href: CHATGPT_SECURITY, label: "Open ChatGPT's Security settings", icon: icon("openai") } },
    ok: "Connect again",
    back: false,
  })
  return !!again
}

/** Codex on a ChatGPT plan, by Codex's own device code (the agent VM runs `codex login --device-auth`): the person opens
 *  OpenAI's page, signs in and types the code shown here, and it connects once they have; or an OpenAI API key. A
 *  ChatGPT account with device code sign-in off is told where to turn it on, and can start again from there */
export function connectCodex(h) {
  return flow(async () => {
    const how = await choose({ title: "Connect Codex", body: "A ChatGPT plan (Plus, Pro or Business), or an OpenAI API key", options: [
      { value: "chatgpt", icon: icon("openai"), label: "Sign in with ChatGPT", hint: "Type a code on OpenAI's page" },
      { value: "key", icon: icon("key"), label: "Paste an OpenAI API key", hint: "sk-…, billed by OpenAI" },
    ] })
    if (how === "key") {
      const v = await form({ title: "OpenAI API key", fields: [{ key: "key", label: "Key", type: "line", required: true, placeholder: "sk-…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Codex", required: false }], ok: "Connect" })
      if (v) await h.act(() => api("/v1/settings/models", { method: "POST", body: JSON.stringify({ ...v, key: v.key.trim() }) }), "Codex connected")
      return
    }
    if (how !== "chatgpt") return
    while (await codexSignIn(h)) {}
  })
}

/** one ChatGPT sign-in: its code shown, then waited for; true when it's to start again (device code sign-in was off and
 *  they've turned it on) */
async function codexSignIn(h) {
  let si
  try { si = await api("/v1/settings/models/codex/sign-in", { method: "POST", body: "{}" }) } catch (e) {
    if (e?.code === DEVICE_CODE_OFF) return turnOnDeviceCodes()
    toast(`Couldn't start the sign-in: ${e.message}`)
    return false
  }
  const v = await form({
    title: "Enter this code on OpenAI's page",
    body: { text: `1. Open OpenAI's page and sign in with the ChatGPT account the agents should run on. 2. Type this code: ${si.code} (it lasts 15 minutes). 3. Come back and press Connect.`, link: { href: si.url, label: "Open OpenAI's page", icon: icon("openai") } },
    fields: [{ key: "label", label: "Call it", type: "line", placeholder: "Our Codex", required: false }],
    ok: "Connect",
  })
  if (!v) return false
  // the agent VM waits up to 25 s a call for the sign-in to land; asked again until it has (the code's 15 minutes at most)
  let off = false
  await h.act(async () => {
    for (let i = 0; i < 40; i++) {
      let r
      try { r = await api(`/v1/settings/models/codex/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(v) }) } catch (e) {
        if (e?.code !== DEVICE_CODE_OFF) throw e
        off = true
        return
      }
      if (!r.pending) return toast("Codex connected")
      toast("Waiting for OpenAI: finish signing in on its page")
    }
    throw new Error("the sign-in wasn't finished on OpenAI's page")
  })
  return off && turnOnDeviceCodes()
}

/** Settings › Models' Subscription…: what a sign-in's subscription is: one of its vendor's (the zoo's), a price of its
 *  own, or (once one is set) back to what its sign-in says it's on */
export async function chooseSubscription(m, h) {
  // a subscription connected in other workspaces too has one tier: set here, it's set there
  const shared = m.sharing?.known && m.sharing.workspaces?.length
  const d = m.subscription?.detected
  const v = await choose({ title: "Its subscription", body: `Its month's price is split over the runs on it, by what each would cost at API prices${shared ? `. It's ${sharingWords(m)}: what you set here is set there too` : ""}`, options: [
    ...(m.subscriptions ?? []).map((s) => ({ value: s.id, label: s.name, hint: `${usd(s.usd_month)} a month${d?.id === s.id ? ", as its sign-in says" : ""}` })),
    { value: "own", label: "Another price", hint: "Dollars a month" },
    ...(m.subscription?.source === "set" ? [{ value: "sign-in", label: "As its sign-in says", hint: d?.name ? d.name : "Its plan couldn't be read: assumed until it can" }] : []),
  ] })
  if (!v) return
  let body = { subscription: v === "sign-in" ? null : v, usd_month: null }
  if (v === "own") {
    const f = await form({ title: "Its price", fields: [{ key: "usd", label: "Dollars a month", type: "line", required: true, placeholder: "200" }], ok: "Save" })
    const n = parseFloat(f?.usd ?? "")
    if (!f || !(n >= 0)) return
    body = { usd_month: n }
  }
  await h.act(() => api(`/v1/settings/models/${m.id}`, { method: "PATCH", body: JSON.stringify(body) }), "Subscription saved")
}
