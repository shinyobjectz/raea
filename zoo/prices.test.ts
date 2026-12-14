// zoo/prices.ts: a reported model id finds its price, a dated row takes over on its day, and a month's tokens cost
// what the vendor's page says
import { describe, expect, test } from "bun:test"
import { apiUsd, assumedSubscription, subscriptionOf, priceOf } from "./prices.ts"

describe("priceOf", () => {
  test("a reported id with a date, an effort or a [1m] suffix is its model", () => {
    expect(priceOf("claude-sonnet-5-5")?.model).toBe("claude-sonnet-5-5")
    expect(priceOf("claude-sonnet-5-5-20261101")?.model).toBe("claude-sonnet-5-5")
    expect(priceOf("claude-opus-5-5[1m]")?.model).toBe("claude-opus-5-5")
    expect(priceOf("anthropic/claude-haiku-5-5")?.model).toBe("claude-haiku-5-5")
    expect(priceOf("gemini-4-carbon-high")?.model).toBe("gemini-4-carbon")
  })
  test("a model the zoo has no row for has no price, and a near name isn't taken for it", () => {
    expect(priceOf("gemini-4-neonx")).toBeNull()
    expect(priceOf("gpt-6")).toBeNull()
    expect(priceOf("raea-cloud")).toBeNull()
  })
  test("a dated row holds from its day (UTC)", () => {
    expect(priceOf("gemini-3.8-flash", Date.UTC(2026, 11, 31, 23, 59))?.input).toBe(0.75)
    expect(priceOf("gemini-3.8-flash", Date.UTC(2027, 0, 1))?.input).toBe(1.5)
  })
})

describe("apiUsd", () => {
  test("each kind of token at its own price: a cached read costs a twentieth of an input token on Sonnet", () => {
    const m = 1_000_000
    expect(apiUsd("claude-sonnet-5-5", { input: m, output: 0, cache_read: 0, cache_write: 0 })).toBeCloseTo(2, 9)
    expect(apiUsd("claude-sonnet-5-5", { input: 0, output: 0, cache_read: m, cache_write: 0 })).toBeCloseTo(0.1, 9)
    expect(apiUsd("claude-sonnet-5-5", { input: 1000, output: 2000, cache_read: 100_000, cache_write: 10_000 })).toBeCloseTo((1000 * 2 + 2000 * 10 + 100_000 * 0.1 + 10_000 * 2.5) / m, 9)
  })
  test("no price, no dollars", () => {
    expect(apiUsd("kimi-k3", { input: 1, output: 1, cache_read: 0, cache_write: 0 })).toBeNull()
  })
})

describe("subscriptions", () => {
  test("each vendor has the one subscription a sign-in is taken to be on", () => {
    expect(assumedSubscription("anthropic")?.usd_month).toBe(200)
    expect(assumedSubscription("openai")?.id).toBe("pro-200")
    expect(assumedSubscription("gemini")?.usd_month).toBe(199.99)
    expect(subscriptionOf("anthropic", "pro")?.usd_month).toBe(20)
    expect(subscriptionOf("anthropic", "nope")).toBeNull()
  })
})
