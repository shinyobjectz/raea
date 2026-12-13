import { readFileSync } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"
import { scopeCss } from "./scope"

test("rules are confined to the scope; the document's own rules land on it; layers unwrapped; at-rules walked or kept", () => {
  const css = `@layer theme, base;
/* c */ :root, :host { --ink: white }
*, ::before { box-sizing: border-box }
html body .x, .y:has(a, b) > p { color: red }
@layer utilities { .p-4 { padding: 1rem } @media (width >= 40rem) { .sm\\:p-2 { padding: .5rem } } }
@keyframes spin { from { rotate: 0 } to { rotate: 1turn } }
@font-face { font-family: "G"; src: url("a,b.woff2") }
.a[title="x,{y}"] { content: "}" }`
  const out = scopeCss(css, ".dk")
  expect(out).not.toContain("@layer")
  expect(out).toContain(".dk,.dk{ --ink: white }")
  expect(out).toContain("*:is(.dk,.dk *),:is(.dk,.dk *)::before{")
  expect(out).toContain(".dk .x,.y:has(a, b):is(.dk,.dk *) > p{")
  expect(out).toContain(" .p-4:is(.dk,.dk *){ padding: 1rem } @media (width >= 40rem){ .sm\\:p-2:is(.dk,.dk *){")
  expect(out).toContain("@keyframes spin{ from { rotate: 0 } to { rotate: 1turn } }")
  expect(out).toContain('@font-face{ font-family: "G"; src: url("a,b.woff2") }')
  expect(out).toContain('.a[title="x,{y}"]:is(.dk,.dk *){ content: "}" }')
  expect(scopeCss("input::placeholder, a:hover:before, .b\\:c > d {x:1}", ".dk")).toBe('input:is(.dk,.dk *)::placeholder,a:hover:is(.dk,.dk *):before,.b\\:c:is(.dk,.dk *) > d{x:1}')
})

// a portal's box is a .dk-place too (places.tsx), and :root lands on it: a popover's wrapper as tall as the window put
// Settings' agent picker above the window (11-23)
test("places.css sizes and paints the pages' boxes only, never every portal's", () => {
  const css = scopeCss(readFileSync(path.join(import.meta.dirname, "places.css"), "utf8"), ".dk-place")
  const onEvery = [...css.matchAll(/(?:^|[{}])\s*(?:\/\*[\s\S]*?\*\/\s*)*\.dk-place\s*\{([^}]*)\}/g)].map((m) => m[1]).join(";")
  expect(onEvery).toContain("--ink:")
  expect(onEvery).not.toMatch(/(?:^|[;\s])(?:height|min-height|width|background|background-color|position|inset)\s*:/)
})
