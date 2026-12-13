import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { RENDERS } from "./make.ts"
import { proxy } from "./proxy.ts"

const SMALL = path.join(RENDERS, "__proxy-test-small.mp4")

describe("proxy (E4, a render's light copy)", () => {
  afterAll(() => rmSync(SMALL, { force: true }))

  it("refuses anything that isn't a render under /media", async () => {
    await expect(proxy("clips/a.mp4")).rejects.toThrow(/no render/)
    await expect(proxy("renders/../../secrets.mp4")).rejects.toThrow(/no render/)
    await expect(proxy("renders/__never-made.mp4")).rejects.toThrow(/no render/)
  })

  it("lets a small render be its own proxy, without making a copy", async () => {
    mkdirSync(RENDERS, { recursive: true })
    writeFileSync(SMALL, Buffer.alloc(1024))
    expect(await proxy("renders/__proxy-test-small.mp4")).toEqual({ media: "renders/__proxy-test-small.mp4", proxy: false })
  })
})
