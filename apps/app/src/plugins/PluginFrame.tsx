import { useRef, useState } from "react"
import { answerPlugin, type ArtifactInfo, type FeedItemInfo, type LaneFilm, type PageMessage, type PluginContext, type PluginHandlers } from "@/artifacts/protocol"
import { SandboxFrame } from "@/artifacts/SandboxFrame"
import { mediaUrl } from "@/model/data"
import type { Item } from "@/model/types"
import { useStore } from "@/store"
import { cn } from "@/lib/cn"
import { useInstalled, type Contributed } from "./installed"

// A plugin's contribution in the app (docs/ecosystem.feature EC6, EC7): its .tsx run sandboxed (SandboxFrame), and
// its calls answered through @raea/app with only the permissions the person approved at install (manifest.ts). A
// notice it shows (notify) sits on its own frame, named as the plugin's, never as the app's.

const absolute = (u: string) => new URL(u, location.href).href
const who = (a: { kind: string; name?: string; agent?: string }) => (a.kind === "person" ? (a.name ?? "person") : (a.agent ?? "agent"))

/** A stage tool's own calls (marks, compose, cursor, size, done), where the plugin runs as one: src/tools/PluginTool.tsx. */
export type StageHandlers = Pick<PluginHandlers, "marks" | "compose" | "cursor" | "size" | "done">

export function PluginFrame({ c, project, item, data, className, stage, lane, inbox }: { c: Contributed; project: { id: string; name: string }; item?: Item; data?: unknown; className?: string; stage?: StageHandlers; /** a timeline lane's film, where the plugin runs as one (src/detail/strip/PluginLane.tsx) */ lane?: () => LaneFilm; inbox?: { current: ((m: PageMessage) => void) | null } }) {
  const { items, byId, addComment } = useStore()
  const { plugins } = useInstalled()
  const permissions = plugins.find((p) => p.name === c.plugin)?.manifest?.permissions ?? []
  const [notice, setNotice] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const info = (i: Item): ArtifactInfo => ({
    id: i.id,
    title: i.title,
    ask: "ask" in i && typeof i.ask === "string" ? i.ask : "",
    status: i.status,
    media: i.media.map((m) => ({ url: absolute(mediaUrl(m.path)), kind: m.kind, path: m.path })),
    preview: false,
    answered: i.status === "done",
  })
  const live = item && (byId.get(item.id) ?? item)
  const context = (): PluginContext => ({ plugin: c.plugin, contribution: c.id, point: c.point, project, ...(live && { itemId: live.id }), ...(data !== undefined && { data }) })
  return (
    <div className={cn("relative flex min-h-0 flex-col", className)} data-testid={`plugin-frame-${c.plugin}-${c.id}`}>
      {notice && (
        <div role="status" className="absolute top-2 right-2 left-2 z-10 rounded-md border border-line-strong bg-overlay px-3 py-2 text-xs text-ink shadow-lg" data-testid="plugin-notice">
          <span className="text-ink-4">{c.pluginTitle}: </span>
          {notice}
        </div>
      )}
      <SandboxFrame
        target={{ plugin: c.plugin, id: c.id }}
        title={`${c.pluginTitle}: ${c.title}`}
        testid="plugin-frame"
        className="min-h-0 w-full flex-1 border-0 bg-transparent"
        inbox={inbox}
        answer={(call, args) =>
          answerPlugin(call, args, {
            ...stage,
            ...(lane && { film: lane }),
            permissions,
            context,
            ...(live && { item: () => info(live) }),
            items: (): FeedItemInfo[] =>
              items
                .filter((i) => i.project === project.id)
                .map((i) => ({ ...info(i), type: i.type, notes: (i.comments ?? []).map((n) => ({ id: n.id, text: n.text, by: who(n.author), resolved: !!n.resolved })) })),
            comment: (text, pin, on) => {
              if (!byId.get(on)) throw new Error(`no item ${on} in this project`)
              return addComment(on, text, pin && { kind: "place", x: pin.x, y: pin.y }, undefined, "note")
            },
            notify: (text) => {
              setNotice(text)
              clearTimeout(timer.current)
              timer.current = setTimeout(() => setNotice(null), 6000)
            },
          })
        }
      />
    </div>
  )
}
