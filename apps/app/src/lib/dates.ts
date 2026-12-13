// Dates said in words without Intl, so they read the same in every window and on every machine, whatever its locale
// (the feed's day "Sun 25 Oct" was once built from three toLocale*String calls, and a window whose Intl ignored the
// options read "10/25/2026 25 10/25/2026"): day before month, a 24-hour clock.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const two = (n: number) => String(n).padStart(2, "0")

/** "Saturday" */
export const weekday = (d: Date) => DAYS[d.getDay()]
/** "Sat" */
export const weekdayShort = (d: Date) => DAYS[d.getDay()].slice(0, 3)
/** "14:05" */
export const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`

/** "Tue 3 Nov", with the year when it isn't `now`'s ("Tue 30 Dec 2025"); "3 Nov" without the weekday. */
export function dayDate(d: Date, now = Date.now(), o: { weekday?: boolean } = {}): string {
  const year = d.getFullYear() === new Date(now).getFullYear() ? [] : [d.getFullYear()]
  return [...(o.weekday === false ? [] : [weekdayShort(d)]), d.getDate(), MONTHS[d.getMonth()], ...year].join(" ")
}

/** "Tue 3 Nov, 14:05" ("3 Nov, 14:05" without the weekday) */
export const dayDateTime = (d: Date, now = Date.now(), o: { weekday?: boolean } = {}) => `${dayDate(d, now, o)}, ${clock(d)}`
