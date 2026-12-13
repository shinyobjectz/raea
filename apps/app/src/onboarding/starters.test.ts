import { expect, test } from "vitest"
import { brandName, fill, minutesFor, STARTERS, startersFor } from "./starters"

// raea docs/onboarding.feature OB3/OB3a: which starter a person gets, and the words their AI is given.

test("the starters are read from apps/app/starters/, each with its prompt", () => {
  expect(STARTERS.map((s) => s.id).sort()).toEqual(expect.arrayContaining(["3d", "games", "motion"]))
  for (const s of STARTERS) expect(s.prompt).toContain("{brand}")
})

test("only starters Shane approved for this AI are offered, unless every one is asked for", () => {
  const approved = STARTERS.filter((s) => s.approved.includes("kimi")).map((s) => s.id)
  expect(startersFor({}, "kimi").map((s) => s.id)).toEqual(approved)
  expect(startersFor({}, "kimi", true)).toHaveLength(STARTERS.length)
})

test("what they make picks the first; nothing picked or something else starts with motion graphics", () => {
  expect(startersFor({ makes: ["games", "3d"] }, "kimi", true)[0].id).toBe("games")
  expect(startersFor({ makes: ["3d"] }, "kimi", true)[0].id).toBe("3d")
  expect(startersFor({}, "kimi", true)[0].id).toBe("motion")
  expect(startersFor({ makes: ["other"] }, "kimi", true)[0].id).toBe("motion")
})

test("the brand is the site's name, else the person's studio", () => {
  expect(brandName({ site: "https://www.acme-goods.com/shop" })).toBe("Acme Goods")
  expect(brandName({}, "octo")).toBe("octo's studio")
  expect(brandName({})).toBe("Your studio")
})

test("the prompt names the brand kit when there's a site and says there's none when there isn't", () => {
  const motion = STARTERS.find((s) => s.id === "motion")!
  const withSite = fill(motion, "Acme", { site: "acme.com" })
  expect(withSite).toContain("raea brand acme.com")
  expect(withSite).not.toMatch(/\{(brand|colors|site)\}/)
  expect(fill(motion, "Acme", {})).toContain("there's no brand kit yet")
})

test("the card's minutes are the AI's own measured run, else the slowest, never under five", () => {
  const s = { ...STARTERS[0], minutes: { "claude-acp": 10, kimi: 15 } }
  expect(minutesFor(s, "claude-acp")).toBe(10)
  expect(minutesFor(s, "codex")).toBe(15)
  for (const st of STARTERS) for (const m of Object.values(st.minutes)) expect(m % 5 === 0 && m >= 5).toBe(true)
})
