import { expect, test } from "vitest"
import { parseDrawing } from "./parse"

// docs/avatars.md: a drawing is shapes and nothing else. What would run or reach out is refused by name; what's only
// unsupported is left out, so an exported drawing works as it comes.

const svg = (inner: string, box = "0 0 100 100") => `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`

test("shapes, gradients and named parts are kept; style is read as attributes; titles, classes and editors' attributes are left out", () => {
  const d = parseDrawing(svg(`<title>me</title><metadata><x/></metadata><g data-part="head" class="h" inkscape:label="Head"><circle cx="50" cy="50" r="30" style="fill:{base};stroke:#000;cursor:pointer"/></g>`))
  expect(d.parts).toEqual(new Set(["head"]))
  expect(d.tinted).toBe(true)
  expect(d.kids).toEqual([{ tag: "g", attrs: { "data-part": "head" }, kids: [{ tag: "circle", attrs: { cx: "50", cy: "50", r: "30", fill: "{base}", stroke: "#000" }, kids: [] }] }])
})

test.each([
  ["a script", `<script>alert(1)</script>`, /<script>/],
  ["a foreign object", `<foreignObject><div/></foreignObject>`, /<foreignObject>/],
  ["an image", `<image href="https://x.y/a.png"/>`, /<image>/],
  ["a handler", `<circle r="4" onclick="x()"/>`, /onclick \(a handler\)/],
  ["an outside link in a fill", `<rect fill="url(https://x.y/#a)"/>`, /links outside/],
  ["an outside use", `<use href="https://x.y/a.svg#b"/>`, /links outside/],
  ["javascript in an href", `<use href="javascript:x()"/>`, /javascript/],
  ["a part the rig doesn't move", `<g data-part="tail"/>`, /isn't a part the rig moves/],
  ["a part twice", `<g data-part="head"/><g data-part="head"/>`, /on two elements/],
  ["a colour that isn't a tone's", `<circle fill="{gold}"/>`, /not a tone colour/],
])("%s is refused, naming it", (_what, inner, why) => {
  expect(() => parseDrawing(svg(inner))).toThrow(why)
})

test("a drawing is one <svg> in a 100 x 100 box, of a size a page can draw", () => {
  expect(() => parseDrawing("<g/>")).toThrow(/one <svg>/)
  expect(() => parseDrawing(svg("", "0 0 24 24"))).toThrow(/viewBox is "0 0 100 100"/)
  expect(() => parseDrawing(svg("<path/>".repeat(1600)))).toThrow(/more than 1500 elements/)
  expect(() => parseDrawing(" ".repeat(64_001))).toThrow(/under 64000/)
})

test("entities in values are read as what they say", () => {
  expect(parseDrawing(svg(`<path d="M0 0 L10&#32;10"/>`)).kids[0].attrs.d).toBe("M0 0 L10 10")
})
