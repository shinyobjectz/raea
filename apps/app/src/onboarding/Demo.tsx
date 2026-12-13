// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's first-run demo.
// Delete it together with its test, or mount it again and drop this note.
import { useEffect, useState } from "react"
import { COPY } from "./copy"
import { Frame } from "./Frame"

// A look around (raea docs/onboarding.feature OB-D): real raea renders Shane has approved, read-only, for someone with
// no Mac linked yet. The list is public/tour/tour.json, served with the web app ({items: [{title, src, poster?}]});
// a starter's output joins it once he approves that starter (apps/app starters/README.md). A fuller tour, a read-only
// workspace with channels and notes, follows when the web app can run without a machine.

interface Item {
  title: string
  src: string
  poster?: string
}

const c = COPY.demo

export function Demo({ back }: { back: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}tour/tour.json`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j: { items?: Item[] }) => setItems(Array.isArray(j.items) ? j.items : []))
      .catch(() => setItems([]))
  }, [])
  return (
    <Frame step="machine" title={c.title} body={items?.length ? c.body : items ? c.empty : undefined} back={back} wide>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid="onb-demo">
        {items?.map((i) => (
          <figure key={i.src} className="flex flex-col gap-1.5" data-testid="onb-demo-item">
            <video src={i.src} poster={i.poster} controls playsInline preload="metadata" className="aspect-video w-full rounded-md bg-raised" />
            <figcaption className="text-xs text-ink-3" data-text={i.title}>{i.title}</figcaption>
          </figure>
        ))}
      </div>
    </Frame>
  )
}
