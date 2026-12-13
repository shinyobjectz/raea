// raea's window picks files through its host calls (fs.pick, then fs.read each as base64); a browser has none, so
// pickFiles says so (null) and the page's own file input picks.
import { afterEach, describe, expect, it } from "vitest"
import { pickFiles } from "./native"

const g = globalThis as { __raea_engine?: { call(name: string, args?: unknown): Promise<unknown> } }
afterEach(() => delete g.__raea_engine)

describe("pickFiles", () => {
  it("is null in a browser", async () => {
    expect(await pickFiles()).toBeNull()
  })

  it("reads each picked file whole in raea's window, skipping one it can't read", async () => {
    const calls: [string, unknown][] = []
    g.__raea_engine = {
      call: async (name, args) => {
        calls.push([name, args])
        if (name === "fs.pick") return [{ id: "a", name: "ref.png", size: 3 }, { id: "b", name: "huge.mov", size: 9e9 }]
        if ((args as { id: string }).id === "a") return "AQID"
        throw new Error("fs.read: over 64 MB")
      },
    }
    expect(await pickFiles(true)).toEqual([{ name: "ref.png", base64: "AQID" }])
    expect(calls).toEqual([["fs.pick", { multiple: true }], ["fs.read", { id: "a", binary: true }], ["fs.read", { id: "b", binary: true }]])
  })

  it("is empty when the person cancels", async () => {
    g.__raea_engine = { call: async () => [] }
    expect(await pickFiles()).toEqual([])
  })
})
