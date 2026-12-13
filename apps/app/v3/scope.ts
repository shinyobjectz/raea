// raea.app's React pages inside raea cloud's dashboard (docs/app-v3.md phase 2): their stylesheet (src/index.css, Tailwind
// with its preflight reset, and the feed's dark palette on :root) would restyle the whole dashboard, so every rule is
// confined to the pages' own boxes. Each selector's first compound must be the scope's box or inside it
// (".p-4:is(.dk-place,.dk-place *)", one class more specific than it was); one naming the document (:root, html, body,
// :host) becomes the scope itself, so the palette's variables are set on the box. @media and @supports blocks are
// walked into, @layer blocks unwrapped (scopeCss says why); @keyframes, @font-face and @property are kept as they are.

/** css with every rule confined to `scope` (a selector, e.g. ".dk-place") */
export function scopeCss(css: string, scope: string): string {
  let out = ""
  let i = 0
  const n = css.length
  while (i < n) {
    // a comment
    if (css.startsWith("/*", i)) {
      const end = css.indexOf("*/", i + 2)
      i = end < 0 ? n : end + 2
      continue
    }
    if (/\s/.test(css[i])) {
      out += css[i++]
      continue
    }
    // the prelude, to its "{" or ";" (strings and parentheses skipped over)
    let j = i
    let depth = 0
    for (; j < n; j++) {
      const c = css[j]
      if (c === '"' || c === "'") {
        const close = css.indexOf(c, j + 1)
        j = close < 0 ? n : close
      } else if (c === "(") depth++
      else if (c === ")") depth--
      else if (!depth && (c === "{" || c === ";" || c === "}")) break
    }
    const prelude = css.slice(i, j).trim()
    if (j >= n || css[j] === ";") {
      // @import, @charset; a layer order statement goes with the layers (below)
      if (!/^@layer\b/.test(prelude)) out += css.slice(i, Math.min(n, j + 1))
      i = j + 1
      continue
    }
    if (css[j] === "}") {
      i = j + 1
      continue
    }
    const body = block(css, j)
    const inner = css.slice(j + 1, body - 1)
    if (prelude.startsWith("@")) {
      const at = /^@([\w-]+)/.exec(prelude)?.[1] ?? ""
      // a layer's rules come out of it, in their order: the page they're confined to has its own unlayered rules
      // (the dashboard's bare `header {display: grid}`), and any unlayered rule beats every layered one, whatever its
      // specificity; out of their layers, confined (one class more specific), Tailwind's utilities win over those again
      if (at === "layer") out += scopeCss(inner, scope)
      else out += ["media", "supports", "container", "scope", "document"].includes(at) ? `${prelude}{${scopeCss(inner, scope)}}` : `${prelude}{${inner}}`
    } else out += `${scopeSelectors(prelude, scope)}{${inner}}`
    i = body
  }
  return out
}

/** the index just past the "}" closing the block whose "{" is at `open` */
function block(css: string, open: number): number {
  let depth = 0
  for (let k = open; k < css.length; k++) {
    const c = css[k]
    if (c === '"' || c === "'") {
      const close = css.indexOf(c, k + 1)
      k = close < 0 ? css.length : close
    } else if (css.startsWith("/*", k)) {
      const end = css.indexOf("*/", k + 2)
      k = end < 0 ? css.length : end + 1
    } else if (c === "{") depth++
    else if (c === "}" && --depth === 0) return k + 1
  }
  return css.length
}

/** each selector of a list (split at top-level commas) confined to the scope */
export function scopeSelectors(list: string, scope: string): string {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let k = 0; k < list.length; k++) {
    const c = list[k]
    if (c === "(" || c === "[") depth++
    else if (c === ")" || c === "]") depth--
    else if (c === "," && !depth) {
      parts.push(list.slice(from, k))
      from = k + 1
    }
  }
  parts.push(list.slice(from))
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((sel) => {
      // keyframe stops (from, to, 40%) never reach here: @keyframes is kept whole
      const doc = /^(:root|html|body|:host)\b/.exec(sel)
      if (doc) {
        const rest = sel.slice(doc[0].length)
        // "html body x", ":root.dark x": the document's part is the scope
        return `${scope}${rest.replace(/^(\s+(html|body)\b)+/, "")}`
      }
      return confine(sel, `:is(${scope},${scope} *)`)
    })
    .join(",")
}

/** the selector's first compound made to match only the scope's box or what's in it (a portal's box is marked as one:
 *  places.tsx), before any pseudo-element: ".p-4 > a" -> ".p-4:is(.s,.s *) > a", "::before" -> ":is(.s,.s *)::before" */
function confine(sel: string, is: string): string {
  let depth = 0
  let k = 0
  for (; k < sel.length; k++) {
    const c = sel[k]
    if (c === "(" || c === "[") depth++
    else if (c === ")" || c === "]") depth--
    else if (c === "\\") k++
    else if (!depth && (/\s/.test(c) || c === ">" || c === "+" || c === "~")) break
  }
  const first = sel.slice(0, k)
  // a pseudo-element ends the compound: the test goes before it
  let pe = -1
  depth = 0
  for (let m = 0; m < first.length; m++) {
    const c = first[m]
    if (c === "(" || c === "[") depth++
    else if (c === ")" || c === "]") depth--
    else if (c === "\\") m++
    else if (!depth && (first.startsWith("::", m) || /^:(before|after|first-line|first-letter)\b/.test(first.slice(m)))) {
      pe = m
      break
    }
  }
  return pe < 0 ? `${first}${is}${sel.slice(k)}` : `${first.slice(0, pe)}${is}${first.slice(pe)}${sel.slice(k)}`
}
