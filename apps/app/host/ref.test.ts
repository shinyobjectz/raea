// Copy reference's line (host/ref.ts): what a thing is, its name and id, and the project and workspace it's in, so any
// agent knows which it is. Without a workspace no place is looked up, so these need no raea.root.
import { describe, expect, it } from "vitest"
import { refOf } from "./ref.ts"

describe("refOf", () => {
  it("names a feed item by its id inside its project", async () => {
    expect(await refOf({ kind: "feed item", name: "Hero cut", id: "i-acp-1", project: "p-launch", projectName: "Launch" })).toBe(
      'raea feed item "Hero cut" (i-acp-1) in project "Launch" (p-launch)',
    )
  })
  it("keeps quotes and line breaks in a name from breaking the line", async () => {
    expect(await refOf({ kind: "project", name: 'The "big"\n one', id: "p-big" })).toBe("raea project \"The 'big' one\" (p-big)")
  })
  it("names a thing with no name or a strange kind plainly", async () => {
    expect(await refOf({ kind: "<agent>", id: "a-1" })).toBe("raea agent (a-1)")
    expect(await refOf({} as never)).toBe("raea thing")
  })
})
