// raea cloud's dashboard in the dark: one copy, the dashboard's own (apps/dashboard/dark.js, which raea cloud's web page
// uses too since 11-24), so the desktop's dark and the web's can't drift. What it does is said there.
// @ts-expect-error: plain JS beside the dashboard's other modules, untyped
import { darken, turnDeclaration } from "../../dashboard/dark.js"

export { darken, turnDeclaration }

/** Every <style> the dashboard's modules add gets its colours' dark twins too, once each (marked data-dark). */
export function darkenStyles() {
  let queued = false
  const turn = () => {
    queued = false
    for (const s of document.querySelectorAll("style:not([data-dark])")) {
      s.setAttribute("data-dark", "")
      const now = s.textContent ?? ""
      const turned = (darken as (css: string) => string)(now)
      if (turned !== now) s.textContent = turned
    }
  }
  const soon = () => {
    if (queued) return
    queued = true
    setTimeout(turn, 0)
  }
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true })
  soon()
}
