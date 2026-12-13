// CSS :has() in raea's window (docs/app-v3.md). Blitz's style parser drops any rule with :has(), but the page's DOM
// (sdk/ui's selectors) matches it. So each `X:has(A)` in a stylesheet becomes `X[data-has-N]`, and the page marks the
// elements X that have A (watch(): on every change, the candidates X re-checked with el.matches). `:not(:has(A))`
// becomes `:not([data-has-N])` the same way. Used by build.mjs on app.css and at runtime on the dashboard's own <style>s.

export interface HasRule {
  n: number
  /** the compound the :has hangs on (".rv-cmedia", "#panel", "*" when bare) */
  on: string
  /** the full test, e.g. ".rv-cmedia:has(video:not(.on))" */
  test: string
}

const STOP = new Set([" ", "\n", "\t", ",", "{", "}", ">", "+", "~", "("])

/** css with every :has() replaced by a data attribute, and the rules that set them; `known` shares numbering */
export function rewriteHas(css: string, known: Map<string, HasRule> = new Map()): { css: string; rules: HasRule[] } {
  let out = ""
  let i = 0
  for (;;) {
    const at = css.indexOf(":has(", i)
    if (at < 0) break
    // the argument, to its balanced ")"
    let depth = 1, j = at + 5
    for (; j < css.length && depth; j++) depth += css[j] === "(" ? 1 : css[j] === ")" ? -1 : 0
    const arg = css.slice(at + 5, j - 1)
    // inside :not( ... )? the compound is the one before ":not("
    const inNot = css.slice(Math.max(0, at - 5), at) === ":not("
    let k = inNot ? at - 5 : at
    while (k > 0 && !STOP.has(css[k - 1])) k--
    const on = css.slice(k, inNot ? at - 5 : at).trim() || "*"
    const test = `${on}:has(${arg})`
    let r = known.get(test)
    if (!r) known.set(test, (r = { n: known.size, on, test }))
    out += css.slice(i, at) + `[data-has-${r.n}]`
    i = j
  }
  return { css: out + css.slice(i), rules: [...known.values()] }
}

/** keeps the data-has-N marks right as the page changes, and rewrites <style>s added with :has() in them */
export function watch(known: Map<string, HasRule>, turn?: (css: string) => string) {
  let queued = false
  const mark = () => {
    queued = false
    for (const s of document.querySelectorAll("style")) {
      const t = s.textContent ?? ""
      if (t.includes(":has(")) s.textContent = rewriteHas(t, known).css
      // a module's own colours get their dark twins too (dark.ts)
      if (turn && !s.hasAttribute("data-dark")) {
        s.setAttribute("data-dark", "")
        const now = s.textContent ?? ""
        const turned = turn(now)
        if (turned !== now) s.textContent = turned
      }
    }
    for (const r of known.values()) {
      const attr = `data-has-${r.n}`
      let els: Element[]
      try {
        els = [...document.querySelectorAll(r.on === "*" ? `[${attr}]` : r.on)]
      } catch {
        continue
      }
      for (const el of els) {
        let yes = false
        try {
          yes = el.matches(r.test)
        } catch {}
        if (yes !== el.hasAttribute(attr)) yes ? el.setAttribute(attr, "") : el.removeAttribute(attr)
      }
    }
  }
  const soon = () => {
    if (queued) return
    queued = true
    setTimeout(mark, 0)
  }
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] })
  soon()
}
