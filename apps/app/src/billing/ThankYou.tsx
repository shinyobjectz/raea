import { useEffect, useRef, useState } from "react"
import type { ComponentType, SVGProps } from "react"
import RaeaLockup from "~icons/brand/raea-lockup"
import CloudIcon from "~icons/solar/cloud-storage-bold-duotone"
import SendIcon from "~icons/solar/plain-bold-duotone"
import DevicesIcon from "~icons/solar/monitor-smartphone-bold-duotone"
import TeamIcon from "~icons/solar/users-group-rounded-bold-duotone"
import { Logo } from "@/publish/Logo"
import { useAsk, type Provider } from "@/publish/client"
import { Button } from "@/ui/primitives"

// The page after a purchase (Shane, 11-08: "an animated confetti page thanking them"): over everything, once, when
// Stripe's Checkout comes back to app.raea.io (#…?billing=done&plan=pro, raea-api billing/routes.ts success_url) or
// when the app sees the plan change while it waits on Checkout (the plan card, Publish's Pro gate, Settings -> Plan
// call upgraded()). Colour bursts out of raea's black and white; with reduced motion the page is the same, still.

type Paid = "pro" | "team"
const EVENT = "raea:upgraded"
const SEEN = "raea.thanked"

/** Tells the app a plan was just bought: the thank-you page opens (once a session for a plan). */
export function upgraded(plan: string) {
  if (plan === "pro" || plan === "team") window.dispatchEvent(new CustomEvent(EVENT, { detail: plan }))
}

type Perk = { icon: ComponentType<SVGProps<SVGSVGElement>>; color: string; figure: string; detail: string; networks?: boolean }

// Each perk wears one of the confetti's colours: the page's colour lands on what was bought
const PERKS: Record<Paid, Perk[]> = {
  pro: [
    { icon: CloudIcon, color: "#4d94ff", figure: "250 GB synced", detail: "Every version kept and searchable" },
    { icon: SendIcon, color: "#ff5a5f", figure: "Publishing", detail: "Post now or on a schedule", networks: true },
    { icon: DevicesIcon, color: "#00c48c", figure: "The mobile app", detail: "Yours the day it launches" },
  ],
  team: [
    { icon: CloudIcon, color: "#4d94ff", figure: "2 TB synced", detail: "Pooled for the whole team" },
    { icon: SendIcon, color: "#ff5a5f", figure: "Publishing", detail: "Post now or on a schedule", networks: true },
    { icon: TeamIcon, color: "#00c48c", figure: "Up to 5 people", detail: "And 10 computers in the team's account" },
  ],
}
// the networks raea posts to today, as raea-api says now (GET /v1/connections' providers, live from CONNECTIONS_LIVE):
// one approved after its review shows here the day it's switched on (Shane, 11-11). Until raea-api answers, its
// 11-11 list; Drive brings files in and posts nowhere
const LIVE_AT_BUILD = ["youtube", "linkedin", "bluesky", "discord", "slack"]
const ORDER = ["youtube", "tiktok", "instagram", "facebook", "threads", "linkedin", "x", "bluesky", "discord", "slack"]
const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)
function useLiveNetworks(): { id: string; title: string }[] {
  const { data } = useAsk<{ providers: (Provider & { live?: boolean; posts?: boolean })[] }>("connections")
  const live = data?.providers.filter((p) => p.live && p.posts !== false && p.id !== "drive")
  return (live ?? LIVE_AT_BUILD.map((id) => ({ id, title: id }))).sort((a, b) => rank(a.id) - rank(b.id))
}

function fromHash(): Paid | null {
  const q = location.hash.split("?")[1] ?? ""
  const p = new URLSearchParams(q)
  if (p.get("billing") !== "done") return null
  return p.get("plan") === "team" ? "team" : "pro"
}

/** the billing params off the URL, so a reload doesn't thank again */
function clearHash() {
  const [path, q = ""] = location.hash.split("?")
  const p = new URLSearchParams(q)
  p.delete("billing")
  p.delete("plan")
  const rest = p.toString()
  history.replaceState(null, "", `${location.pathname}${location.search}${path}${rest ? `?${rest}` : ""}`)
}

function seen(plan: Paid): boolean {
  try {
    return sessionStorage.getItem(SEEN) === plan
  } catch {
    return false
  }
}
function remember(plan: Paid) {
  try {
    sessionStorage.setItem(SEEN, plan)
  } catch {
    // storage blocked: it may thank twice, nothing breaks
  }
}

/** asked only while the thank-you page shows, so the app doesn't ask raea-api for it otherwise */
function NetworkMarks() {
  const networks = useLiveNetworks()
  return (
    <span className="flex shrink-0 items-center gap-1.5 max-[400px]:hidden" aria-label={networks.map((n) => n.title).join(", ")}>
      {networks.map((n) => (
        <Logo key={n.id} network={n.id} className="size-3.5" />
      ))}
    </span>
  )
}

export function ThankYou() {
  const [plan, setPlan] = useState<Paid | null>(() => fromHash())
  useEffect(() => {
    const on = (e: Event) => {
      const p = (e as CustomEvent<Paid>).detail
      if (!seen(p)) setPlan(p)
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  useEffect(() => {
    if (plan) remember(plan)
  }, [plan])

  if (!plan) return null
  const close = () => (clearHash(), setPlan(null))
  const name = plan === "team" ? "raea Team" : "raea Pro"
  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center overflow-hidden bg-ground/95 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="thanks-title"
      data-testid="thank-you"
      data-text={plan}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <Confetti />
      <div className="thanks-rise relative flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-line bg-raised px-8 py-10 text-center shadow-[0_30px_80px_-20px_rgba(0,0,0,0.5)]">
        <span
          className="pointer-events-none absolute inset-x-10 top-0 h-px"
          style={{ background: "linear-gradient(90deg, transparent, #ff5a5f, #ffb400, #00c48c, #2f80ff, #a259ff, transparent)" }}
          aria-hidden
        />
        <RaeaLockup className="h-9 w-[100px] text-ink" aria-hidden />
        <div className="flex flex-col gap-2">
          <h1 id="thanks-title" className="text-[40px] leading-none font-medium tracking-[-0.03em] text-ink">Thank you</h1>
          <p className="text-base text-pretty text-ink-2">
            You're on {name}. Paying for raea keeps it independent and on your own hardware.
          </p>
        </div>
        <ul className="flex w-full flex-col overflow-hidden rounded-2xl border border-line bg-ground/60 text-left">
          {PERKS[plan].map((p, i) => (
            <li
              key={p.figure}
              className="thanks-line flex items-center gap-3.5 border-line px-4 py-3.5 not-first:border-t"
              style={{ animationDelay: `${420 + i * 110}ms` }}
            >
              <span
                className="thanks-pop grid size-10 shrink-0 place-items-center rounded-xl"
                style={{ background: `${p.color}1f`, boxShadow: `inset 0 0 0 1px ${p.color}40, 0 6px 20px -8px ${p.color}80`, color: p.color, animationDelay: `${480 + i * 110}ms` }}
                aria-hidden
              >
                <p.icon className="size-[22px]" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium text-ink">{p.figure}</span>
                <span className="text-xs leading-4 text-ink-3">{p.detail}</span>
              </span>
              {p.networks && <NetworkMarks />}
            </li>
          ))}
        </ul>
        <Button variant="primary" className="h-11 w-full justify-center text-base" onClick={close} autoFocus data-testid="thank-you-close">
          Start making
        </Button>
        <p className="text-xs text-ink-4">Your receipt is on its way by email. Manage your plan in Settings → Plan.</p>
      </div>
      <style>{`
        @keyframes thanks-rise { from { opacity: 0; transform: translateY(16px) scale(.97) } to { opacity: 1; transform: none } }
        @keyframes thanks-line { from { opacity: 0; transform: translateX(-6px) } to { opacity: 1; transform: none } }
        .thanks-rise { animation: thanks-rise .6s cubic-bezier(.2,.9,.25,1.1) both }
        @keyframes thanks-pop { from { transform: scale(.5) rotate(-12deg) } 70% { transform: scale(1.08) rotate(2deg) } to { transform: none } }
        .thanks-line { animation: thanks-line .4s ease-out both }
        .thanks-pop { animation: thanks-pop .55s cubic-bezier(.3,1.4,.5,1) both }
        @media (prefers-reduced-motion: reduce) { .thanks-rise, .thanks-line, .thanks-pop { animation: none } }
      `}</style>
    </div>
  )
}

const COLORS = ["#ff5a5f", "#ffb400", "#00c48c", "#2f80ff", "#a259ff", "#ff7ac6", "#ffe14d", "#2de2e6"]

type Bit = { x: number; y: number; vx: number; vy: number; r: number; vr: number; w: number; h: number; c: string; shape: 0 | 1; life: number }

/** Two bursts from the bottom corners and a shower from the top, falling with drag and a little flutter; done in ~5 s. */
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const size = () => {
      canvas.width = innerWidth * dpr
      canvas.height = innerHeight * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    size()
    addEventListener("resize", size)
    const bits: Bit[] = []
    const rand = (a: number, b: number) => a + Math.random() * (b - a)
    const burst = (x: number, y: number, angle: number, n: number, speed: number) => {
      for (let i = 0; i < n; i++) {
        const a = angle + rand(-0.45, 0.45)
        const v = rand(speed * 0.55, speed)
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rand(0, Math.PI), vr: rand(-0.25, 0.25), w: rand(6, 11), h: rand(8, 15), c: COLORS[(Math.random() * COLORS.length) | 0], shape: Math.random() < 0.3 ? 1 : 0, life: 1 })
      }
    }
    const W = innerWidth, H = innerHeight
    burst(0, H, -Math.PI / 3, 110, Math.max(16, H / 38))
    burst(W, H, (-2 * Math.PI) / 3, 110, Math.max(16, H / 38))
    const shower = setTimeout(() => {
      for (let i = 0; i < 90; i++) burst(rand(0, innerWidth), -20, Math.PI / 2, 1, 4)
    }, 650)
    let raf = 0
    let last = performance.now()
    const start = last
    const tick = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.7)
      last = now
      ctx.clearRect(0, 0, innerWidth, innerHeight)
      const fading = now - start > 3800
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]
        b.vx *= Math.pow(0.985, dt)
        b.vy = b.vy * Math.pow(0.985, dt) + 0.32 * dt
        b.x += (b.vx + Math.sin((now + i * 97) / 260) * 0.6) * dt
        b.y += b.vy * dt
        b.r += b.vr * dt
        if (fading) b.life -= 0.02 * dt
        if (b.y > innerHeight + 40 || b.life <= 0) {
          bits.splice(i, 1)
          continue
        }
        ctx.save()
        ctx.globalAlpha = Math.max(0, b.life)
        ctx.translate(b.x, b.y)
        ctx.rotate(b.r)
        ctx.fillStyle = b.c
        if (b.shape) {
          ctx.beginPath()
          ctx.arc(0, 0, b.w / 2.2, 0, Math.PI * 2)
          ctx.fill()
        } else {
          // a strip seen turning: its height swings with the spin
          ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 1.7)))
        }
        ctx.restore()
      }
      if (bits.length || now - start < 1200) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => (cancelAnimationFrame(raf), clearTimeout(shower), removeEventListener("resize", size))
  }, [])
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 size-full" aria-hidden data-testid="thank-you-confetti" />
}
