// Live Simplified Chinese / English localization for raea's classic dashboard, /next app, and desktop v3.
// Follows scheme.js: one browser preference (raea.lang: system | zh | en) plus ?lang=zh|en|system, auto-detecting
// from browser and OS/system locale by default, with lossless DOM translation so switching zh <-> en never corrupts text.
import { ZH_EXACT, ZH_PATTERNS } from "./lang-zh.js"

const KEY = "raea.lang"
const ATTRS = ["placeholder", "title", "aria-label"]
const SKIP = 'script, style, code, pre, kbd, textarea, [contenteditable="true"], [contenteditable=""], [data-no-i18n]'

export const LOCALES = [["system", "System"], ["zh", "简体中文"], ["en", "English"]]

const validLocale = (v) => v === "zh" || v === "en"
const validPref = (v) => v === "system" || validLocale(v)
const isZhTag = (tag) => typeof tag === "string" && /^zh(?:[-_]|$)/i.test(tag.trim())

let currentPref = null
let queryChecked = false
const listeners = new Set()

function storageRead() {
  if (typeof localStorage === "undefined") return null
  try {
    return localStorage.getItem(KEY)
  } catch (err) {
    console.warn("raea: lang storage read failed", err)
    return null
  }
}

function storageWrite(v) {
  if (typeof localStorage === "undefined") return false
  try {
    if (v === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, v)
    return true
  } catch (err) {
    console.warn("raea: lang storage write failed", err)
    return false
  }
}

/** Auto-detect locale from browser languages first, then OS/system locale via Intl. */
export function detectLang(env) {
  const nav = env && "languages" in env || env && "language" in env ? env : typeof navigator !== "undefined" ? navigator : null
  const browserTags = [...(Array.isArray(nav?.languages) ? nav.languages : []), nav?.language].filter((t) => typeof t === "string" && t.trim())
  if (browserTags.length && isZhTag(browserTags[0])) return "zh"
  let systemTag = env && "systemLocale" in env ? env.systemLocale : null
  if (systemTag == null && typeof Intl !== "undefined") {
    try {
      systemTag = Intl.DateTimeFormat().resolvedOptions().locale
    } catch (err) {
      console.warn("raea: system locale lookup failed", err)
      systemTag = null
    }
  }
  if (isZhTag(systemTag)) return "zh"
  if (browserTags.some(isZhTag)) return "zh"
  return "en"
}

function readQuery() {
  if (queryChecked || typeof location === "undefined") return null
  queryChecked = true
  try {
    const q = new URLSearchParams(location.search).get("lang")
    if (validPref(q)) {
      currentPref = q
      storageWrite(q)
      return q
    }
  } catch (err) {
    console.warn("raea: lang query parse failed", err)
    return null
  }
  return null
}

/** Stored preference: "system" (follow browser/OS), "zh", or "en". */
export function langPref() {
  const q = readQuery()
  if (q) return q
  const saved = storageRead()
  if (validLocale(saved)) return saved
  if (validPref(currentPref)) return currentPref
  return "system"
}

/** Active resolved locale: "zh" or "en". */
export function lang() {
  const pref = langPref()
  return pref === "system" ? detectLang() : pref
}

export function translate(text, to = lang()) {
  if (to !== "zh" || typeof text !== "string" || !text) return text
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  if (!m || !m[2]) return text
  const [, lead, core, trail] = m
  const norm = core.includes("’") ? core.replaceAll("’", "'") : core
  const exact = ZH_EXACT[core] ?? (norm !== core ? ZH_EXACT[norm] : undefined)
  if (exact !== undefined) return lead + exact + trail
  for (const [re, rep] of ZH_PATTERNS) {
    if (re.test(norm)) {
      const out = norm.replace(re, rep)
      if (out !== norm) return lead + out + trail
    }
  }
  return text
}

export function onLang(fn) {
  if (typeof fn !== "function") return () => {}
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

const originText = new WeakMap()
const lastText = new WeakMap()
const originAttr = new WeakMap()
const lastAttr = new WeakMap()
const roots = new Map()
let applying = false
let systemHooked = false

const skipElement = (el) => !el || typeof el.closest !== "function" || !!el.closest(SKIP)
const skipText = (node) => !node?.parentElement || skipElement(node.parentElement)

function applyText(node, to) {
  if (skipText(node)) return
  const cur = node.nodeValue ?? ""
  if (!originText.has(node) || (lastText.has(node) && cur !== lastText.get(node))) originText.set(node, cur)
  const src = originText.get(node)
  const next = to === "zh" ? translate(src, "zh") : src
  lastText.set(node, next)
  if (cur !== next) node.nodeValue = next
}

function applyAttr(el, attr, to) {
  if (skipElement(el)) return
  if (!el.hasAttribute(attr)) {
    originAttr.get(el)?.delete(attr)
    lastAttr.get(el)?.delete(attr)
    return
  }
  const cur = el.getAttribute(attr) ?? ""
  let orig = originAttr.get(el)
  if (!orig) { orig = new Map(); originAttr.set(el, orig) }
  let last = lastAttr.get(el)
  if (!last) { last = new Map(); lastAttr.set(el, last) }
  if (!orig.has(attr) || (last.has(attr) && cur !== last.get(attr))) orig.set(attr, cur)
  const src = orig.get(attr)
  const next = to === "zh" ? translate(src, "zh") : src
  last.set(attr, next)
  if (cur !== next) el.setAttribute(attr, next)
}

function walkSubtree(node, to) {
  if (!node) return
  if (node.nodeType === 3) { applyText(node, to); return }
  if (node.nodeType !== 1 && node.nodeType !== 11) return
  if (node.nodeType === 1) {
    if (skipElement(node)) return
    for (const attr of ATTRS) if (node.hasAttribute(attr)) applyAttr(node, attr, to)
  }
  for (let child = node.firstChild; child; child = child.nextSibling) walkSubtree(child, to)
}

function syncHtmlLang(v) {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = v === "zh" ? "zh-CN" : "en"
  }
}

function runApplying(fn) {
  applying = true
  try { fn() } finally {
    for (const obs of roots.values()) obs.takeRecords()
    applying = false
  }
}

function applyAll(to = lang()) {
  syncHtmlLang(to)
  if (!roots.size) return
  runApplying(() => {
    for (const [root, obs] of [...roots.entries()]) {
      if (!root.isConnected) { obs.disconnect(); roots.delete(root); continue }
      walkSubtree(root, to)
    }
  })
}

function notify(resolved, pref) {
  for (const fn of [...listeners]) {
    try {
      fn(resolved, pref)
    } catch (err) {
      console.warn("raea: lang listener failed", err)
    }
  }
}

export function setLang(v) {
  if (!validPref(v)) return lang()
  const prevPref = langPref()
  const prevResolved = lang()
  queryChecked = true
  currentPref = v
  storageWrite(v)
  const nextResolved = lang()
  syncHtmlLang(nextResolved)
  if (prevResolved !== nextResolved) applyAll(nextResolved)
  if (prevPref !== v || prevResolved !== nextResolved) notify(nextResolved, v)
  return nextResolved
}

export function installLang(root = typeof document !== "undefined" ? document.body : null) {
  syncHtmlLang(lang())
  if (!systemHooked && typeof addEventListener === "function") {
    systemHooked = true
    addEventListener("languagechange", () => {
      if (langPref() !== "system") return
      const next = lang()
      applyAll(next)
      notify(next, "system")
    })
  }
  if (!root || typeof MutationObserver === "undefined") return
  if (roots.has(root)) {
    runApplying(() => walkSubtree(root, lang()))
    return
  }
  const dirtyNodes = new Set()
  const dirtyAttrs = new Map()
  let queued = false

  const flush = () => {
    queued = false
    const to = lang()
    runApplying(() => {
      for (const [el, names] of dirtyAttrs) {
        if (!el.isConnected) continue
        for (const attr of names) applyAttr(el, attr, to)
      }
      dirtyAttrs.clear()
      for (const n of dirtyNodes) if (n.isConnected) walkSubtree(n, to)
      dirtyNodes.clear()
    })
  }

  const obs = new MutationObserver((records) => {
    if (applying) return
    for (const r of records) {
      if (r.type === "characterData") dirtyNodes.add(r.target)
      else if (r.type === "attributes" && r.attributeName) {
        let names = dirtyAttrs.get(r.target)
        if (!names) { names = new Set(); dirtyAttrs.set(r.target, names) }
        names.add(r.attributeName)
      } else if (r.type === "childList") {
        for (const n of r.addedNodes) dirtyNodes.add(n)
      }
    }
    if (!queued && (dirtyNodes.size || dirtyAttrs.size)) {
      queued = true
      queueMicrotask(flush)
    }
  })

  roots.set(root, obs)
  obs.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  runApplying(() => walkSubtree(root, lang()))
}
