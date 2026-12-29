import { useEffect, useRef, useState } from "react"
import { copyText, openLink } from "@/lib/native"
import { Button } from "@/ui/primitives"
import { COPY } from "../copy"
import { BIG, Choice, Frame } from "../Frame"
import CheckIcon from "~icons/solar/check-circle-bold"
import { cn } from "@/lib/cn"
import { Brand } from "../brands"
import { Images } from "./Images"
import { host } from "../host"
import { AGENT_ORDER } from "@/plugins/catalog"
import type * as Wire from "../../../host/wire.ts"

// Your AI: what's already on this computer first (found and signed in: one click), else
// "Which AI do you pay for?". Picking one gets it ready in the page (host/onboard-ai.ts): its download with real bytes,
// its own sign-in (a code copied and the page opened, or the agent's page in the browser), then one test question it
// must answer before it's called connected. A failure says which part and the fix, with another AI one click away.
// Any number can be connected (Shane, 11-05): each one ready joins "Your AIs", one of them the main AI that makes the
// first project, and "Connect another AI" goes back to the cards. OpenCode is an AI of its own (OpenCode Go, Zen, or
// OpenRouter): signed in to neither, OpenRouter signs in in the browser and hands this device a key (host/openrouter.ts)
// that OpenCode runs on; with an OpenCode sign-in of its own, that account is kept.

const c = COPY.ai
type Id = keyof typeof c.options
type Provider = keyof typeof c.keyFor
type Probe = { state: "ready" | "login" | "failed"; name?: string; error?: string }
type Found = { id: Id; label: string; found: boolean; probe?: Probe }
type Connect = Wire.Connect<Id, Provider>
/** which AI a provider's key is for */
const FOR_KEY: Record<Provider, Id> = { anthropic: "claude-acp", openai: "codex-acp", google: "gemini", moonshot: "kimi", openrouter: "opencode" }
type Region = Wire.KimiRegion
/** Kimi's account system this person most likely signed up on: mainland China's by the device's timezone or language
 *  (the host guesses the same way when nothing was picked: host/acp/kimi.ts likelyRegion) */
function kimiRegion(): Region {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""
    const lang = globalThis.navigator?.language ?? ""
    return /^Asia\/(Shanghai|Chongqing|Harbin|Urumqi|Kashgar)$/.test(tz) || /^zh-(CN|Hans)/i.test(lang) ? "mainland-cn" : "global"
  } catch {
    return "global"
  }
}
const mb = (n?: number) => (n === undefined ? "?" : (n / 1_048_576).toFixed(0))

export function AI({ next, back, skip, picked }: { next: (agent: string, all: string[]) => void; back?: () => void; skip: () => void; /** the AI picked on the web (OB-E2): shown picked, connected only when the person presses it */ picked?: string }) {
  const [found, setFound] = useState<Found[] | null>(null)
  const [run, setRun] = useState<Connect | null>(null)
  const [view, setView] = useState<"pick" | "key" | "none" | "yours" | "kimi">("pick")
  const [provider, setProvider] = useState<Provider>("anthropic")
  const [key, setKey] = useState("")
  const [keyError, setKeyError] = useState("")
  const [connected, setConnected] = useState<Connect[]>([])
  const [main, setMain] = useState<Id>()
  const shown = useRef("")

  // what this computer refuses that a first turn needs (host/preflight.ts): said here, before an AI fails to connect
  // for a reason that isn't the AI's. An app without its bundled helpers still works, so that one isn't shown
  const [blocked, setBlocked] = useState<{ id: string; fix: string }[]>([])
  useEffect(() => {
    void host<{ checks: { id: string; ok: boolean; fix?: string }[] }>("/host/onboard", { op: "preflight" }).then(
      (r) => setBlocked(r.checks.filter((x) => !x.ok && x.id !== "agent" && x.fix).map((x) => ({ id: x.id, fix: x.fix! }))),
      () => {},
    )
  }, [])
  useEffect(() => {
    void host<{ agents: Found[] }>("/host/onboard", { op: "ai-find" }).then((r) => setFound(r.agents), () => setFound([]))
  }, [])

  // following a connection until it's ready or failed; a code is copied and its page opened once, as it appears, and
  // a sign-in in the browser (OpenRouter's) has its page opened once
  useEffect(() => {
    if (!run || run.phase === "ready" || run.phase === "failed") return
    // an answer that lands after Back (or a restart) is the stopped run's, not news
    let gone = false
    const t = setInterval(async () => {
      const s = await host<Connect>("/host/onboard", { op: "ai-status", id: run.id }).catch(() => null)
      if (!s || gone) return
      const once = s.login?.code ?? s.login?.url
      if (once && s.login?.url && shown.current !== once) {
        shown.current = once
        if (s.login.code) await copyText(s.login.code)
        // Claude's login opens its own page: a second tab of the same sign-in only confuses
        if (!s.login.opened) await openLink(s.login.url)
      }
      setRun(s)
    }, 1000)
    return () => ((gone = true), clearInterval(t))
  }, [run?.id, run?.phase, run?.region])

  // ready: it joins Your AIs (the first one is the main AI)
  useEffect(() => {
    if (run?.phase !== "ready") return
    setConnected((had) => [...had.filter((x) => x.id !== run.id), run])
    setMain((m) => m ?? run.id)
  }, [run?.phase, run?.id])

  const connect = (id: Id, region?: Region) => void host<Connect>("/host/onboard", { op: "ai-connect", id, region }).then(setRun, (e: Error) => setRun({ id, label: c.options[id], phase: "failed", part: "start", error: e.message }))
  // Kimi has two account systems; which one is theirs is asked before its sign-in starts
  const pick = (id: Id) => (id === "kimi" ? setView("kimi") : connect(id))
  // what's under way stops (its login, a sign-in page it waits on), so picking again starts afresh
  const cancel = (id: string) => host("/host/onboard", { op: "ai-cancel", id }).catch(() => undefined)
  const other = () => (run && run.phase !== "ready" && run.phase !== "failed" && void cancel(run.id), setRun(null), setView(connected.length ? "yours" : "pick"))
  // a sign-in started over: ChatGPT's or Google's page in the browser, which raea can't open again, is a new one
  const restart = (r: Connect) => void cancel(r.id).then(() => connect(r.id, r.region))
  const saveKey = async () => {
    setKeyError("")
    try {
      await host("/host/onboard", { op: "ai-key", provider, key })
      setKey("")
      setView("pick")
      connect(FOR_KEY[provider])
    } catch (e) {
      setKeyError((e as Error).message)
    }
  }
  const done = () => main && next(main, connected.map((x) => x.id))

  // raea.io's pick is shown picked, never connected for the person: setting up from raea.io used to connect it unasked,
  // and Claude when raea.io had none (Shane 11-14: "the onboarding autopicks my model/agent for me sometimes")
  const isOn = (id: Id) => connected.some((x) => x.id === id)

  if (run && run.phase !== "ready") return <Connecting run={run} other={other} retry={() => connect(run.id, run.region)} restart={() => restart(run)} region={(r) => connect(run.id, r)} toKey={(p) => (setProvider(p), setRun(null), setView("key"))} />

  if (run?.phase === "ready" || view === "yours") {
    const name = c.options[main as Id] ?? run?.label ?? ""
    const last = run?.phase === "ready" ? run : connected.at(-1)
    return (
      <Frame step="ai" title={c.readyTitle(last?.label ?? name)} body={connected.length > 1 ? c.yoursHint : c.readyBody(last?.label ?? name)} action={{ label: c.next, run: done, disabled: !main, testid: "onb-ai-next" }} back={back} wide>
        <section className="flex flex-col gap-2" data-testid="onb-ai-yours">
          <h2 className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{c.yours}</h2>
          {connected.map((x) => {
            const id = x.id as Id
            const isMain = id === main
            return (
              <div key={id} className="flex items-center gap-3 rounded-xl border border-line bg-raised px-4 py-3" data-testid={`onb-ai-yours-${id}`} data-main={isMain}>
                <Brand id={id} className="size-5" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] text-ink">{c.options[id] ?? x.label}</span>
                  <span className="text-xs text-ink-3" {...(x === last ? { "data-testid": "onb-ai-ready", "data-text": c.readyIn(String(x.seconds ?? 1)) } : {})}>{c.readyIn(String(x.seconds ?? 1))}</span>
                </div>
                {isMain ? (
                  <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-ink" data-testid="onb-ai-main">{c.main}</span>
                ) : (
                  <button type="button" className="rounded-md px-2 py-1 text-xs text-ink-3 hover:bg-hover hover:text-ink" data-testid={`onb-ai-make-main-${id}`} onClick={() => setMain(id)}>{c.makeMain}</button>
                )}
              </div>
            )
          })}
          <div>
            <Button className={BIG} data-testid="onb-ai-another" onClick={() => (setRun(null), setView("pick"))}>{c.another}</Button>
          </div>
        </section>
        {/* pictures and clips for the first project: made.app, or ChatGPT on its own plan (Shane, 11-05) */}
        <Images ai={isOn("codex-acp") ? "codex-acp" : (main ?? "")} useChatGPT={() => connect("codex-acp")} />
      </Frame>
    )
  }

  if (view === "key")
    return (
      <Frame step="ai" title={c.keyTitle} body={c.keyBody} back={() => setView("pick")} action={{ label: c.saveKey, run: () => void saveKey(), disabled: !key.trim(), testid: "onb-ai-key-save" }}>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(c.keyFor) as Provider[]).map((p) => (
            <Choice key={p} testid={`onb-ai-provider-${p}`} on={provider === p} label={c.keyFor[p]} onClick={() => setProvider(p)} />
          ))}
        </div>
        <input data-testid="onb-ai-key-input" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} className="w-full rounded-md border border-line-strong bg-raised px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none" />
        {keyError && <p className="text-sm text-fail" data-testid="onb-error" data-text={keyError}>{keyError}</p>}
      </Frame>
    )

  if (view === "kimi") {
    const likely = kimiRegion()
    return (
      <Frame step="ai" title={c.kimi.title} body={c.kimi.body} back={() => setView(connected.length ? "yours" : "pick")}>
        <div className="grid grid-cols-2 gap-2" data-testid="onb-ai-kimi" data-likely={likely}>
          {(["global", "mainland-cn"] as const).map((r) => (
            <button
              key={r}
              type="button"
              data-testid={`onb-ai-kimi-${r}`}
              onClick={() => (setView("pick"), connect("kimi", r))}
              className={cn(
                "flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                r === likely ? "border-accent bg-accent-soft/40" : "border-line-strong hover:border-ink-4 hover:bg-hover",
              )}
            >
              <div className="flex w-full items-center justify-between">
                <Brand id="kimi" className="size-6" />
                {r === likely && <span className="text-xs text-ink-3">{c.kimi.likely}</span>}
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-medium text-ink">{c.kimi[r].site}</span>
                <span className="text-xs text-ink-3">{c.kimi[r].where}</span>
              </div>
            </button>
          ))}
        </div>
      </Frame>
    )
  }

  if (view === "none")
    return <Frame step="ai" title={c.noneTitle} body={c.noneBody} back={() => setView("pick")} action={{ label: c.lookAround, run: skip, testid: "onb-ai-look" }} />

  const here = (found ?? []).filter((f) => f.found && !isOn(f.id))
  const rest = (Object.keys(c.options) as Id[]).filter((id) => !here.some((f) => f.id === id)).sort((a, b) => AGENT_ORDER.indexOf(a) - AGENT_ORDER.indexOf(b))
  return (
    <Frame
      step="ai"
      title={connected.length ? c.another : c.title}
      body={connected.length ? c.pickHint2 : c.body}
      back={connected.length ? () => setView("yours") : back}
      skip={connected.length ? undefined : skip}
      action={connected.length ? { label: c.next, run: done, testid: "onb-ai-next" } : undefined}
      wide
    >
      {blocked.map((b) => (
        <p key={b.id} className="rounded-md border border-fail/40 px-3 py-2 text-sm text-pretty text-ink-2" data-testid="onb-preflight" data-check={b.id}>
          {b.fix}
        </p>
      ))}
      {found === null && <p className="text-sm text-ink-3" data-testid="onb-ai-looking">{c.looking}</p>}
      {here.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="onb-ai-found">
          <h2 className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{c.foundTitle}</h2>
          {here.map((f) => {
            const ready = f.probe?.state === "ready"
            const line = ready ? c.signedIn : f.probe?.state === "login" ? c.needsSignIn : c.broken
            return (
              <div key={f.id} className={cn("flex items-center gap-4 rounded-xl border px-4 py-3.5", ready ? "border-accent/50 bg-accent-soft/40" : "border-line bg-raised")} data-testid={`onb-ai-found-${f.id}`} data-text={`${c.found(f.label)}. ${line}`}>
                <Brand id={f.id} className="size-6" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[15px] font-medium text-ink">{c.found(c.options[f.id] ?? f.label)}</span>
                  <span className="text-sm text-ink-3">{line}</span>
                </div>
                {/* Kimi not signed in asks which account system first, as its card in the grid does */}
                <Button variant={ready ? "primary" : undefined} className={BIG} data-testid={`onb-ai-use-${f.id}`} onClick={() => (ready ? connect(f.id) : pick(f.id))}>
                  {c.use(c.options[f.id] ?? f.label)}
                </Button>
              </div>
            )
          })}
        </section>
      )}
      {found !== null && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            {!connected.length && <h2 className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{here.length ? c.pickOther : c.pickTitle}</h2>}
            {!here.length && !connected.length && <p className="text-sm text-ink-3">{c.pickHint}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {rest.map((id) => {
              const on = isOn(id)
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`onb-ai-pick-${id}`}
                  aria-pressed={on || id === picked}
                  disabled={on}
                  onClick={() => pick(id)}
                  className={cn(
                    "group flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    on ? "border-line bg-raised" : id === picked ? "border-accent bg-accent-soft/40" : "border-line-strong hover:border-ink-4 hover:bg-hover",
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <Brand id={id} className="size-6" />
                    {on && <CheckIcon className="size-4 text-pass" aria-label={c.connected} />}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[15px] font-medium text-ink">{c.options[id]}</span>
                    <span className="text-xs text-ink-3">{on ? c.connected : c.plans[id]}</span>
                  </div>
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-1 text-sm">
            <button type="button" data-testid="onb-ai-key" onClick={() => setView("key")} className="-ml-1.5 rounded-md px-1.5 py-1 text-ink-3 underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline">
              {c.haveKey}
            </button>
            {!connected.length && (
              <>
                <span className="text-ink-4" aria-hidden>·</span>
                <button type="button" data-testid="onb-ai-none" onClick={() => setView("none")} className="rounded-md px-1.5 py-1 text-ink-3 underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline">
                  {c.none}
                </button>
              </>
            )}
          </div>
        </section>
      )}
    </Frame>
  )
}

function Connecting({ run, other, retry, restart, region, toKey }: { run: Connect; other: () => void; retry: () => void; restart: () => void; region: (r: Region) => void; toKey: (p: Provider) => void }) {
  const name = run.label
  if (run.phase === "failed") {
    const f = c.failed
    const why = run.needsKey ? f.needsKey(name) : run.part === "login" && run.error === "expired" ? f.expired : f[run.part ?? "start"](name)
    return (
      <Frame step="ai" title={c.title} body={why} back={other}>
        <div className="flex flex-col gap-3" data-testid="onb-ai-failed" data-part={run.part}>
          {run.error && !run.needsKey && run.error !== "expired" && (
            <p className="text-xs text-ink-3">
              {c.said} <span className="font-mono text-ink-2" data-testid="onb-error" data-text={run.error}>{run.error}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {run.needsKey ? (
              <Button className={BIG} variant="primary" data-testid="onb-ai-to-key" onClick={() => toKey(run.needsKey!)}>{c.haveKey}</Button>
            ) : (
              <Button className={BIG} variant="primary" data-testid="onb-ai-retry" onClick={retry}>{c.tryAgain}</Button>
            )}
            <Button className={BIG} data-testid="onb-ai-other" onClick={other}>{c.tryOther}</Button>
          </div>
        </div>
      </Frame>
    )
  }
  return <Setup run={run} back={other} restart={restart} region={region} />
}

/** Getting an AI ready, as three steps in one place (Shane, 11-05: "cleaner"): Download, Sign in, Test question, the
 *  one under way turning, each one done ticked in; the download a bar that fills (or sweeps while its size is unknown)
 *  and a sign-in's code under its own step. The screen stays put while the steps move. */
/** Claude's sign-in hands back a code when its page can't reach this device by itself: pasted here, sent to its login. */
function PasteCode({ id, url }: { id: string; url?: string }) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [sent, setSent] = useState(false)
  const send = async () => {
    setBusy(true)
    setError("")
    try {
      await host("/host/onboard", { op: "ai-code", id, code })
      setSent(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="mt-1 flex flex-col gap-2 animate-in fade-in duration-300" onSubmit={(e) => (e.preventDefault(), code.trim() && void send())} data-testid="onb-ai-paste">
      <p className="text-xs text-pretty text-ink-3">{sent ? c.pasteSent : c.pasteHint}</p>
      {!sent && (
        <div className="flex gap-2">
          <input
            data-testid="onb-ai-paste-code"
            autoComplete="off"
            spellCheck={false}
            placeholder={c.pastePlaceholder}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label={c.pastePlaceholder}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-ground px-3 font-mono text-sm text-ink placeholder:text-ink-4 focus:border-accent focus:outline-none"
          />
          <Button type="submit" variant="primary" className={BIG} disabled={!code.trim() || busy} data-testid="onb-ai-paste-send">{c.pasteSend}</Button>
        </div>
      )}
      {url && !sent && (
        <button type="button" onClick={() => void openLink(url)} className="self-start text-xs text-ink-3 underline-offset-4 hover:text-ink hover:underline" data-testid="onb-ai-open">
          {c.openPage}
        </button>
      )}
      {error && <p className="text-sm text-fail" data-testid="onb-error" data-text={error}>{error}</p>}
    </form>
  )
}

const STAGES = ["install", "login", "handshake"] as const
function Setup({ run, back, restart, region }: { run: Connect; back: () => void; restart: () => void; region: (r: Region) => void }) {
  const name = run.label
  const at = STAGES.indexOf(run.phase as (typeof STAGES)[number])
  const pct = run.total ? Math.min(100, Math.round(((run.got ?? 0) / run.total) * 100)) : undefined
  // how much has come: of its size when that's known (an archive, Claude's installer), else as it comes (an npx package)
  const amount = run.total ? c.size(`${mb(run.got)} of ${mb(run.total)}`) : run.got ? c.size(mb(run.got)) : undefined
  const line = run.phase === "login" ? (run.login?.code ? c.loginBody : c.browserBody) : run.phase === "handshake" ? c.checking(name) : amount ? `${c.getting(name)} ${amount}` : c.getting(name)
  const sub = (i: number) => {
    if (i < at) return [c.steps.downloaded, c.steps.signedIn, ""][i]
    if (i > at) return ""
    if (i === 0) return amount ?? c.steps.starting
    if (i === 1) return run.login?.code ? c.steps.code : c.steps.browser
    return c.steps.asking
  }
  return (
    <Frame step="ai" title={c.setupTitle(name)} body={c.setupBody} back={back}>
      <div className="flex flex-col gap-6">
        <div className="flex size-14 items-center justify-center rounded-2xl border border-line bg-raised">
          <Brand id={run.id} className="size-7" />
        </div>
        {/* what's happening, for tests and the drive scripts (blitz/drive-onboard.mjs) */}
        <p className="sr-only" data-testid="onb-ai-phase" data-phase={run.phase} data-text={line}>{line}</p>
        <ol className="flex flex-col" data-testid="onb-ai-steps">
          {STAGES.map((stage, i) => {
            const done = i < at
            const now = i === at
            return (
              <li key={stage} className="relative flex gap-3.5 pb-5 last:pb-0" data-testid={`onb-ai-step-${stage}`} data-state={done ? "done" : now ? "now" : "next"}>
                {/* the rail between steps, lit as far as the work has got */}
                {i < STAGES.length - 1 && <span aria-hidden className={cn("absolute top-[21px] -bottom-[2px] left-[9px] w-px transition-colors duration-500", done ? "bg-ink-3" : "bg-line")} />}
                <span className="relative z-10 flex size-[19px] shrink-0 items-center justify-center bg-ground">
                  {done ? (
                    <CheckIcon key="done" className="size-[19px] text-ink animate-in fade-in zoom-in-50 duration-300" aria-hidden />
                  ) : now ? (
                    <svg viewBox="0 0 20 20" className="size-[19px] text-ink" aria-hidden>
                      <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
                      <path className="onb-spin" d="M10 2a8 8 0 0 1 8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <span className="size-[9px] rounded-full border border-ink-4" aria-hidden />
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-px">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={cn("text-[15px] transition-colors duration-300", now ? "font-medium text-ink" : done ? "text-ink-2" : "text-ink-4")}>{c.steps[stage]}</span>
                    {sub(i) && <span className={cn("text-xs tabular-nums", now ? "text-ink-3" : "text-ink-4")}>{sub(i)}</span>}
                  </div>
                  {now && stage === "install" && (
                    <div className="h-1 overflow-hidden rounded-full bg-line" aria-hidden>
                      {pct === undefined ? <div className="onb-sweep h-full w-1/3 rounded-full bg-ink-2" /> : <div className="h-full rounded-full bg-ink transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />}
                    </div>
                  )}
                  {now && stage === "login" && run.login?.code && (
                    <div className="mt-1 flex flex-col gap-3 animate-in fade-in slide-in-from-top-1 duration-300">
                      <p className="font-mono text-3xl tracking-[0.2em] text-ink tabular" data-testid="onb-ai-code" data-text={run.login.code}>{run.login.code}</p>
                      <div className="flex gap-2">
                        <Button className={BIG} data-testid="onb-ai-copy" onClick={() => void copyText(run.login!.code!)}>{c.copyCode}</Button>
                        <Button className={BIG} data-testid="onb-ai-open" onClick={() => void openLink(run.login!.url!)}>{c.openPage}</Button>
                      </div>
                    </div>
                  )}
                  {now && stage === "login" && run.login?.paste && <PasteCode id={run.id} url={run.login.url} />}
                  {now && stage === "login" && !run.login?.code && !run.login?.paste && run.login?.url && (
                    <div className="mt-1 animate-in fade-in duration-300">
                      <Button className={BIG} data-testid="onb-ai-open" onClick={() => void openLink(run.login!.url!)}>{c.openPage}</Button>
                    </div>
                  )}
                  {/* ChatGPT's or Google's page in the browser: raea has no link to it, so a new sign-in is the way back */}
                  {now && stage === "login" && run.browser && !run.login?.url && (
                    <div className="mt-1 animate-in fade-in duration-300">
                      <Button className={BIG} data-testid="onb-ai-restart" onClick={restart}>{c.startAgain}</Button>
                    </div>
                  )}
                  {/* Kimi's system, said, with the other one a click away: the login starts again there */}
                  {now && stage === "login" && run.region && (
                    <p className="text-xs text-ink-3" data-testid="onb-ai-kimi-at" data-region={run.region}>
                      {c.kimi.at(c.kimi[run.region].site)}{" "}
                      <button type="button" data-testid="onb-ai-kimi-switch" className="rounded underline-offset-4 hover:text-ink hover:underline" onClick={() => region(run.region === "global" ? "mainland-cn" : "global")}>
                        {c.kimi.switchTo(c.kimi[run.region === "global" ? "mainland-cn" : "global"].site)}
                      </button>
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </Frame>
  )
}
