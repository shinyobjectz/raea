import { describe, expect, it } from "vitest"
import { parseBrief } from "./format"
import { briefSpec, literal, specModule } from "./spec"

describe("briefs as raea reads them", () => {
  it("maps the page's brief onto the Brief schema, its tasks left for plan.ts (raea docs/plan.feature PL8a)", () => {
    const b = parseBrief(
      "# Pair Eyewear\n> Magnetic top frames.\n\nfor: Pair\nbelieve: one pair goes with everything (assumed)\nmode: pitch, story\noffer: from $25\n\n## Goal\nA UGC ad.\n\n## Look\nWarm cream.\n\n## Deliver\n- Pair UGC · 9:16 · cut.board → i-pair\n\n## Tasks\n### Cut\n- [x] Beat map @sound #sound\n- [?] Five looks @cutter → i-pair\n\n## Agents\n- @cutter — cuts takes\n",
    )
    expect(briefSpec(b)).toEqual({
      title: "Pair Eyewear",
      logline: "Magnetic top frames.",
      for: "Pair",
      believe: "one pair goes with everything",
      mode: ["pitch", "story"],
      assumed: ["believe"],
      look: "Warm cream.",
      sections: [{ heading: "Offer", text: "from $25" }, { heading: "Goal", text: "A UGC ad." }],
      deliver: [{ name: "Pair UGC", specs: ["9:16"], item: "i-pair", brief: undefined, script: "cut.script.ts" }],
      references: [],
      agents: [{ name: "cutter", role: "cuts takes" }],
    })
  })

  it("writes a module with unset and empty fields left out", () => {
    expect(literal({ title: "T", note: null, kinds: [], "not-a-key": 1 })).toBe('{\n  title: "T",\n  "not-a-key": 1,\n}')
    expect(specModule("brief", { title: "T" })).toBe('import { brief } from "raea/brief";\n\nexport default brief({\n  title: "T",\n});\n')
  })
})
