// A rules file as the app writes it (rules-file.ts): raea's taste module, then what the app keeps about each rule as a
// second export raea never evaluates. The reader here stands in for `raea spec FILE --as taste` (rules.test.ts runs the
// real one): it evaluates the default export alone, as raea does.
import { describe, expect, it } from "vitest"
import { aboutOf, headerOf, pruned, putRule, rulesModule } from "./rules-file"
import type { TasteSpec } from "./taste"
import { evalSpec } from "./fixtures/taste-reader"

const spec: TasteSpec = {
  title: "Swamp Goose: rules",
  sections: [
    { heading: "Always", rules: [{ text: "Words never cover the action." }, { text: "Captions hold 1.5 s.", check: { form: "text-hold", value: 1.5 } }] },
    { heading: "Sound", rules: [{ text: "No music under the voice." }] },
  ],
}

describe("a rules file", () => {
  it("is raea's module, then what the app keeps about its rules", () => {
    const src = rulesModule(spec, { "Words never cover the action.": { when: "a line is on screen", by: "Claude", why: "said twice in notes", added: "2026-11-16" } }, "// Swamp Goose's own rules.\n")
    expect(src.startsWith('import { taste } from "raea/brief";\n\n// Swamp Goose\'s own rules.\nexport default taste({')).toBe(true)
    expect(evalSpec(src)).toEqual({ title: spec.title, sections: spec.sections })
    expect(aboutOf(src)).toEqual({ "Words never cover the action.": { when: "a line is on screen", by: "Claude", why: "said twice in notes", added: "2026-11-16" } })
    expect(headerOf(src)).toBe("// Swamp Goose's own rules.\n")
  })

  it("writes no second export when there's nothing to keep, and reads none from a hand-written file", () => {
    const src = rulesModule(spec, { "A rule it no longer has.": { when: "never" } })
    expect(src).not.toContain("export const about")
    expect(aboutOf(src)).toEqual({})
    expect(aboutOf(`${src}\nexport const about = { notJson: 1 };\n`)).toEqual({})
  })

  it("keeps its sections when the last rule goes, as raea's schema needs", () => {
    const src = rulesModule({ title: "Reel: rules", sections: [] }, {}, "// header\n")
    expect(src).toBe('import { taste } from "raea/brief";\n\n// header\nexport default taste({\n  title: "Reel: rules",\n  sections: [],\n});\n')
    expect(evalSpec(src)).toEqual({ title: "Reel: rules", sections: [] })
  })

  it("keeps only what's said about rules the file still has", () => {
    expect(pruned(spec, { "No music under the voice.": { when: "", kept: false, from: [], by: "Claude" }, "Gone.": { when: "x" } })).toEqual({ "No music under the voice.": { by: "Claude" } })
  })

  it("adds a rule to its section, or a new one", () => {
    expect(putRule(spec, "always", { text: "Cut on the beat." }).sections[0].rules.map((r) => r.text)).toEqual(["Words never cover the action.", "Captions hold 1.5 s.", "Cut on the beat."])
    expect(putRule(spec, "Camera", { text: "Keep moving." }).sections.map((s) => s.heading)).toEqual(["Always", "Sound", "Camera"])
  })
})
