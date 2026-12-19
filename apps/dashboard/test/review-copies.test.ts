import { expect, test } from "bun:test"
import { cutHistory, reviewCopies } from "../deliver.js"
import { requestedCut } from "../review-entry.js"

const origin = "https://api.example.org"
const row = (src: string, name: string) => ({ src, name, key: src.split("?")[0] })
const a = "product_reaction_v2_9x16.mp4"
const b = "product_choice_v2_9x16.mp4"
const wide = "product_reaction_v2_16x9.mp4"
const local = (name: string) => row("sandbox:/home/runner/" + name, name)
const hosted = (name: string, id: string, sig="current") => row(origin + "/f/actor/file-" + id + "?sig=" + sig, name)

test("a web review keeps hook order and sizes and plays the hosted copy in each slot", () => {
  const first = hosted(a, "a1"), second = hosted(b, "b1"), landscape = hosted(wide, "c1")
  const prior = hosted(a.replace("v2", "v1"), "d1")
  const raw = [local(a), local(b), landscape, second, first, local(wide)]
  const result = reviewCopies(raw, origin)
  expect(cutHistory(result.files, [prior])).toEqual([first, second, landscape, prior])
  expect(raw[0]).toEqual(local(a))
  expect(result.aliases.get(local(a).key)).toBe(first.key)
  expect(requestedCut(result.files, local(b).src, u => u.split("?")[0], result.aliases)).toBe(1)
  expect(result.ambiguous).toBe(false)
})

test("rotating a signature keeps one file and never consumes documents or another version", () => {
  const newer = hosted(a, "a1")
  const brief = hosted("brief.pdf", "bb")
  const previous = local(a.replace("v2", "v1"))
  const result = reviewCopies([brief, hosted(a,"a1","old"), previous, local(a), newer], origin)
  expect(result.files).toEqual([brief, newer, previous])
  expect(result.aliases.size).toBe(1)
  expect(reviewCopies([newer,brief],origin).files).toEqual([newer,brief])
})

test("unmatched, ambiguous or external links do not silently resolve", () => {
  const h = hosted(a, "aa")
  for (const files of [[local(a)], [local(a), hosted(b, "aa")], [local(a),row(h.src.replace("example.org","example.org.bad"), a)], [local(a),row(origin+"/other.mp4",a)]]) {
    expect(reviewCopies(files,origin).files).toEqual(files)
    expect(reviewCopies(files,origin).aliases.size).toBe(0)
  }
  for (const files of [[local(a), h, hosted(a,"bb")], [local(a), row("sandbox:/tmp/other/"+a, a), h]]) {
    const match = reviewCopies(files,origin)
    expect(match.ambiguous).toBe(true)
    expect(match.files).toEqual(files)
    expect(match.aliases.size).toBe(0)
  }
})
