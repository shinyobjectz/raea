import { describe, expect, it } from "vitest"
import { clock, dayDate, dayDateTime, weekday, weekdayShort } from "./dates"

// local times, so the words don't depend on the machine's time zone
const at = new Date(2026, 10, 3, 9, 5)
const NOW = new Date(2026, 10, 10, 12).getTime()

describe("dates without Intl", () => {
  it("says the day, the date and the time in words", () => {
    expect(weekday(at)).toBe("Tuesday")
    expect(weekdayShort(at)).toBe("Tue")
    expect(clock(at)).toBe("09:05")
    expect(dayDate(at, NOW)).toBe("Tue 3 Nov")
    expect(dayDate(at, NOW, { weekday: false })).toBe("3 Nov")
    expect(dayDate(new Date(2025, 11, 30), NOW)).toBe("Tue 30 Dec 2025")
    expect(dayDateTime(at, NOW)).toBe("Tue 3 Nov, 09:05")
    expect(dayDateTime(at, NOW, { weekday: false })).toBe("3 Nov, 09:05")
  })
})
