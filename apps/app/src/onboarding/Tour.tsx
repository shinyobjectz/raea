import { useEffect, useRef, useState } from "react"
import { motion, useReducedMotion } from "motion/react"
import { Tooltip } from "radix-ui"
import Close from "~icons/solar/close-linear"
import { WEB } from "@/host"
import { IconButton } from "@/ui/primitives"
import { welcomeToCommunity } from "./Community"

// raea's tour (Shane, 11-26: "an overview tutorial that pops up when the new app installs for the first time explaining
// how the app works ... make sure accessible from settings too to rewatch"): a narrated film of the loop (Ideate, the
// review, a client's link, a workflow, an agent) and what Pro and Studio add, made in ~/Studio/internal/projects/app-tour.
// Offered once, the first time a run that set this computer up lands in the app, before raea's Discord (Community.tsx);
// Settings › Help's "Watch the tour" opens it again (the raea:tour event). The film is published on raea's media
// host, not shipped in the app, so a new cut needs no new app; until it's there, nothing here shows.
// The desktop app only: raea.app on the web was never installed.

/** the film: a new cut is a new name here, so it's offered again only by a new app */
export const TOUR = { src: "https://media.raea.io/app-tour/v2.mp4", poster: "https://media.raea.io/app-tour/v2.jpg" }

const EVENT = "raea:tour"
const SEEN = "raea.tour-offered"

let ready: Promise<boolean> | null = null
/** whether the film is published: its metadata loads (a video element needs no CORS, as a fetch would) */
export function tourReady(): Promise<boolean> {
  return (ready ??= new Promise<boolean>((done) => {
    if (WEB || typeof document === "undefined") return done(false)
    const v = document.createElement("video")
    const end = (ok: boolean) => (clearTimeout(timer), v.removeAttribute("src"), v.load(), done(ok))
    const timer = setTimeout(() => end(false), 8000)
    v.preload = "metadata"
    v.muted = true
    v.onloadedmetadata = () => end(true)
    v.onerror = () => end(false)
    v.src = TOUR.src
  }).then((ok) => (ok || (ready = null), ok)))
}
export function useTourReady(): boolean {
  const [ok, setOk] = useState(false)
  useEffect(() => void tourReady().then(setOk), [])
  return ok
}

/** A new install just landed in the app: the tour, once, then raea's Discord (or the Discord alone, when this computer
 *  has seen the tour or the film isn't published) */
export function welcome() {
  if (WEB) return
  if (offered()) return welcomeToCommunity()
  void tourReady().then((ok) => (ok ? (remember(), window.dispatchEvent(new CustomEvent(EVENT, { detail: { first: true } }))) : welcomeToCommunity()))
}

function offered(): boolean {
  try {
    return localStorage.getItem(SEEN) !== null
  } catch {
    return false
  }
}
function remember() {
  try {
    localStorage.setItem(SEEN, String(Date.now()))
  } catch {
    // storage blocked: it may be offered again next time, nothing breaks
  }
}

export function Tour() {
  const [open, setOpen] = useState<{ first: boolean } | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const still = !!useReducedMotion()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // a beat after landing (the first time), so the app has drawn under it; at once from Settings
    const on = (e: Event) => {
      const first = !!(e as CustomEvent<{ first?: boolean }>).detail?.first
      clearTimeout(timer)
      timer = setTimeout(() => setOpen({ first }), first ? 900 : 0)
    }
    window.addEventListener(EVENT, on)
    return () => (clearTimeout(timer), window.removeEventListener(EVENT, on))
  }, [])
  // it starts by itself with its sound; a window that refuses sound before a press leaves its own play button
  useEffect(() => {
    if (open) void video.current?.play().catch(() => {})
  }, [open])
  if (!open || WEB) return null

  const close = () => {
    video.current?.pause()
    setOpen(null)
    // the first time, raea's Discord follows (once, as ever)
    if (open.first) welcomeToCommunity()
  }
  const from = <T,>(v: T) => (still ? false : v)
  const EASE = [0.16, 1, 0.3, 1] as const

  // on the app's dialog layer (z-40, as Community's), so a tooltip (z-50) shows over it
  return (
    <Tooltip.Provider>
      <motion.div
        className="fixed inset-0 z-40 grid place-items-center bg-ground/85 px-6 backdrop-blur-sm"
        initial={from({ opacity: 0 })}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3, ease: EASE }}
        onClick={(e) => e.target === e.currentTarget && close()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        role="dialog"
        aria-modal="true"
        aria-label="A look around raea"
        data-testid="tour"
      >
        <motion.div
          className="relative w-full max-w-[960px] overflow-hidden rounded-3xl border border-line-strong bg-raised shadow-[var(--shadow-pop,0_30px_80px_-24px_rgba(0,0,0,0.75))]"
          initial={from({ opacity: 0, y: 18, scale: 0.97 })}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.05, duration: 0.55, ease: EASE }}
        >
          <IconButton label="Close" kbd="Esc" onClick={close} className="absolute top-3 right-3 z-10" data-testid="tour-close">
            <Close />
          </IconButton>
          <video
            ref={video}
            className="block aspect-video w-full bg-black"
            src={TOUR.src}
            poster={TOUR.poster}
            controls
            playsInline
            onEnded={close}
            data-testid="tour-video"
          />
        </motion.div>
      </motion.div>
    </Tooltip.Provider>
  )
}
