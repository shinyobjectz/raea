// The Dock's badge (Windows: the taskbar button's): how many projects need the person, the Inbox's own count in the rail.
import { badge } from "../src/lib/native"

export function installBadge() {
  let shown = -1
  const count = () => {
    const n = [...document.querySelectorAll<HTMLElement>(".rail .r-n")].filter((e) => !e.hidden && e.closest("[href='#/inbox'], [href='#/']")).reduce((a, e) => a + (Number.parseInt(e.textContent ?? "", 10) || 0), 0)
    if (n === shown) return
    shown = n
    void badge(n)
  }
  count()
  const rail = document.querySelector(".rail")
  if (rail) new MutationObserver(count).observe(rail, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] })
}
