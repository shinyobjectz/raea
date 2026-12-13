import type { Item } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"
import type { Link } from "./api"
import { rememberVersion } from "./versions"
import { osWords } from "@/lib/machine"

// The feed's share tools as an agent calls them (src/acp/protocol.ts share_link, share_links, share_change,
// project_collaborators), turned into host/share.ts ops on /host/share/agent, which refuses them all unless the person
// has let agents share (Settings → Sharing). An item is shared by its version chain's first item, so a new version an
// agent posts goes onto the same link as v2 (docs/review.feature R4d).

export type ShareTool = "share_link" | "share_links" | "share_change" | "project_collaborators"

async function ask(body: Record<string, unknown>): Promise<unknown> {
  const r = await fetch("/host/share/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
  if (!r) throw new Error(osWords("raea's helper on this Mac isn't running"))
  if (!r.ok) throw new Error((await r.text()) || `the helper refused (${r.status})`)
  return r.json()
}

/** the first item of an item's version chain: what its review link is kept under */
export function rootOf(item: Item, items: Item[]): Item {
  const byId = new Map(items.map((i) => [i.id, i]))
  let at = item
  const seen = new Set([at.id])
  while (at.replaces && byId.has(at.replaces) && !seen.has(at.replaces)) {
    at = byId.get(at.replaces)!
    seen.add(at.id)
  }
  return at
}

/** the newest item of an item's version chain from it on: the one no later version replaces */
export function newestOf(item: Item, items: Item[]): Item {
  let at = item
  const seen = new Set([at.id])
  for (let next = items.find((i) => i.replaces === at.id); next && !seen.has(next.id); next = items.find((i) => i.replaces === at.id)) {
    at = next
    seen.add(at.id)
  }
  return at
}

/** the file an item shares: its media's first file, for a video, a still or a sound */
export const sharedFile = (item: Item): string | undefined =>
  (item.type === "watch" || item.type === "look" || item.type === "listen") && item.media[0]?.path ? item.media[0].path : undefined

export async function shareTool(tool: ShareTool, input: Record<string, unknown>, ctx: { items: Item[]; project: string }): Promise<unknown> {
  const s = (k: string) => (typeof input[k] === "string" && (input[k] as string).trim() ? (input[k] as string).trim() : undefined)
  switch (tool) {
    case "share_link": {
      const item = ctx.items.find((i) => i.id === input.item && i.project === ctx.project)
      if (!item) throw new Error(`no item ${String(input.item)} in this project; feed_items lists them`)
      const path = sharedFile(item)
      if (!path) throw new Error(`${item.id} is a ${item.type} item: a review link shares a video, a still or a sound`)
      // an older version's file would go on the link as its newest, over the version that replaced it
      const newest = newestOf(item, ctx.items)
      if (newest.id !== item.id) throw new Error(`${item.id} is an older version: ${newest.id} is the newest of its versions, and the one that goes on the link`)
      const root = rootOf(item, ctx.items)
      const out = await ask({ op: "share", path, item: root.id, project: ctx.project, title: s("title") ?? root.title, days: input.days, download: input.download === true, password: s("password") })
      // this item is the link's newest version now: reviewers' comments on it come back to it (sync.ts)
      const link = out as Partial<Link>
      if (typeof link.id === "string" && link.version) rememberVersion({ id: link.id, version: link.version }, item.id)
      return out
    }
    case "share_links":
      if (s("link")) return ask({ op: "link", id: s("link") })
      if (s("item")) {
        const item = ctx.items.find((i) => i.id === s("item"))
        return ask({ op: "links", item: item ? rootOf(item, ctx.items).id : s("item") })
      }
      return ask({ op: "links" })
    case "share_change": {
      const id = s("link")
      if (!id) throw new Error("which link? share_links lists their ids")
      if (input.stop === true) return ask({ op: "stop", id })
      if (s("reply")) return ask({ op: "reply", id, body: s("reply"), parent: s("parent") })
      if (s("resolve")) return ask({ op: "resolve", id, comment: s("resolve"), resolved: true })
      return ask({
        op: "change",
        id,
        title: s("title"),
        days: input.days,
        download: typeof input.download === "boolean" ? input.download : undefined,
        password: input.password === "" ? null : s("password"),
      })
    }
    case "project_collaborators": {
      const where = { project: ctx.project, workspace: workspaceNameOf(ctx.project) }
      if (s("invite")) return ask({ op: "invite", ...where, login: s("invite") })
      if (s("remove")) return ask({ op: "uninvite", ...where, user: s("remove") })
      return ask({ op: "collaborators", ...where })
    }
  }
}
