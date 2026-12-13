// An agent's face and a workflow's mark, as every page draws them (boards.js re-exports both). On their own so the
// review (review.js) and its client link (guest.js) draw them without the boards' loading and editing.
import { logo, icon } from "/ui.js"
import { head } from "/heads.js"
import { face } from "/faces.js"

export const FORM_ICON = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="4" y="2.8" width="12" height="14.4" rx="2"/><path d="M7 7h6M7 10h6M7 13h3.5"/></svg>`
export const ALL_ICON = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><path d="M7.5 3.5v13M12.5 3.5v13"/></svg>`
// an agent with no look yet (or a review link's, which isn't sent one) wears the default
export const headIcon = (look, size = 18) => face(look ?? undefined, size) ?? `<i class="head" style="width:${size}px;height:${Math.round(size * 1.2)}px;background-image:${head(look ?? undefined)}"></i>`
// a project shown from outside raea (`raea show` from Claude Code, Codex, Cursor…) is the tool's, never one of the
// workspace's agents (Shane 11-28: "it should just say Claude Code or Claude Desktop or wherever it came from"): its own
// mark where raea has one, else its initial
const POSTER_MARKS = [[/claude/i, "claude"], [/gemini/i, "gemini"]]
export const posterIcon = (name, size = 18) => {
  const m = POSTER_MARKS.find(([re]) => re.test(name ?? ""))?.[1]
  return m ? icon(m, size) : logo(String(name ?? "?"), size)
}
/** who's on a project, as cards and the review name them: its poster when it was shown from outside, else its agent */
export const whoOf = (p, agent) =>
  p?.poster ? { name: p.poster, outside: true, mark: (s) => posterIcon(p.poster, s) } : agent ? { name: agent.name, outside: false, mark: (s) => headIcon(agent.look, s) } : null
export const boardIcon = (b, size = 16) => (!b ? ALL_ICON : b.app ? logo(b.app, size) : b.kind === "webhook" || b.kind === "schedule" ? icon(b.kind === "webhook" ? "webhook" : "clock", size) : FORM_ICON)
