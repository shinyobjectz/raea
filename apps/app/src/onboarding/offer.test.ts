import { expect, test } from "vitest"
import { reasons, suggest } from "./offer"

// raea docs/onboarding.feature OB4, OB5: what Connect suggests and why the plan card says what it says.

const ALL = ["youtube", "instagram", "drive", "slack", "discord", "tiktok"].map((id) => ({ id, title: id, live: true }))

test("suggestions follow the answers, best first, at most three", () => {
  expect(suggest({ makes: ["ads"] }, ALL).map((p) => p.id)).toEqual(["youtube", "instagram", "drive"])
  expect(suggest({ makes: ["games"], for: "clients" }, ALL).map((p) => p.id)).toEqual(["discord", "slack", "drive"])
  expect(suggest({ makes: ["motion"] }, ALL)).toEqual([])
})

test("only providers that work for anyone are suggested, never a hard-coded list", () => {
  const some = ALL.map((p) => ({ ...p, live: p.id === "drive" }))
  expect(suggest({ makes: ["ads"] }, some).map((p) => p.id)).toEqual(["drive"])
  expect(suggest({ makes: ["ads"] }, ALL.map((p) => ({ ...p, live: false })))).toEqual([])
})

test("the plan card's reasons are true for this person, or there are none", () => {
  expect(reasons({}, { footage: false })).toEqual([])
  expect(reasons({ team: "solo" }, { footage: true })).toEqual(["footage"])
  expect(reasons({ makes: ["social"], team: "small" }, { footage: false })).toEqual(["publish", "footage", "team"])
})
