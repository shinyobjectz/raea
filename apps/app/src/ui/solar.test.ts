// The Solar set for marks (solar.tsx): a body drawn as React elements, keeping only drawing tags and attributes, and
// the search over the names.
import { isValidElement, type ReactElement } from "react"
import { describe, expect, it } from "vitest"
import { findIcons, svgBody } from "./solar"

type El = ReactElement<Record<string, unknown> & { children?: unknown }>

describe("svgBody", () => {
  it("draws a Solar body as nested elements with React's attribute names", () => {
    const [g] = svgBody('<g fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12h20"/><circle cx="12" cy="12" r="3"/></g>') as El[]
    expect(isValidElement(g)).toBe(true)
    expect(g.type).toBe("g")
    expect(g.props).toMatchObject({ fill: "none", stroke: "currentColor", strokeWidth: "1.5" })
    const kids = g.props.children as El[]
    expect(kids.map((k) => k.type)).toEqual(["path", "circle"])
    expect(kids[1].props).toMatchObject({ cx: "12", cy: "12", r: "3" })
  })
  it("skips what isn't drawing: scripts, handlers, foreign objects and what's inside them", () => {
    const out = svgBody('<script>alert(1)</script><path d="M0 0" onclick="x()"/><foreignObject><path d="M1 1"/></foreignObject>') as (El | null)[]
    const drawnEls = out.filter(Boolean) as El[]
    expect(drawnEls).toHaveLength(1)
    expect(drawnEls[0].type).toBe("path")
    expect(drawnEls[0].props.onclick).toBeUndefined()
  })
})

describe("findIcons", () => {
  const names = ["folder", "folder-with-files", "music-note", "user-rounded", "users-group-rounded"]
  it("matches every word, in the list's order", () => {
    expect(findIcons(names, "folder files", 10)).toEqual(["folder-with-files"])
    expect(findIcons(names, "rounded", 10)).toEqual(["user-rounded", "users-group-rounded"])
  })
  it("gives the first `limit` for no query", () => {
    expect(findIcons(names, "  ", 2)).toEqual(["folder", "folder-with-files"])
  })
})
