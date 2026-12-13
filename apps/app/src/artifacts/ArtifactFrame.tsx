import { mediaUrl } from "@/model/data"
import type { ArtifactItem } from "@/model/types"
import { useStore } from "@/store"
import { answer, type ArtifactInfo } from "./protocol"
import { SandboxFrame } from "./SandboxFrame"

// An agent-made artifact in the feed: its file run in the sandboxed frame (SandboxFrame), and the bridge's three calls
// answered (protocol.ts). A card's preview loads once and only reads; the open artifact follows its file.

const absolute = (u: string) => new URL(u, location.href).href

export function ArtifactFrame({ item, preview = false, className, title }: { item: ArtifactItem; preview?: boolean; className?: string; title?: string }) {
  const { sendResult, addComment, byId } = useStore()
  const live = (byId.get(item.id) ?? item) as ArtifactItem
  const info = (): ArtifactInfo => ({
    id: live.id,
    title: live.title,
    ask: live.ask,
    status: live.status,
    media: live.media.map((m) => ({ url: absolute(mediaUrl(m.path)), kind: m.kind, path: m.path })),
    preview,
    answered: live.status === "done",
  })
  return (
    <SandboxFrame
      target={{ src: item.source }}
      follow={!preview}
      title={title ?? item.title}
      testid={preview ? "artifact-preview" : "artifact-frame"}
      className={className}
      answer={(call, args) =>
        // a card's preview is for looking at: it reads its item, and acts on nothing
        preview && call !== "item"
          ? { ok: false, error: `${call}: a preview on a card can't act; open the artifact` }
          : answer(call, args, {
              item: info,
              result: (text) => sendResult(item.id, text),
              comment: (text, pin) => addComment(item.id, text, pin && { kind: "place", x: pin.x, y: pin.y }, undefined, "note"),
            })
      }
    />
  )
}
