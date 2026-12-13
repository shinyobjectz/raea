// The player's picture while the key panel asks it for a colour (raea docs/timeline.feature TL7h): a crosshair over
// it and CapCut's ring under the pointer; a press on the clip's picture reads the colour there from its file where the
// player is in it (host/colour.ts) and gives it to the key. Esc, or the panel's pick again, stops asking. The press is
// the picker's alone: it leaves no comment and doesn't play.
import { type RefObject, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { askColour, pictureShare, useColourAsk } from "./pick"

export function PickOver({ video }: { video?: RefObject<HTMLVideoElement | null> }) {
  const ask = useColourAsk()
  const [ring, setRing] = useState<{ x: number; y: number }>()
  const [said, setSaid] = useState<string>()
  const [reading, setReading] = useState(false)
  useEffect(() => {
    setSaid(undefined)
    if (!ask) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      askColour(undefined)
    }
    window.addEventListener("keydown", esc, true)
    return () => window.removeEventListener("keydown", esc, true)
  }, [ask])
  const v = video?.current
  if (!ask || !v?.parentElement) return null
  const host = v.parentElement

  const press = async (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    // the clip's own picture: a project's file laid over the film, or the film's
    const el = ask.over ? [...host.querySelectorAll<HTMLElement>("[data-testid^='file-over-']")].find((x) => x.dataset.testid === `file-over-${ask.clip}`) : v
    if (!el) return setSaid("It isn't on the picture here: put the playhead over it")
    // (by tag, not instanceof: raea's window has its own element classes)
    const still = el.tagName === "IMG"
    const img = el as HTMLImageElement, vid = el as HTMLVideoElement
    const r = host.getBoundingClientRect()
    const box = { left: r.left + el.offsetLeft, top: r.top + el.offsetTop, w: el.offsetWidth || r.width, h: el.offsetHeight || r.height }
    // its own size, or (not known yet) the box's: the picture filling it
    const [nw, nh] = still ? [img.naturalWidth, img.naturalHeight] : [vid.videoWidth, vid.videoHeight]
    const at = pictureShare({ x: e.clientX, y: e.clientY }, box, el.style.transform, nw && nh ? { w: nw, h: nh } : { w: box.w, h: box.h })
    if (!at) return setSaid("That's off its picture: pick on it")
    setReading(true)
    setSaid(undefined)
    try {
      const url = (still ? img.currentSrc : vid.currentSrc) || el.getAttribute("src") || ""
      const res = await fetch("/host/colour", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, at: still ? 0 : vid.currentTime, x: at.x, y: at.y }) })
      if (!res.ok) throw new Error(await res.text())
      const { color } = (await res.json()) as { color: string }
      ask.done(color)
      askColour(undefined)
    } catch (err) {
      setSaid(`The colour couldn't be read: ${(err as Error).message}`)
    } finally {
      setReading(false)
    }
  }

  return createPortal(
    <div
      className="absolute inset-0 z-50 cursor-crosshair"
      onPointerDown={(e) => void press(e)}
      onClick={(e) => e.stopPropagation()}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setRing({ x: e.clientX - r.left, y: e.clientY - r.top })
      }}
      onPointerLeave={() => setRing(undefined)}
      data-testid="pick-over"
      data-reading={reading || undefined}
    >
      <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-md border border-line bg-overlay/90 px-2 py-0.5 text-2xs text-ink-2" data-testid="pick-hint">
        {said ?? (reading ? "Reading the colour…" : "Press on the colour to take out · Esc to stop")}
      </span>
      {ring && <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)]" style={{ left: ring.x, top: ring.y }} aria-hidden />}
    </div>,
    host,
  )
}
