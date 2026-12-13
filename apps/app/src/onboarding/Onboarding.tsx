import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { WEB } from "@/host"
import { OS } from "@/lib/machine"
import { ask as library } from "@/library/client"
import { load, save, event, type Answers, type Loaded, type Path, type State, type Step } from "./state"
import { Welcome } from "./steps/Welcome"
import { SignIn } from "./steps/SignIn"
import { About } from "./steps/About"
import { AI } from "./steps/AI"
import { Agent } from "./steps/Agent"
import { Workspace as WorkspaceStep } from "./steps/Workspace"
import { COPY } from "./copy"
import { Connect } from "./steps/Connect"
import { PlanCard } from "./steps/PlanCard"
import { reasons } from "./offer"
import { FirstSession } from "./FirstSession"
import { ProMoment } from "./ProMoment"
import { welcome } from "./Tour"
import { Waiting } from "@/agent/Waiting"
import { openLink } from "@/lib/native"
import { Frame } from "./Frame"
import { gated as gatedOf, phaseName, phaseOf, type Phase } from "./phase"
import { ShellBones } from "@/ui/Loading"
import { useSettings } from "@/settings/store"

/** raea.io's account pages, where onboarding happens (raea.io/account, apps/site src/account) */
const WEB_ACCOUNT = "https://raea.io/account/"

// A new person's first run (raea docs/onboarding.feature OB0): before the app, once. The host (or raea-api on the web)
// says whether this is a first run; an account that has finished, or worked before onboarding shipped, goes straight
// to the app. Every step after the way in can be skipped, and the step is saved as it's reached, so quitting resumes
// there on any device. The steps after About you arrive with OB-4 (Your AI), OB-5 (Your project) and OB-7 (Connect,
// Plan); until a step exists, the flow goes on to the next one that does.

/** The steps in order, after the way in. */
// Your AI, then its face (A8, Shane 11-14: "allow for this in the onboarding flows")
// Your workspace before Your project, where the Mac has none yet (steps/Workspace.tsx; Shane 11-14: "no default anything")
// Your project is no step of its own now: the studio is made with Get Started in it (host/get-started.ts), and that is
// the first project (Shane 11-14: "make sure a new user doesn't have a '<name>'s studio' project + Get Started. it
// should only be Get Started"). A run saved at "project" goes on to the step after it.
const ORDER: Step[] = ["ai", "agent", "about", "workspace", "project", "connect", "plan"]
const BUILT = new Set<Step>(["welcome", "signin", "about", "ai", "agent", "workspace", "connect", "plan"])
/** Get Started's feed (disk.ts names a project's feed f-<folder>): where a new studio lands. A studio without one
 *  (made before, or by an agent) lands in the Inbox, as App's route does for a feed the listing never brings. */
const GET_STARTED = "#/feed/f-get-started"

function nextOf(step: Step): Step {
  const i = ORDER.indexOf(step)
  const rest = i < 0 ? ORDER : ORDER.slice(i + 1)
  return rest.find((s) => BUILT.has(s)) ?? "done"
}

/** `v3`: raea.app v3's window (v3/places.tsx), where onboarding is a layer over raea cloud's dashboard: the studio is
 *  this computer's own raea cloud workspace, there from the start, so there's no studio to name; and v2's feed hints
 *  and an agent's waiting ask (v2's own sessions) have no place there: an agent's asks are its stops in the Inbox */
/** a step with nothing to ask here: it passes once drawn */
function Passes({ on }: { on: () => void }) {
  useEffect(() => on(), [on])
  return <ShellBones />
}

export function Onboarding({ children, v3 = false }: { children: ReactNode; v3?: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [step, setStep] = useState<Step>("welcome")
  const [via, setVia] = useState<"github" | "google" | "apple" | "link">("github")
  const [linked, setLinked] = useState(false)
  const footage = useRef(false)
  // this run set the Mac up (a first run, or raea.io's answers being set up here): landing in the app offers the Discord
  const setUpHere = useRef(false)
  const answers = useRef<Answers>({})
  const { settings, set } = useSettings()

  /** Where to start from the saved state: the web's "machine" step is the Mac's Your AI, with the web's pick (OB-E2). */
  const resume = useCallback((l: Loaded) => {
    answers.current = l.state.answers ?? {}
    let s: Step = l.state.step ?? "welcome"
    // signed in already (the web, or a Mac signed in before): the way in is behind them
    if ((l.signedIn || WEB) && (s === "welcome" || s === "signin")) s = "ai"
    // a sign-in left unfinished starts again at the way in: how it was begun isn't kept, and the step on its own began
    // GitHub's device sign-in (copying a code and opening GitHub unasked), which the way in no longer offers (11-15)
    else if (s === "signin") s = "welcome"
    if (s === "machine") s = "ai"
    if (!BUILT.has(s) && s !== "done") s = nextOf(s)
    // a computer signed in says so, by its system, which moves a web page waiting for it on (WebFirst.tsx); every
    // computer said "mac" until 0.1.7, so a Windows PC's account read as a Mac's
    if (l.signedIn && !WEB && answers.current.platform !== OS) void save({ answers: { platform: OS } })
    setStep(s)
    setLoaded(l)
    return s
  }, [])

  // Sign in (Settings -> Account, on a host where signing in is optional: a dev host, the tests) asks for the way in:
  // it shows over the app until the person is signed in or puts it away (Shane 11-15: "it should kick me out to have to
  // sign into the app from the auth provider screen", not sign in from a card in Settings)
  const [wantIn, setWantIn] = useState(false)
  useEffect(() => {
    const ask = () => (setWantIn(true), setStep("welcome"))
    window.addEventListener("raea:sign-in", ask)
    return () => window.removeEventListener("raea:sign-in", ask)
  }, [])
  // signing out (Settings -> Account) puts a signed-in-only app back at the way in
  useEffect(() => {
    const out = () => (setLoaded((l) => l && { ...l, signedIn: false }), setStep("welcome"))
    window.addEventListener("raea:signed-out", out)
    return () => window.removeEventListener("raea:signed-out", out)
  }, [])

  useEffect(() => {
    void load().then((l) => {
      if (l.firstRun || l.setup) setUpHere.current = true
      const s = resume(l)
      if (l.firstRun) event("reached", s, { path: l.state.path ?? (WEB ? "web" : "desktop") })
    })
  }, [resume])

  const go = useCallback((to: Step, patch: State = {}, how: "finished" | "skipped" = "finished") => {
    setStep((from) => {
      event(how, from)
      if (to !== "done") event("reached", to)
      return to
    })
    void save({ ...patch, step: to, ...(to === "done" ? { done_at: Date.now() } : {}) })
  }, [])

  const change = useCallback((a: Answers) => {
    answers.current = { ...answers.current, ...a }
    void save({ answers: a })
  }, [])

  // asked for (above), the way in is required until signed in
  const asked: Loaded | null = loaded && wantIn && !loaded.signedIn ? { ...loaded, required: true } : loaded
  // the footage folder that was too big to read during onboarding: read now that the app is here, once
  const inApp = !!asked && !gatedOf(asked, WEB) && (!asked.firstRun || step === "done" || step === "landed")
  useEffect(() => {
    const source = answers.current.footageLater
    if (!inApp || !source) return
    answers.current = { ...answers.current, footageLater: null }
    void library("scan", { source }).then(() => save({ answers: { footageLater: null } }), () => undefined)
  }, [inApp])
  // the AI picked in Your AI is the primary (Settings → Agents) until the person picks another there: set as they pick
  // it (pickAI, below). This sets it for those who finished onboarding before that, once they are in the app, and never
  // while this computer's set-up is still to come: raea.io's pick was made the primary before the person picked here, and
  // their pick here never replaced it (Shane 11-14: a ChatGPT primary with Claude picked and named)
  useEffect(() => {
    const picked = answers.current.agent
    if (inApp && !loaded?.setup && picked && !settings.chatOn) set("chatOn", picked)
  }, [inApp, loaded?.setup, settings.chatOn, set])
  const pickAI = (agent: string | undefined) => void (agent && set("chatOn", agent))
  // a new install's first landing in the app: raea's tour, then its Discord, each once (Tour.tsx, Community.tsx)
  useEffect(() => {
    if (!inApp || !setUpHere.current) return
    setUpHere.current = false
    welcome()
  }, [inApp])

  const phase = phaseOf(asked, step, WEB)
  return (
    <>
      {/* the phase, for agents and tests (phase.ts): out of sight and out of the accessibility tree, read through its
          data-text (laid out, so the page host's ui tool lists it) */}
      <span aria-hidden className="sr-only" data-testid="onb-phase" data-text={phaseName(phase)} />
      {screen(phase)}
    </>
  )

  function screen(phase: Phase): ReactNode {
    // while the host answers: the app's shapes where the app will be, not a blank window (ui/Loading.tsx)
    if (phase.kind === "loading" || !loaded) return <ShellBones />
    // raea.app signed in: onboarding is finished on raea.io first, then this computer sets itself up from its answers
    if (phase.kind === "finish-on-web")
      return <FinishOnWeb recheck={() => void load().then((l) => (answers.current = l.state.answers ?? {}, setLoaded(l)))} />
    if (phase.kind === "mac-setup") {
      const l = loaded
      const ready = () => (void save({ mac_setup_at: Date.now() }), setLoaded({ ...l, setup: null, firstRun: false }))
      // the person picks: the AI picked on raea.io is shown picked, but nothing connects until they press it, and with
      // none picked there no AI is guessed (Shane 11-14: "the onboarding autopicks my model/agent for me sometimes":
      // it connected raea.io's pick unasked, and Claude when raea.io had none)
      if (phase.part === "ai")
        return (
          <AI
            picked={answers.current.agent}
            next={(agent, agents) => {
              answers.current = { ...answers.current, agent, agents }
              pickAI(agent)
              void save({ answers: { agent, agents } })
              setStep("agent")
            }}
            skip={() => setStep("agent")}
          />
        )
      if (phase.part === "agent") return <Agent ai={answers.current.agent} next={() => (v3 ? ready() : setStep("project"))} back={() => setStep("ai")} skip={() => (v3 ? ready() : setStep("project"))} />
      // the studio, named where this computer has none (a shipped app has no default one) and made with Get Started in it,
      // then the app on Get Started's feed: no other project is made (a new project waits for the person's first move).
      // A Mac with a studio already goes straight on (the step answers next at once)
      return <WorkspaceStep person={l.person} next={() => ((location.hash = GET_STARTED), ready())} back={() => setStep("agent")} skip={ready} />
    }
    if (phase.kind === "app")
      return (
        <>
          {children}
          {linked && <Linked />}
          {!v3 && answers.current.channel && <FirstSession answers={answers.current} footage={footage.current} posted={false} />}
          <ProMoment />
          {!v3 && <Waiting />}
        </>
      )

    const path = (p: Path) => ({ path: p })
    // once the first project is made its AI is already at work: the app stays mounted (hidden) under Connect and the
    // plan, so the agent's session opens and the starter's prompt goes out while the person carries on here (OB4)
    const behind = (step: ReactNode) =>
      answers.current.channel ? (
        <>
          <div className="hidden" aria-hidden>{children}</div>
          {step}
          {/* the AI is at work behind these steps: a permission it asks for comes to the person here */}
          <Waiting anywhere />
        </>
      ) : (
        step
      )
    switch (phase.step) {
      case "welcome":
        return (
          <Welcome
            signIn={(p) => (setVia(p), go("signin", path("desktop")))}
            fromWeb={() => (setVia("link"), go("signin", path("web")))}
            notNow={wantIn && !loaded.required ? () => setWantIn(false) : undefined}
          />
        )
      case "signin":
        // signed in: the account's own state, which may have got further on the web or another computer (OB-E6)
        return (
          <SignIn
            via={via}
            done={() =>
              void load().then((l) => {
                event("finished", "signin")
                // just signed in, whatever the helper's answer was read before it caught up
                resume({ ...l, signedIn: true })
                // an account that finished onboarding elsewhere: one line, and the Inbox
                if (!l.firstRun) (setLinked(true), (location.hash = "#/"))
              })
            }
            back={() => go("welcome", {}, "skipped")}
          />
        )
      case "about":
        return (
          <About
            answers={answers.current}
            change={change}
            next={() => go(nextOf("about"))}
            back={() => go("agent", {}, "skipped")}
            skip={() => go(nextOf("about"), {}, "skipped")}
          />
        )
      case "ai":
        return (
          <AI
            next={(agent, agents) => {
              answers.current = { ...answers.current, agent, agents }
              pickAI(agent)
              go(nextOf("ai"), { answers: { agent, agents } })
            }}
            // the first step after the way in: back to it, unless the way in is already behind them (signed in, the web)
            back={loaded.signedIn || WEB ? undefined : () => go("welcome", {}, "skipped")}
            skip={() => go(nextOf("ai"), {}, "skipped")}
            picked={answers.current.agent}
          />
        )
      case "agent":
        return <Agent ai={answers.current.agent} next={() => go(nextOf("agent"))} back={() => go("ai", {}, "skipped")} skip={() => go(nextOf("agent"), {}, "skipped")} />
      case "workspace":
        // made with Get Started in it, which is the first project: the app opens on its feed once onboarding is done.
        // Skipped, the app asks for a studio itself (shell/SetUp.tsx), which makes Get Started the same way
        if (v3) return <Passes on={() => go(nextOf("workspace"), {}, "skipped")} />
        return <WorkspaceStep person={loaded.person} next={() => ((location.hash = GET_STARTED), go(nextOf("workspace")))} back={() => go("about", {}, "skipped")} skip={() => go(nextOf("workspace"), {}, "skipped")} />
      case "connect":
        return behind(
          <Connect
            answers={answers.current}
            // no Back: the first project is already being made behind this step
            next={(added, later) => {
              footage.current = added
              if (later) answers.current = { ...answers.current, footageLater: later }
              go(nextOf("connect"), later ? { answers: { footageLater: later } } : {})
            }}
            skip={() => go(nextOf("connect"), {}, "skipped")}
          />,
        )
      case "plan": {
        // signed out: no plan card (the account is offered later, where it helps)
        if (!loaded.signedIn) return behind(<Skip to={() => go(nextOf("plan"), {}, "skipped")} />)
        const team = reasons(answers.current, { footage: footage.current }).includes("team")
        return behind(
          <PlanCard
            answers={answers.current}
            footage={footage.current}
            // the Team reason says they're on its list, so they are
            next={() => go(nextOf("plan"), team ? { answers: { waitlist: "team" } } : {})}
            back={() => go("connect", {}, "skipped")}
          />,
        )
      }
    }
  }
}

/** "This Mac is linked" (OB-E6), for a few seconds over the Inbox. */
function Linked() {
  const [shown, setShown] = useState(true)
  useEffect(() => void setTimeout(() => setShown(false), 4000), [])
  if (!shown) return null
  return (
    <p role="status" data-testid="onb-linked" data-text={COPY.signIn.linked} className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-line-strong bg-raised px-3 py-2 text-sm text-ink shadow-[var(--shadow-pop,0_10px_15px_-3px_rgb(0_0_0/0.1),0_4px_6px_-4px_rgb(0_0_0/0.1))]">
      {COPY.signIn.linked}
    </p>
  )
}

/** Signed in on this computer, onboarding not finished on raea.io yet: it opens there, and this asks until it is. */
function FinishOnWeb({ recheck }: { recheck: () => void }) {
  const c = COPY.setup
  useEffect(() => {
    void openLink(WEB_ACCOUNT)
    const t = setInterval(recheck, 3000)
    return () => clearInterval(t)
  }, [])
  return (
    <Frame step="welcome" title={c.webTitle} body={c.webBody} action={{ label: c.openWeb, run: () => void openLink(WEB_ACCOUNT), testid: "onb-open-web" }}>
      <p className="text-sm text-ink-3" data-testid="onb-web-waiting">{c.waiting}</p>
    </Frame>
  )
}

/** A step with nothing to show this person: passes on by itself. */
function Skip({ to }: { to: () => void }) {
  useEffect(() => void to(), [])
  return <div className="h-dvh bg-ground" data-testid="onb-waiting" />
}
