// A rules file as the app writes it (rules-file.ts): raea's taste module, then what the app keeps about each rule as a
// second export raea never evaluates. The reader here stands in for `raea spec FILE --as taste` (rules.test.ts runs the
// real one): it evaluates the default export alone, as raea does.
import { describe, expect, it } from "vitest"
import { aboutOf, dropRule, editRule, findRule, headerOf, pruned, putRule, rulesModule } from "./rules-file"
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
    expect(pruned(spec, { "No music under the voice.": { when: "", kept: false, from: [], axis: "music" }, "Gone.": { when: "x" } })).toEqual({ "No music under the voice.": { axis: "music" } })
  })

  it("finds a rule by its section and words, and says so when the file changed under it", () => {
    expect(findRule(spec, "sound", "No music under the voice.")).toEqual([1, 0])
    expect(() => findRule(spec, "Always", "No music under the voice.")).toThrow("changed on disk")
  })

  it("adds a rule to its section, or a new one", () => {
    expect(putRule(spec, "always", { text: "Cut on the beat." }).sections[0].rules.map((r) => r.text)).toEqual(["Words never cover the action.", "Captions hold 1.5 s.", "Cut on the beat."])
    expect(putRule(spec, "Camera", { text: "Keep moving." }).sections.map((s) => s.heading)).toEqual(["Always", "Sound", "Camera"])
  })

  it("drops a rule, its section with it when it was the last, and hands back what was kept about it", () => {
    const out = dropRule(spec, { "No music under the voice.": { axis: "music" } }, "Sound", "No music under the voice.")
    expect(out.spec.sections.map((s) => s.heading)).toEqual(["Always"])
    expect(out.kept).toEqual({ axis: "music" })
    expect(out.about).toEqual({})
  })

  it("rewords a rule, what's kept following its words; takes a check or a when off; moves it between sections", () => {
    const about = { "Captions hold 1.5 s.": { by: "Claude", kept: false } }
    const a = editRule(spec, about, "Always", "Captions hold 1.5 s.", { text: "Captions hold 2 s.", check: { form: "text-hold", value: 2 }, when: "a caption is on screen", kept: true })
    expect(a.spec.sections[0].rules[1]).toEqual({ text: "Captions hold 2 s.", check: { form: "text-hold", value: 2 } })
    expect(a.about).toEqual({ "Captions hold 2 s.": { by: "Claude", kept: true, when: "a caption is on screen" } })
    const b = editRule(a.spec, a.about, "Always", "Captions hold 2 s.", { check: null, when: null })
    expect(b.spec.sections[0].rules[1]).toEqual({ text: "Captions hold 2 s.", check: undefined })
    expect(b.about["Captions hold 2 s."].when).toBeUndefined()
    const c = editRule(spec, {}, "Always", "Words never cover the action.", { section: "Captions" })
    expect(c.spec.sections.map((s) => [s.heading, s.rules.map((r) => r.text)])).toEqual([
      ["Always", ["Captions hold 1.5 s."]],
      ["Sound", ["No music under the voice."]],
      ["Captions", ["Words never cover the action."]],
    ])
    expect(() => editRule(spec, {}, "Always", "Words never cover the action.", { text: "No music under the voice." })).toThrow("already a rule")
  })
})
