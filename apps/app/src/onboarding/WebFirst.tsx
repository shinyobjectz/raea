// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was the browser-first onboarding of app.raea.io, retired 11-08 (web/retired.ts).
// Delete it together with its test, or mount it again and drop this note.
import { useEffect, useRef, useState } from "react"
import { api } from "@/host"
import { Button } from "@/ui/primitives"
import { COPY } from "./copy"
import { Choice, Frame } from "./Frame"
import { About } from "./steps/About"
import { Demo } from "./Demo"
import { event, load, save, type Answers, type Loaded, type Path, type Step } from "./state"

// Web first (raea docs/onboarding.feature OB-E2, OB-E3, OB-E4): signed in at app.raea.io with no Mac linked. About you
// and the AI choice run here; the AI runs on a computer, so the next screen says so, with the Mac download and the
// handoff: raea on the Mac presses "I started on the web", which opens app.raea.io/link with its code (Link.tsx), or the
// person types that code here. This page waits for the computer (the app saves its platform once signed in: "mac",
// "windows" or "linux"; every app said "mac" until 0.1.7, so that one still counts) and says where to carry on. Since v0.1.1 the app runs on the Mac,
// Windows and Linux, so each of those gets its own download here. A phone, or a system the app doesn't run on, gets the
// link to send to a computer. "Look around first" opens the demo (Demo.tsx) at any point. Every signed-in account with
// no machine lands here, free or paid: one whose onboarding is done (or that worked before onboarding shipped) skips
// the questions and starts at the machine step, so nobody signed in meets a dead end.

const c = COPY.web
const AIS = Object.keys(COPY.ai.options) as (keyof typeof COPY.ai.options)[]
/** The systems the desktop app runs on (raea.io/download/<os> sends each to its newest build). */
export type Desktop = "mac" | "windows" | "linux"
export const download = (os: Desktop) => `https://raea.io/download/${os}`
/** What a phone sends itself: raea.io, whose download buttons fit whichever computer opens it. */
export const SITE = "https://raea.io"
/** a link that looks like the primary button */
const LINK = "inline-flex h-7 items-center rounded-md bg-accent px-2.5 text-xs font-medium text-accent-ink transition-colors duration-150 hover:brightness-110"

/** What this browser runs on: a computer the app runs on, a phone or tablet (iPadOS says Macintosh but has touch), or
 * something else (ChromeOS, Linux on ARM, a BSD). */
export function platform(ua = navigator.userAgent, touch = navigator.maxTouchPoints ?? 0): Desktop | "phone" | "other" {
  if (/iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "phone"
  if (/Macintosh|Mac OS X/.test(ua)) return "mac"
  if (/Windows NT/.test(ua)) return "windows"
  // the Linux app is built for x86_64: ChromeOS (CrOS) and ARM Linux get the link instead
  return /Linux/.test(ua) && !/CrOS|aarch64|arm/i.test(ua) ? "linux" : "other"
}

const desktop = (w: ReturnType<typeof platform>): w is Desktop => w === "mac" || w === "windows" || w === "linux"
/** Whether the account's saved platform is a computer's that signed in (the app saves its own: Onboarding.tsx) */
const linked = (p?: string) => p === "mac" || p === "windows" || p === "linux"

type At = "about" | "ai" | "machine" | "linked"

export function WebFirst() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [at, setAt] = useState<At>("about")
  const [demo, setDemo] = useState(false)
  const answers = useRef<Answers>({})
  const where = platform()

  useEffect(() => {
    void load().then((l) => {
      answers.current = l.state.answers ?? {}
      const s = l.state.step
      // past onboarding, the questions aren't asked again: only the way to a machine
      setAt(!l.firstRun || s === "machine" ? "machine" : linked(answers.current.platform) ? "linked" : s === "ai" ? "ai" : "about")
      setLoaded(l)
      if (!l.firstRun) return
      event("reached", (s as Step) ?? "about", { path: pathOf(l, where) })
      // the way in this browser shows (a Mac, not a Mac, paid), kept even before a step is finished
      if (l.state.path !== pathOf(l, where)) void save({ path: pathOf(l, where) })
    })
  }, [])

  // the computer links in another window (or on another computer): it saves its platform
  useEffect(() => {
    if (at !== "machine") return
    const t = setInterval(() => {
      void load().then((l) => linked(l.state.answers?.platform) && setAt("linked"))
    }, 3000)
    return () => clearInterval(t)
  }, [at])

  if (!loaded) return null
  if (demo) return <Demo back={() => setDemo(false)} />

  const go = (to: At, patch: Answers = {}, how: "finished" | "skipped" = "finished") => {
    answers.current = { ...answers.current, ...patch }
    event(how, at === "linked" ? "machine" : at)
    void save({ step: to === "linked" ? "machine" : to, path: pathOf(loaded, where), answers: patch })
    setAt(to)
  }

  // the machine step's Back: to the AI on a first run; nothing before it otherwise
  const back = loaded.firstRun ? () => setAt("ai") : undefined

  if (at === "about")
    return <About answers={answers.current} change={(a) => ((answers.current = { ...answers.current, ...a }), void save({ answers: a }))} next={() => go("ai")} skip={() => go("ai", {}, "skipped")} />

  if (at === "ai") return <PickAI picked={answers.current.agent} next={(agent) => go("machine", { agent })} back={() => setAt("about")} skip={() => go("machine", {}, "skipped")} />

  if (at === "linked")
    return (
      <Frame step="machine" title={c.linkedTitle} body={c.linkedBody}>
        <div>
          <Button variant="primary" data-testid="onb-web-open" onClick={() => void (location.href = "raea://open")}>{c.open}</Button>
        </div>
      </Frame>
    )

  return desktop(where) ? (
    <Machine os={where} pro={loaded.plan !== "free"} linked={() => go("linked", { platform: where })} look={() => setDemo(true)} back={back} />
  ) : (
    <Elsewhere phone={where === "phone"} look={() => setDemo(true)} back={back} />
  )
}

/** "not-mac" is the path's stored name for a browser the app doesn't run on (a phone, ChromeOS), kept for the data. */
function pathOf(l: Loaded, where: ReturnType<typeof platform>): Path {
  if (l.state.path === "paid" || l.plan !== "free") return "paid"
  return desktop(where) ? "web" : "not-mac"
}

function PickAI(props: { picked?: string; next: (agent: string) => void; back: () => void; skip: () => void }) {
  const [on, setOn] = useState(props.picked)
  return (
    <Frame step="ai" title={COPY.ai.pickTitle} body={c.aiBody} back={props.back} skip={props.skip} action={{ label: c.pickAI, run: () => on && props.next(on), disabled: !on, testid: "onb-web-ai-use" }}>
      <div className="flex flex-col gap-2">
        {AIS.map((id) => <Choice key={id} testid={`onb-web-ai-${id}`} on={on === id} label={COPY.ai.options[id]} onClick={() => setOn(id)} />)}
      </div>
    </Frame>
  )
}

function Machine(props: { os: Desktop; pro: boolean; linked: () => void; look: () => void; back?: () => void }) {
  const [code, setCode] = useState("")
  const [state, setState] = useState<{ at: "idle" | "linking" } | { at: "failed"; error: string }>({ at: "idle" })
  const link = async () => {
    setState({ at: "linking" })
    try {
      const r = await api(`/v1/link/${encodeURIComponent(code.trim())}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve: true }) })
      if (r.ok) return props.linked()
      const j = (await r.json().catch(() => ({}))) as { message?: string }
      setState({ at: "failed", error: j.message ?? `raea couldn't link that code (${r.status}). Check it in the raea app and try again.` })
    } catch {
      setState({ at: "failed", error: "raea can't be reached. Check your connection and try again." })
    }
  }
  return (
    <Frame step="machine" title={c.title} body={c.body} back={props.back} skip={props.look}>
      {props.pro && <p className="text-sm text-ink-2" data-testid="onb-web-pro" data-text={c.proLine}>{c.proLine}</p>}
      <div className="flex flex-col gap-3">
        <div>
          <a href={download(props.os)} target="_blank" rel="noreferrer" className={LINK} data-testid="onb-web-download">{c.download[props.os]}</a>
        </div>
        <p className="text-sm text-ink-2" data-text={c.then}>{c.then}</p>
      </div>
      <form className="flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), void link())}>
        <label htmlFor="onb-web-code" className="text-xs text-ink-3">{c.codeLabel}</label>
        <div className="flex gap-2">
          <input id="onb-web-code" data-testid="onb-web-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} maxLength={12} className="w-40 rounded-md border border-line-strong bg-raised px-3 py-1.5 font-mono text-sm tracking-widest text-ink uppercase focus:border-accent focus:outline-none" />
          <Button type="submit" data-testid="onb-web-link" disabled={code.trim().length < 6 || state.at === "linking"}>{state.at === "linking" ? c.linking : c.link}</Button>
        </div>
        {state.at === "failed" && <p className="text-sm text-fail" data-testid="onb-error" data-text={state.error}>{state.error}</p>}
      </form>
      <p className="text-xs text-ink-4" data-testid="onb-web-waiting" data-text={c.waiting}>{c.waiting}</p>
      <div>
        <Button data-testid="onb-web-look" onClick={props.look}>{c.lookAround}</Button>
      </div>
    </Frame>
  )
}

/** A phone, or a system the app doesn't run on: the link to send to a computer it does run on. */
function Elsewhere(props: { phone: boolean; look: () => void; back?: () => void }) {
  const [copied, setCopied] = useState(false)
  const mail = `mailto:?subject=${encodeURIComponent(c.mailSubject)}&body=${encodeURIComponent(c.mailBody(SITE))}`
  const copy = () => void navigator.clipboard?.writeText(SITE).then(() => setCopied(true), () => setCopied(false))
  return (
    <Frame step="machine" title={props.phone ? c.phoneTitle : c.otherTitle} body={props.phone ? c.phoneBody : c.otherBody} back={props.back}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <a href={mail} className={LINK} data-testid="onb-web-email">{c.emailLink}</a>
          <Button data-testid="onb-web-copy" onClick={copy}>{c.copyLink}</Button>
        </div>
        {copied && <p className="text-xs text-ink-3" data-testid="onb-web-copied">{c.copied}</p>}
      </div>
      <div>
        <Button data-testid="onb-web-look" onClick={props.look}>{c.lookAround}</Button>
      </div>
    </Frame>
  )
}
