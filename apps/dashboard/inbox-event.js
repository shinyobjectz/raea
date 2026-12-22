import { statusWord } from "./status.js"
import { informational, previewable } from "./project-groups.js"

// A report can predate the project's latest output. Never borrow a different round's media.
const files = e => e.media?.length ? e.media : e.files ?? []
import { kindByName } from "./deliver.js"
export const mediaKind=m=>["video","image"].includes(m.type)?m.type:
  kindByName(m.name)!=="file"?kindByName(m.name):kindByName(String(m.src||m.url).split(/[?#]/)[0])
export const eventMedia=e=>files(e).filter(m=>previewable(m.src||m.url)&&["video","image"].includes(mediaKind(m)))
// A cloud chat kept for retry also reports in_progress. Only a recent turn belongs in Working now.
export function chatState(s, since) {
  if (s.status === "in_progress") return s.updated_at * 1000 >= since ? "working" : "previous"
  return s.waiting ? "you" : "idle"
}

const count = (n, noun) => n === 1 ? "1 " + noun : n + " " + noun + "s"
export function mediaCount(items) {
  const kinds = new Set(items.map(mediaKind))
  const [kind] = kinds
  return count(items.length, kinds.size === 1 && ["image","video"].includes(kind) ? kind : "file")
}
const line = s => String(s ?? "").trim().split("\n")[0].replace(/^[-*#> ]+|[*`]+/g, "").replace(/\s+/g, " ").trim()

// The event's timestamp and project are separate from the change and the action it permits.
export function inboxEvent(e) {
  const items = files(e), stage = e.stage?.name, ask = e.ask
  const summary = line(e.summary).split(/(?<=[.!?]) +/).slice(0, 2).join(" "), step = line(e.step).replace(/^[^:]{1,60}:\s*/, "")
  const detail = line(e.text) || summary
  const short = ask?.countShort && ask.count?.replace(/ planned$/, " planned cuts")
  const comment = e.comments?.latest?.at(-1)
  switch (e.kind) {
    case "check": {
      if (e.open!==false && [stage,step].some(s=>s==="Confirm scope"||s==="Brief questions"))
        return {title:"Brief questions",detail:short||"Your input is needed in the project",action:"View project"}
      if (e.open === false) return { title: "Review closed", detail: stage }
      if (e.intent === "choose") return { title: "Choose an option", detail: summary || step }
      if (informational(e)) {
        return { title: items.length ? mediaCount(items) + " ready for review" : "Update ready for review", detail: short || summary, action: "Open review" }
      }
      if (ask?.open) return { title: count(ask.open, "question") + " before " + (stage?.toLowerCase() || "approval"), detail: short || step }
      const title = stage === "Delivery" ? "Delivery approval requested" : stage ? stage + " requested" : "Review requested"
      return { title, detail: short || (step && step !== stage && !/^(Look|Approve before it delivers)$/i.test(step) ? step : summary) }
    }
    case "working": return { title: step || "Work in progress" }
    case "sent": return { title: "Changes requested", detail: summary }
    case "failed":
    case "stopped": return { title: statusWord(e.kind), detail }
    case "alert": return { title: e.id?.startsWith("needs_info:") ? "More information needed" : "Attention needed", detail }
    case "drafts": return { title: "Drafts ready for approval", detail, action: "Review drafts" }
    case "delivered": return { title: "Delivery completed", detail, action: "Open delivery" }
    case "comments": return { title: count(e.comments?.count || 1, "new comment"), detail: comment && [comment.name, line(comment.body)].filter(Boolean).join(" · "), action: "View comments" }
    case "round": {
      const who = (e.by ?? []).map(b => String(b).split("@")[0]).filter(Boolean).join(", ")
      const answer = e.answer === "approved" ? "Approved" : e.answer === "seen" ? "Seen" : "Sent back"
      return { title: [stage, "Round " + (e.version ?? 1)].filter(Boolean).join(" · "), detail: [answer + (who ? " by " + who : ""), line(e.note)].filter(Boolean).join(" · ") }
    }
    default: return { title: "Project updated", detail }
  }
}

// Project checkpoints belong to the project feed, where clearing an entry takes effect.
export function connectedSession(s, since) {
  if (s.archived) return false
  if (s.status === "in_progress") return s.via !== "project" || !!s.project || chatState(s, since) === "working"
  return !s.project && s.via !== "project" && (!!s.waiting || s.updated_at * 1000 > since)
}
