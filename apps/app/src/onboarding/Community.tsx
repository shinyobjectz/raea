import { useEffect, useState } from "react"
import { motion, useReducedMotion } from "motion/react"
import { Tooltip } from "radix-ui"
import Close from "~icons/solar/close-linear"
import { WEB } from "@/host"
import { Logo } from "@/publish/Logo"
import { NotOpened, useOpenPage } from "@/settings/ui"
import { Button, IconButton } from "@/ui/primitives"

// raea's Discord, offered once on a new install (Shane, 11-11: "as soon as someone downloads the app, have a modal that
// pops up and presents a link to the discord, with some sort of nice animation"). Onboarding calls welcomeToCommunity()
// the first time a run that set this computer up lands in the app; the page shows a beat later, over everything. The moment:
// the Discord mark lands, the server's channels and the people in them gather round it, then everything holds still
// (DESIGN.md: the one ambient motion is a working agent's arc). Animated with Motion, which the app's window draws (it
// runs no CSS keyframes or canvas); with reduced motion it's the same picture, still. The desktop app only: raea.app on
// the web was never downloaded.

/** the server's invite: permanent, made on the server by Shane (into #releases) */
export const DISCORD_INVITE = "https://discord.gg/ZCfeKDPgXX"

const EVENT = "raea:community"
const SEEN = "raea.community-offered"
const BLURPLE = "#5865F2"

/** A new install just landed in the app: offer the Discord, unless this computer has been offered it already. */
export function welcomeToCommunity() {
  if (WEB || offered()) return
  window.dispatchEvent(new Event(EVENT))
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

// the server's own channels (raea-discord: community, build), each landing at its place round the mark
const CHANNELS = [
  { name: "showcase", x: -122, y: -50 },
  { name: "games", x: 120, y: -56 },
  { name: "3d-and-scenes", x: -112, y: 50 },
  { name: "agents", x: 124, y: 44 },
]
// the people: dots in the site's spectral hues, drifting in from the stage's edges to sit among the channels
const PEOPLE = [
  { c: "#ff5a5f", x: -44, y: -66, s: 12, from: [-260, -130] },
  { c: "#ffb400", x: 52, y: -70, s: 10, from: [220, -150] },
  { c: "#00c48c", x: -176, y: -6, s: 14, from: [-300, 20] },
  { c: "#2f80ff", x: 178, y: -4, s: 12, from: [300, -10] },
  { c: "#a259ff", x: -38, y: 70, s: 10, from: [-200, 160] },
  { c: "#ff7ac6", x: 46, y: 66, s: 14, from: [180, 170] },
  { c: "#2de2e6", x: -186, y: 62, s: 8, from: [-320, 140] },
  { c: "#ffe14d", x: 166, y: 80, s: 8, from: [320, 170] },
] as const

const EASE = [0.16, 1, 0.3, 1] as const

export function Community() {
  const [open, setOpen] = useState(false)
  const still = !!useReducedMotion()
  const invite = useOpenPage()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // a beat after landing, so the app has drawn under it
    const on = () => (clearTimeout(timer), (timer = setTimeout(() => (remember(), setOpen(true)), 900)))
    window.addEventListener(EVENT, on)
    return () => (clearTimeout(timer), window.removeEventListener(EVENT, on))
  }, [])
  if (!open) return null

  const close = () => setOpen(false)
  // the invite in the person's browser (raea's window's app.open), then the welcome goes; one that didn't open stays,
  // saying so with the invite's link to copy
  const join = () => void invite.open(DISCORD_INVITE).then((opened) => opened && close())
  // what moves, from where, and when: nothing at all with reduced motion
  const at = (delay: number, duration = 0.6) => ({ delay, duration, ease: EASE })
  const from = <T,>(v: T) => (still ? false : v)

  // its own tooltips (the close button's): main.tsx draws this beside the App, outside the App's provider. On the app's
  // dialog layer (z-40, as FormDialog's), so a tooltip (z-50) shows over it and an agent's ask (Waiting) isn't hidden.
  return (
    <Tooltip.Provider>
    <motion.div
      className="fixed inset-0 z-40 grid place-items-center bg-ground/85 px-4 backdrop-blur-sm"
      initial={from({ opacity: 0 })}
      animate={{ opacity: 1 }}
      transition={at(0, 0.3)}
      onClick={(e) => e.target === e.currentTarget && close()}
      onKeyDown={(e) => e.key === "Escape" && close()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="community-title"
      aria-describedby="community-text"
      data-testid="community"
    >
      <motion.div
        className="relative w-full max-w-[420px] overflow-hidden rounded-3xl border border-line-strong bg-raised shadow-[var(--shadow-pop,0_30px_80px_-24px_rgba(0,0,0,0.75))]"
        initial={from({ opacity: 0, y: 18, scale: 0.97 })}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={at(0.05, 0.55)}
      >
        <IconButton label="Close" kbd="Esc" onClick={close} className="absolute top-3 right-3 z-10" data-testid="community-close">
          <Close />
        </IconButton>

        {/* the stage: the mark lands, its channels and people gather round it */}
        <div className="relative h-[196px] overflow-hidden border-b border-line" style={{ background: "radial-gradient(58% 72% at 50% 50%, rgba(88,101,242,0.24), rgba(88,101,242,0.05) 55%, transparent 80%)" }} aria-hidden>
          <div className="absolute top-1/2 left-1/2 size-0">
            {PEOPLE.map((p, i) => (
              <motion.span
                key={p.c}
                className="absolute rounded-full"
                style={{ width: p.s, height: p.s, left: p.x - p.s / 2, top: p.y - p.s / 2, background: p.c, boxShadow: `0 4px 12px -2px ${p.c}80` }}
                initial={from({ x: p.from[0] - p.x, y: p.from[1] - p.y, opacity: 0, scale: 0.6 })}
                animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                transition={at(0.5 + i * 0.06, 0.9)}
              />
            ))}
            {CHANNELS.map((ch, i) => (
              // the motion moves the point the chip is centred on (Motion owns its transform; the centring is the inner one's)
              <motion.span
                key={ch.name}
                className="absolute size-0"
                style={{ left: ch.x, top: ch.y }}
                initial={from({ x: -ch.x * 0.8, y: -ch.y * 0.8, opacity: 0, scale: 0.5 })}
                animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                transition={at(0.42 + i * 0.08, 0.7)}
              >
                <span
                  className="absolute flex h-7 items-center gap-1 rounded-full border border-line-strong bg-ground px-2.5 text-xs whitespace-nowrap text-ink-2 shadow-[0_6px_16px_-8px_rgba(0,0,0,0.8)]"
                  style={{ transform: "translate(-50%, -50%)" }}
                >
                  <span className="text-ink-4">#</span>
                  {ch.name}
                </span>
              </motion.span>
            ))}
            {/* the ring the mark sends out as it lands, once */}
            {!still && (
              <motion.span
                className="absolute -top-8 -left-8 size-16 rounded-[20px] border-2"
                style={{ borderColor: BLURPLE }}
                initial={{ opacity: 0.7, scale: 1 }}
                animate={{ opacity: 0, scale: 2.4 }}
                transition={at(0.42, 1.1)}
              />
            )}
            <motion.span
              className="absolute -top-8 -left-8 grid size-16 place-items-center rounded-[20px] text-white"
              style={{ background: BLURPLE, boxShadow: "0 14px 30px -10px rgba(88,101,242,0.75), inset 0 1px 0 rgba(255,255,255,0.25)" }}
              initial={from({ scale: 0.4, opacity: 0, rotate: -10 })}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={still ? undefined : { delay: 0.2, type: "spring", stiffness: 380, damping: 17 }}
            >
              <Logo network="discord" mono color="#fff" className="size-8" />
            </motion.span>
          </div>
        </div>

        <motion.div className="flex flex-col gap-5 px-7 pt-6 pb-7" initial={from({ opacity: 0, y: 8 })} animate={{ opacity: 1, y: 0 }} transition={at(0.3, 0.5)}>
          <div className="flex flex-col gap-2">
            <h1 id="community-title" className="text-2xl leading-tight font-medium tracking-[-0.02em] text-balance text-ink">
              Come make things with us
            </h1>
            <p id="community-text" className="text-sm leading-5 text-pretty text-ink-2">
              The raea Discord is where people share what they've made, swap what works with their agents, and get help. New releases land there first.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Button variant="primary" className="h-11 w-full justify-center text-sm [&_svg]:size-4" onClick={join} autoFocus data-testid="community-join">
              <Logo network="discord" mono />
              Join the Discord
            </Button>
            <Button className="h-9 w-full justify-center border-transparent text-ink-3" onClick={close} data-testid="community-later">
              Not now
            </Button>
          </div>
          <NotOpened unopened={invite.unopened} testid="community-unopened" />
        </motion.div>
      </motion.div>
    </motion.div>
    </Tooltip.Provider>
  )
}
