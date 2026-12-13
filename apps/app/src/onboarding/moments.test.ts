import { expect, test } from "vitest"
import { DISK_LOW, moment, type Facts } from "./moments"

// raea docs/onboarding.feature OB8: Pro offered only where earned, once each, at most one a day, never mid-render.

const free: Facts = { plan: "free", diskFree: 200 * 1024 ** 3, macRefused: false, rendering: false, onboarded: true }
const low = DISK_LOW - 1
const now = Date.UTC(2026, 10, 4, 12)
const DAY = 24 * 60 * 60 * 1000

test("nothing earned, nothing offered", () => {
  expect(moment(free, { seen: {} }, now)).toBeNull()
})

test("this Mac's disk under 10 GB free, and a refused second Mac, each earn one", () => {
  expect(moment({ ...free, diskFree: low }, { seen: {} }, now)).toBe("disk")
  expect(moment({ ...free, diskFree: DISK_LOW }, { seen: {} }, now)).toBeNull()
  expect(moment({ ...free, macRefused: true }, { seen: {} }, now)).toBe("second-mac")
})

test("once each, and at most one a day", () => {
  const both = { ...free, diskFree: low, macRefused: true }
  expect(moment(both, { seen: { disk: now - 1000 } }, now)).toBeNull()
  expect(moment(both, { seen: { disk: now - DAY - 1 } }, now)).toBe("second-mac")
  expect(moment(both, { seen: { disk: 1, "second-mac": 2 } }, now)).toBeNull()
})

test("never during a render, before onboarding is done, or for someone already paying", () => {
  const earned = { ...free, diskFree: low }
  expect(moment({ ...earned, rendering: true }, { seen: {} }, now)).toBeNull()
  expect(moment({ ...earned, onboarded: false }, { seen: {} }, now)).toBeNull()
  expect(moment({ ...earned, plan: "pro" }, { seen: {} }, now)).toBeNull()
})

test("raea storage never earns one: Free includes none (the old card said it was always almost full)", () => {
  expect(moment(free, { seen: {} }, now)).toBeNull()
  expect(moment({ ...free, diskFree: undefined }, { seen: {} }, now)).toBeNull()
})
