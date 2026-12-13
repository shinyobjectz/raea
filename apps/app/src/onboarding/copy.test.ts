import { expect, test } from "vitest"
import { BANNED, COPY, strings } from "./copy"

// raea docs/onboarding.feature OB-C: the copy rules, checked on every string onboarding shows.

const all = strings(COPY)
const words = (s: string) => s.split(/\s+/).filter(Boolean).length
const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=[A-Z“"])/).filter(Boolean).length

test("no banned word appears anywhere", () => {
  const hits = all.flatMap(({ at, text }) => BANNED.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(text)).map((w) => `${at}: "${w}" in "${text}"`))
  expect(hits).toEqual([])
})

test("titles are six words or fewer", () => {
  const long = all.filter(({ at }) => /(^|\.)\w*[tT]itle$/.test(at) && !/linkedTitle/.test(at)).filter(({ text }) => words(text) > 6)
  expect(long).toEqual([])
})

test("bodies and hints are two sentences at most", () => {
  const long = all.filter(({ at }) => /(body|Body|hint|why)$/.test(at)).filter(({ text }) => sentences(text) > 2)
  expect(long).toEqual([])
})

test("buttons name their action: never Continue, Next, OK or Submit alone", () => {
  const vague = all.filter(({ text }) => /^(continue|next|ok|submit|done|go)$/i.test(text.trim()))
  expect(vague).toEqual([])
})

test("every string is plain text a person can read: no placeholders left", () => {
  expect(all.filter(({ text }) => /TODO|TBD|\{\w+\}|lorem/i.test(text))).toEqual([])
})
