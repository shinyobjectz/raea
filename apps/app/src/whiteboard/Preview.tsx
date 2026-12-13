// A whiteboard item's card in the feed: the scene drawn once as an SVG picture, not a live editor (a feed of live
// Excalidraws would be heavy). Opening the card opens the editor.
import "./assets"
import { useEffect, useState } from "react"
import type { WhiteboardItem } from "@/model/types"
import { fontsIn, planScene, saved } from "./scene"

export function Preview({ item }: { item: WhiteboardItem }) {
  const [src, setSrc] = useState<string>()
  // drawn again when its board is saved (scene.ts save)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent).detail === item.id && setVersion((v) => v + 1)
    window.addEventListener("raea:whiteboard", on)
    return () => window.removeEventListener("raea:whiteboard", on)
  }, [item.id])
  useEffect(() => {
    let live = true
    void (async () => {
      const { exportToSvg } = await import("@excalidraw/excalidraw")
      const kept = await saved(item)
      if (!kept) await fontsIn()
      const scene = kept ?? (await planScene(item))
      const svg = await exportToSvg({
        elements: scene.elements,
        files: scene.files,
        appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: true },
        exportPadding: 24,
      })
      if (live) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`)
    })()
    return () => {
      live = false
    }
  }, [item, version])
  return (
    <div className="aspect-[2/1] overflow-hidden rounded-lg bg-stage" data-testid={`whiteboard-preview-${item.id}`}>
      {src && <img src={src} alt="" className="size-full object-contain" />}
    </div>
  )
}
