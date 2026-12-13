// feed_post's read items as the host reads their files (hub.ts readPost): a NAME.script.ts through raea spec, checked
// against core/brief's Script schema, or a Markdown document's text.
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { hasRaea } from "../has-raea.ts"
import { readPost } from "./hub.ts"

const dir = mkdtempSync(path.join(tmpdir(), "raea-read-post-"))
const put = (name: string, text: string) => (writeFileSync(path.join(dir, name), text), path.join(dir, name))

describe("a read item's file", () => {
  it.skipIf(!hasRaea)("a NAME.script.ts is the script raea spec reads, checked", () => {
    const f = put("spot.script.ts", `import { script } from "raea/brief";\n\nexport default script({ title: "Spot", scenes: [{ heading: "INT. STORE - DAY", beats: [{ onScreen: "A freezer hums.", seconds: 3 }] }] });\n`)
    expect(readPost(f)).toMatchObject({ script: { title: "Spot", scenes: [{ heading: "INT. STORE - DAY", beats: [{ onScreen: "A freezer hums.", seconds: 3 }] }] }, file: f })
  })
  it.skipIf(!hasRaea)("a script raea refuses says why", () => {
    const f = put("bad.script.ts", `import { script } from "raea/brief";\n\nexport default script({ title: "Spot", scenes: [{ beats: [{ camera: "push" }] }] } as never);\n`)
    expect(() => readPost(f)).toThrow(/bad\.script\.ts isn't a script raea can read: .*onScreen/s)
  })
  it("a .md is prose; anything else is refused", () => {
    expect(readPost(put("plan.md", "# Plan\n\nWords."))).toEqual({ text: "# Plan\n\nWords.", file: path.join(dir, "plan.md") })
    expect(() => readPost(put("spot.fountain", "INT. A - DAY"))).toThrow(/NAME\.script\.ts/)
    expect(() => readPost(put("empty.md", "  "))).toThrow(/empty/)
  })
})
