import { lazy, Suspense } from "react"
import type { WhiteboardItem } from "@/model/types"
import { useNav } from "@/nav"

const Editor = lazy(() => import("@/whiteboard/Editor").then((m) => ({ default: m.Editor })))

/** whiteboard: the scene in Excalidraw's editor, the full width of the work. A card linked to an item opens it. */
export function Whiteboard({ item }: { item: WhiteboardItem }) {
  const { open } = useNav()
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <Editor item={item} onOpenItem={open} />
    </Suspense>
  )
}
