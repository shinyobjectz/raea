import { existsSync } from "node:fs"
import { expect, test as always } from "vitest"

// dark.ts is the dashboard's own module, read from the checkout beside this app: without one there is nothing to test
const here = existsSync(new URL("../../site/cloud/board-simple/dark.js", import.meta.url))
const { darken, turnDeclaration } = here ? await import("./dark") : ({} as typeof import("./dark"))
const test = always.skipIf(!here)

test("a colour turns by its role: ink inverts, a surface steps down, a tint keeps its hue, what's dark or a brand stays", () => {
  expect(turnDeclaration("color", "#141416")).toMatch(/^#[d-f]/)
  expect(turnDeclaration("color", "#fff")).toBe(null)
  expect(turnDeclaration("background", "#fff")).toBe("#1f1f22")
  expect(turnDeclaration("background", "rgba(20,20,22,.05)")).toBe("rgba(255,255,255,0.07)")
  expect(turnDeclaration("background", "#f0612e")).toBe(null)
  expect(turnDeclaration("background", "#000")).toMatch(/^#1a1a1a$/)
  expect(turnDeclaration("box-shadow", "0 1px 2px rgba(20,20,22,.2)")).toBe("0 1px 2px rgba(0,0,0,0.44)")
  expect(turnDeclaration("background", "#fdeae2")).toMatch(/^#[2-4]/)
  expect(turnDeclaration("background", 'url("x.svg#fff")')).toBe(null)
  expect(turnDeclaration("width", "10px")).toBe(null)
  expect(turnDeclaration("--page", "#f9f7f3")).toBe("#141416")
})

test("each rule's dark twin comes straight after it, inside its own @media; keyframes and dark rules stay as they are", () => {
  const css = darken("a{color:#141416;width:1px}/* x */ b, c:hover{background:#fff}@media (max-width: 9px){d{color:#000}}@keyframes k{from{color:#000}}@media (prefers-color-scheme: dark){e{color:#000}}f{width:2px}")
  expect(css).toMatch(/^a\{color:#141416;width:1px\}@media \(prefers-color-scheme: dark\)\{a\{color:#[0-9a-f]{6}\}\}/)
  expect(css).toContain("b, c:hover{background:#fff}@media (prefers-color-scheme: dark){b, c:hover{background:#1f1f22}}")
  expect(css).toMatch(/@media \(max-width: 9px\)\{d\{color:#000\}@media \(prefers-color-scheme: dark\)\{d\{/)
  expect(css).toContain("@keyframes k{from{color:#000}}@media (prefers-color-scheme: dark){e{color:#000}}f{width:2px}")
})

test("white words on the ink are the ground's colour in the dark", () => {
  const dark = (css: string) => /dark\)\{[^{]*\{([^}]*)\}/.exec(darken(css))?.[1]
  expect(dark(".a{background:var(--ink, #141416);color:#fff}")).toContain("color:#141416")
  expect(dark(".a{background:var(--ink)}")).toBe("color:#141416")
  expect(dark(".a{color:var(--bg, #fff);background:var(--ink)}")).toContain("color:#141416")
  // its own words are right already, or the fill isn't the ink
  expect(dark(".a{background:var(--ink);color:var(--card, #fff)}") ?? "").not.toContain("color:#141416")
  expect(dark(".a{background:var(--ink-3);color:#fff}") ?? "").not.toContain("color:#141416")
  expect(dark(".a{border-color:var(--ink);color:#fff}") ?? "").not.toContain("color:#141416")
})
