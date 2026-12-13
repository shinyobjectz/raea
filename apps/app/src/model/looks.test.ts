import { expect, test } from "vitest"
import { cleanLook, defaultLook, lookOf, PRIMARY_LOOK, RAEA_LOOK } from "./looks"

// raea docs/agents.feature A8: an agent's look, as kept and as drawn.

test("a look as kept is checked for shape; one of raea's animals (before 11-14's objects) is the object it maps to", () => {
  expect(cleanLook({ collection: "you/robots", avatar: "bolt", tone: "mint" })).toEqual({ collection: "you/robots", avatar: "bolt", tone: "mint" })
  expect(cleanLook({ collection: "raea/objects", avatar: "donut", tone: "gold" })).toEqual({ collection: "raea/objects", avatar: "donut", tone: "gold" })
  // before the SDK a look was {animal, tone}; since, raea/animals: both read as objects, the same for everyone
  expect(cleanLook({ animal: "fox", tone: "tabby" })).toEqual({ collection: "raea/objects", avatar: "drop", tone: "clay" })
  expect(cleanLook({ collection: "raea/animals", avatar: "cat", tone: "snow" })).toEqual({ collection: "raea/objects", avatar: "orb", tone: "chrome" })
  expect(cleanLook({ collection: "raea/animals", avatar: "owl", tone: "sky" })).toEqual({ collection: "raea/objects", avatar: "donut", tone: "glass" })
  expect(cleanLook({ collection: "nope", avatar: "bolt" })).toEqual({ collection: "raea/objects", avatar: "orb" })
  expect(cleanLook({ avatar: "<b>" })).toBeUndefined()
  expect(cleanLook(undefined)).toBeUndefined()
})

test("an agent with no look gets one of raea's objects, never the orb, the same every time", () => {
  const a = defaultLook({ id: "a-lighting", hue: 3 })
  expect(a).toEqual(defaultLook({ id: "a-lighting", hue: 3 }))
  expect(a.collection).toBe("raea/objects")
  expect(a.tone).toBe("clay")
  for (let i = 0; i < 50; i++) expect(defaultLook({ id: `a-${i}`, hue: i }).avatar).not.toBe("orb")
})

test("the primary is raea's chrome orb until a look is picked for it, which stays when the AI under it changes", () => {
  const kimi = { id: "p-kimi-ws", hue: 5 }
  const claude = { id: "p-claude-acp-ws", hue: 5 }
  expect(lookOf(kimi, undefined, true)).toEqual(RAEA_LOOK)
  expect(RAEA_LOOK).toEqual({ collection: "raea/objects", avatar: "orb", tone: "chrome" })
  const looks = { [PRIMARY_LOOK]: { collection: "raea/objects", avatar: "pill", tone: "iridescent" } }
  expect(lookOf(kimi, looks, true)).toEqual(looks.primary)
  expect(lookOf(claude, looks, true)).toEqual(looks.primary)
  // an agent's own look wins over settings
  expect(lookOf({ ...kimi, look: { avatar: "block", tone: "rubber" } }, looks, true)).toEqual({ collection: "raea/objects", avatar: "block", tone: "rubber" })
})
