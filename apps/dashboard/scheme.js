// raea cloud's dashboard in the dark on the web (Shane 11-24: dark mode as raea.app has it): the system's scheme by
// default, or Light or Dark picked from the avatar's menu, kept in this browser. The page's stylesheets got their dark
// twins at build (build.ts, through dark.js) and carry data-dark; the <style>s the modules add get theirs here as they
// arrive. A pick other than the system's turns each twin's media query on or off in place: "all, (dark)" always holds
// and "(dark) and (light)" never does, and both still say what they are, so the next pick finds them again.
// raea.app has its own (the window's scheme, v3/has.ts): this runs only on the web (app.js).
import { darken } from "/dark.js"

const KEY = "raea.scheme"
const DARK = "prefers-color-scheme: dark"
const MEDIA = { system: `(${DARK})`, dark: `all, (${DARK})`, light: `(${DARK}) and (prefers-color-scheme: light)` }
export const SCHEMES = [["system", "System"], ["light", "Light"], ["dark", "Dark"]]

export const scheme = () => {
  const v = localStorage.getItem(KEY)
  return v === "light" || v === "dark" ? v : "system"
}

/** every dark twin's media rule set for the pick, nested ones (a twin inside a width's @media) too */
function apply() {
  const want = MEDIA[scheme()]
  const walk = (rules) => {
    for (const r of rules) {
      if (r instanceof CSSMediaRule && r.media.mediaText.includes(DARK)) {
        if (r.media.mediaText !== want) r.media.mediaText = want
      } else if (r.cssRules) walk(r.cssRules)
    }
  }
  for (const s of document.styleSheets) {
    try { walk(s.cssRules) } catch {}
  }
  document.documentElement.style.colorScheme = scheme() === "system" ? "light dark" : scheme()
}

// the text each module <style> was turned to, so a style is turned once, and again only when its module rewrites it
const turned = new WeakMap()
function turnStyles() {
  for (const s of document.querySelectorAll("style")) {
    if (s.hasAttribute("data-dark")) continue
    const t = s.textContent ?? ""
    if (turned.get(s) === t) continue
    const d = darken(t)
    turned.set(s, d)
    if (d !== t) s.textContent = d
  }
  apply()
}

export function setScheme(v) {
  v === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v)
  apply()
}

export function install() {
  let queued = false
  const soon = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => { queued = false; turnStyles() })
  }
  // modules add their <style>s (and a <link> or two) to the head; a stylesheet <link> is turned at build and set here
  // once it has loaded
  new MutationObserver(soon).observe(document.head, { childList: true, subtree: true, characterData: true })
  document.head.addEventListener("load", soon, true)
  turnStyles()
}
