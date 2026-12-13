import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { aboutOf } from "./rules-file"
import { addRule, fileFor, ledger, settle, type TasteSpec, validCheck } from "./taste"

describe("the taste loop's writing", () => {
  beforeEach(() => {
    process.env.RAEA_TASTE = mkdtempSync(path.join(tmpdir(), "raea-taste-"))
  })

  it("adds a rule at the end of its section, or makes the section", () => {
    const t: TasteSpec = { title: "Shane's taste", sections: [{ heading: "Always", rules: [{ text: "Plan first." }] }, { heading: "Never", rules: [{ text: "Glow everywhere." }] }] }
    expect(addRule(t, "always", { text: "Captions sit clear of the bottom." }).sections[0].rules.map((r) => r.text)).toEqual(["Plan first.", "Captions sit clear of the bottom."])
    expect(addRule(t, "Camera", { text: "Keep moving." }).sections.map((s) => s.heading)).toEqual(["Always", "Never", "Camera"])
    expect(t.sections[0].rules).toHaveLength(1)
  })

  it("files a rule by the kind of work it was made on, unless it's for everything or about sound", () => {
    expect(fileFor("ui", "watch")).toBe("motion")
    expect(fileFor("motion", "play")).toBe("games")
    expect(fileFor("taste", "watch")).toBe("taste")
    expect(fileFor("sound", "watch")).toBe("sound")
    expect(fileFor("ui", "weird")).toBe("ui")
  })

  it("keeps only checks raea measures, with a number", () => {
    expect(validCheck("text-above 62%")).toBe("text-above 62%")
    expect(validCheck("text-hold 1.5 s")).toBe("text-hold 1.5 s")
    expect(validCheck("TEXT-ABOVE 60")).toBe("text-above 60")
    expect(validCheck("no glow")).toBeUndefined()
    expect(validCheck("glow-max 2")).toBeUndefined()
    expect(validCheck(null)).toBeUndefined()
  })

  it("accepting writes the rule and its check; the corrections settle either way", async () => {
    const dir = process.env.RAEA_TASTE!
    const c = (id: string) => JSON.stringify({ id, when: "2026-10-24", project: "p", item: "i", kind: "watch", by: "note", said: "move the caption up" })
    writeFileSync(path.join(dir, "corrections.jsonl"), [c("c-1"), c("c-2"), c("c-3")].join("\n") + "\n")
    const motion: TasteSpec = { title: "Motion", sections: [{ heading: "Always", rules: [{ text: "Cameras move through cuts." }] }] }
    // raea spec reads the file in the app; here the reader is the value it would print
    const out = await settle({ line: "Captions sit in the upper part of the frame.", file: "motion", section: "Always", check: "text-above 62%", ask: "?", of: ["c-1", "c-2"] }, true, undefined, async () => motion)
    expect(out.check).toBe("text-above 62%")
    const src = readFileSync(path.join(dir, "motion.ts"), "utf8")
    // the spec as raea reads it, then what the file keeps about the rule: the notes it came from (Fingerprint › Rules)
    expect(src.slice(0, src.indexOf("});\n") + 4)).toBe(
      'import { taste } from "raea/brief";\n\nexport default taste({\n  title: "Motion",\n  sections: [\n    {\n      heading: "Always",\n      rules: [\n        {\n          text: "Cameras move through cuts.",\n        },\n        {\n          text: "Captions sit in the upper part of the frame.",\n          check: {\n            form: "text-above",\n            value: 62,\n          },\n        },\n      ],\n    },\n  ],\n});\n',
    )
    expect(aboutOf(src)).toEqual({ "Captions sit in the upper part of the frame.": { from: ["c-1", "c-2"], added: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), kept: true } })
    expect(ledger().map((x) => x.settled)).toEqual(["accepted", "accepted", undefined])
    await settle({ line: "x", file: "taste", section: "Never", ask: "?", of: ["c-3"] }, false)
    expect(ledger().map((x) => x.settled)).toEqual(["accepted", "accepted", "declined"])
  })
})
