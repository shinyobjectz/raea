// a Text3D the render's type checks found in view counts as shown (cut.ts drawn3d; 12-08, round 86: "ACME" on a mug)
import { expect, test } from "bun:test"
import { finding } from "raea/check"
import { drawn3d } from "../src/packs/cut.ts"

test("a text3d named by a type check is shown; one named by another check, or hidden, isn't", () => {
  const m = {
    findings: [
      finding("type-time", "warn", `the words 'text3d("ACME", 0.17, 0.08, "Inter", 800)' can be read for 0.0 s`),
      // a manifest from an older raea, flat
      { check: "type-small", level: "error", says: `the words 'text3d("Fresh Roast", 0.1, 0.08)' are 12 px tall` },
      finding("zfight", "error", `the mesh text3d("HIDDEN", 0.1, 0.1) and the mesh box(1, 1, 1) have faces in one plane`),
      finding("type-hidden", "error", `the words 'text3d("BEHIND", 0.1, 0.1)' are behind the mug`),
    ],
  }
  expect(drawn3d(m).sort()).toEqual(["acme", "freshroast"])
  expect(drawn3d(null)).toEqual([])
})
