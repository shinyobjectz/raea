import { describe, expect, it } from "vitest"
import { keptStore, keptWhile } from "./kept.ts"

describe("an answer kept while its source stands", () => {
  it("is made once however many ask, and again when the stamp changes", async () => {
    const store = keptStore<number>()
    let made = 0, stamp = "a"
    const ask = () => keptWhile(store, "ws", () => stamp, async () => ++made)
    expect(await Promise.all([ask(), ask(), ask()])).toEqual([1, 1, 1])
    expect(await ask()).toBe(1)
    stamp = "b"
    expect(await ask()).toBe(2)
    expect(made).toBe(2)
  })

  it("doesn't keep a failure", async () => {
    const store = keptStore<number>()
    let n = 0
    const ask = () => keptWhile(store, "ws", () => "a", async () => { if (++n === 1) throw new Error("no"); return n })
    await expect(ask()).rejects.toThrow("no")
    expect(await ask()).toBe(2)
  })
})
