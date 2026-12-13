import { describe, expect, it } from "vitest"
import { setAt } from "./script-edit.ts"

const SRC = `import { script } from "raea/brief"

// the spot, as written
export default script({
  title: "Sunmelt",
  scenes: [
    {
      heading: "INT. KITCHEN - DAY",
      beats: [
        { onScreen: 'A pan hisses.', lines: [{ who: "chef", says: "Now." }] },
        {
          onScreen: \`The ice cream melts.\`,
          camera: null,
        },
      ],
    },
  ],
})
`

describe("a script's words changed where they're written", () => {
  it("changes one line in place and leaves the rest of the file as it was", () => {
    const out = setAt(SRC, ["scenes", 0, "beats", 0, "lines", 0, "says"], 'Now, "quick".')
    expect(out).toContain(`says: "Now, \\"quick\\"."`)
    expect(out.replace(`"Now, \\"quick\\"."`, `"Now."`)).toBe(SRC)
    expect(setAt(SRC, ["scenes", 0, "beats", 0, "onScreen"], "A pan.")).toContain(`{ onScreen: "A pan.", lines`)
    expect(setAt(SRC, ["scenes", 0, "beats", 1, "onScreen"], "It melts.")).toContain(`onScreen: "It melts.",`)
    expect(setAt(SRC, ["scenes", 0, "beats", 1, "camera"], "Push in")).toContain(`camera: "Push in",`)
    expect(setAt(SRC, ["title"], "Sunmelt II")).toContain(`title: "Sunmelt II",`)
  })
  it("writes in a key the file leaves out, laid out like its neighbours", () => {
    expect(setAt(SRC, ["logline"], "Summer, fast.")).toContain(`  ],\n  logline: "Summer, fast.",\n})`)
    expect(setAt(SRC, ["scenes", 0, "beats", 0, "camera"], "Close")).toContain(`lines: [{ who: "chef", says: "Now." }], camera: "Close" }`)
  })
  it("refuses words the file works out, and a file that isn't written as a script", () => {
    const worked = SRC.replace(`title: "Sunmelt"`, "title: name").replace(`'A pan hisses.'`, "`A ${what}.`")
    expect(() => setAt(worked, ["title"], "x")).toThrow(/worked out in the file \(name\)/)
    expect(() => setAt(worked, ["scenes", 0, "beats", 0, "onScreen"], "x")).toThrow(/worked out/)
    expect(() => setAt(SRC, ["scenes", 3, "heading"], "x")).toThrow(/scenes\[3\] isn't written/)
    expect(() => setAt(`const s = 1\nexport default s\n`, ["title"], "x")).toThrow(/export default script/)
  })
})

describe("a script changed from the page, and put back", () => {
  it("writes each change into the file, and Undo puts them back one at a time", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const path = (await import("node:path")).default
    const { editScript } = await import("./script-edit.ts")
    const dir = mkdtempSync(path.join(tmpdir(), "script-edit-"))
    mkdirSync(path.join(dir, ".raea"), { recursive: true })
    writeFileSync(path.join(dir, ".raea", "project"), "{}")
    const file = path.join(dir, "spot.script.ts")
    writeFileSync(file, SRC)
    // raea spec, as the host runs it: here the file's title read back
    const spec = (f: string) => JSON.stringify({ title: /title: "([^"]*)"/.exec(readFileSync(f, "utf8"))![1], scenes: [] })
    const a = editScript({ op: "set", file, at: ["title"], value: "One" }, spec)
    expect(a).toMatchObject({ script: { title: "One" }, undoable: true })
    editScript({ op: "set", file, at: ["title"], value: "Two" }, spec)
    expect(editScript({ op: "undo", file }, spec)).toMatchObject({ script: { title: "One" }, undoable: true })
    expect(editScript({ op: "undo", file }, spec)).toMatchObject({ script: { title: "Sunmelt" }, undoable: false })
    expect(readFileSync(file, "utf8")).toBe(SRC)
    expect(() => editScript({ op: "undo", file }, spec)).toThrow(/nothing to undo/)
    // read: the file as it is now, changed outside the page
    writeFileSync(file, SRC.replace(`title: "Sunmelt"`, `title: "Changed elsewhere"`))
    expect(editScript({ op: "read", file }, spec)).toMatchObject({ script: { title: "Changed elsewhere" } })
    writeFileSync(file, SRC)
    // a change raea refuses is put back
    const refuse = () => {
      throw Object.assign(new Error("x"), { stdout: "REFUSED  spot.script.ts: missing field `onScreen`" })
    }
    expect(() => editScript({ op: "set", file, at: ["title"], value: "Bad" }, refuse)).toThrow(/missing field `onScreen`/)
    expect(readFileSync(file, "utf8")).toBe(SRC)
  })
})
