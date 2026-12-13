// host/render-layers.ts: Selectable layers (docs/review.feature R2c), on by default, kept for this computer, and asked of
// raea's own usage line.
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { knowsLayers, layersOn, layersSetting } from "./render-layers.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-render-layers-"))
const was = process.env.RAEA_APP_PREFS
beforeAll(() => void (process.env.RAEA_APP_PREFS = path.join(dir, "prefs", "app-prefs.json")))
afterAll(() => void (was === undefined ? delete process.env.RAEA_APP_PREFS : (process.env.RAEA_APP_PREFS = was)))

/** a stand-in raea whose `render --help` is refused with this usage line, as raea's is */
function fakeRaea(name: string, usage: string) {
  const bin = path.join(dir, name)
  writeFileSync(bin, `#!/bin/sh\necho 'REFUSED  raea render doesn'"'"'t take "--help"'\necho '${usage}'\n`)
  chmodSync(bin, 0o755)
  return bin
}

describe("Selectable layers", () => {
  test("is on until turned off, and stays as set", async () => {
    expect(layersOn()).toBe(true)
    const raea = fakeRaea("new", "usage: raea render EDIT.tsx -o OUT.mp4 [--manifest render.json] [--layers] [--stage WxH]")
    expect(await layersSetting(raea, false)).toEqual({ on: false, known: true })
    expect(layersOn()).toBe(false)
    expect(await layersSetting(raea)).toEqual({ on: false, known: true })
    expect(await layersSetting(raea, true)).toEqual({ on: true, known: true })
  })

  test("takes a raea whose usage lists --layers", async () => {
    expect(await knowsLayers(fakeRaea("old", "usage: raea render EDIT.tsx -o OUT.mp4 [--manifest render.json] [--stage WxH]"))).toBe(false)
    expect(await knowsLayers(path.join(dir, "missing"))).toBe(false)
  })
})
