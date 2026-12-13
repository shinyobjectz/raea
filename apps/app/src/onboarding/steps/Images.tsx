import { useEffect, useRef, useState, type ReactNode } from "react"
import Fal from "~icons/lobe/fal-color"
import CheckIcon from "~icons/solar/check-circle-bold"
import { openLink } from "@/lib/native"
import { Button } from "@/ui/primitives"
import { Brand } from "../brands"
import { COPY } from "../copy"
import { BIG } from "../Frame"
import { host } from "../host"
import madeMark from "../marks/made.png"
import type { Link } from "../../../host/wire.ts"

// Images and video, on Your AI's ready screen (raea docs/onboarding.feature OB2): the AI writes and edits; pictures and
// clips come from whichever of these the person connects, used by `raea gen` whichever AI asks (with no made.app key,
// its picture steps go to fal, then OpenRouter: raea io/gen route.rs).
// - made.app: every image and video model. A key pasted here, checked against made.app first (host made-key). made.app
//   has no sign-in that gives one: its OAuth tokens open only its MCP server, never the API `raea gen` calls.
// - OpenRouter: its own sign-in in the browser hands over a key (host/openrouter.ts), the same key an OpenRouter AI uses.
// - fal: a key pasted here, checked against fal first and kept as a Plugins account (host fal-key).
// - ChatGPT: images on its own plan, as an AI.
// Rows look like Your AIs' rows above them, each with the service's mark and its button. Asked once, here; skipping
// it is fine, and Settings → Plugins has every one of them.

const c = COPY.images
type SignIn = Link | null
type Have = { made: boolean; openrouter: boolean; fal: boolean }

export function Images({ ai, useChatGPT }: { ai: string; useChatGPT: () => void }) {
  const [have, setHave] = useState<Have | null>(null)
  const [signin, setSignin] = useState<SignIn>(null)
  const [error, setError] = useState("")
  const alive = useRef(true)
  useEffect(() => ((alive.current = true), () => void (alive.current = false)), [])
  const none = { made: false, openrouter: false, fal: false }
  useEffect(() => void host<Have>("/host/onboard", { op: "images" }).then((r) => setHave({ ...none, ...r }), () => setHave(none)), [])
  const got = (k: keyof Have) => setHave((h) => ({ ...(h ?? none), [k]: true }))

  // while OpenRouter's sign-in is open in the browser, ask the host how it went
  useEffect(() => {
    if (signin?.state !== "waiting") return
    const t = setInterval(async () => {
      const r = await host<Have & { signin: SignIn }>("/host/onboard", { op: "images" }).catch(() => null)
      if (!r || !alive.current) return
      setSignin(r.signin)
      if (r.openrouter && r.signin?.state === "signed-in") got("openrouter")
      if (r.signin?.state === "failed") setError(r.signin.error ?? "")
    }, 1000)
    return () => clearInterval(t)
  }, [signin?.state])

  const signIn = async () => {
    setError("")
    try {
      const { url } = await host<{ url: string }>("/host/onboard", { op: "openrouter-signin" })
      setSignin({ state: "waiting" })
      void openLink(url)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const chatgpt = ai === "codex-acp"
  const waiting = signin?.state === "waiting" && !have?.openrouter

  return (
    <section className="flex flex-col gap-2" data-testid="onb-images">
      <div className="flex flex-col gap-1 pt-4">
        <h2 className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{c.title}</h2>
        <p className="text-sm text-pretty text-ink-3">{c.body}</p>
      </div>

      <KeyRow
        id="made"
        mark={<img src={madeMark} alt="" className="size-full" />}
        name={c.made}
        line={c.madeLine}
        doneLine={c.madeDone}
        done={have?.made}
        op="made-key"
        placeholder="made_sk_…"
        label={c.madeKey}
        get={c.madeGet}
        keysPage="https://www.made.app/account/api-keys"
        onSaved={() => got("made")}
      />

      <Row
        mark={<Brand id="opencode" className="size-5" />}
        name={c.openrouter}
        line={have?.openrouter ? c.openrouterDone : waiting ? c.openrouterWaiting : c.openrouterLine}
        done={!!have?.openrouter}
        testid="onb-images-openrouter"
        action={
          have?.openrouter === false &&
          (waiting ? (
            <span className="flex items-center gap-2 text-xs text-ink-3" data-testid="onb-images-openrouter-waiting">
              <Spinner /> {c.inBrowser}
            </span>
          ) : (
            <Button className={BIG} data-testid="onb-images-openrouter-signin" onClick={() => void signIn()}>
              {c.openrouterSignIn}
            </Button>
          ))
        }
      >
        {error && <p className="text-sm text-fail" data-testid="onb-error" data-text={error}>{error}</p>}
      </Row>

      <KeyRow
        id="fal"
        mark={<Fal aria-hidden className="size-5" />}
        name={c.fal}
        line={c.falLine}
        doneLine={c.falDone}
        done={have?.fal}
        op="fal-key"
        placeholder={c.falPlaceholder}
        label={c.falKey}
        get={c.falGet}
        keysPage="https://fal.ai/dashboard/keys"
        onSaved={() => got("fal")}
      />

      <Row
        mark={<Brand id="codex-acp" className="size-5" />}
        name={c.chatgpt}
        line={chatgpt ? c.chatgptDone : c.chatgptLine}
        done={chatgpt}
        testid="onb-images-chatgpt"
        action={chatgpt ? null : <Button className={BIG} data-testid="onb-images-chatgpt-use" onClick={useChatGPT}>{c.chatgptUse}</Button>}
      />
    </section>
  )
}

/** A service connected by a key: Add a key opens the field, with a link to the service's keys page; the host checks the
 *  key with the service before keeping it (`op`). */
function KeyRow(p: { id: string; mark: ReactNode; name: string; line: string; doneLine: string; done?: boolean; op: string; placeholder: string; label: string; get: string; keysPage: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const save = async () => {
    setBusy(true)
    setError("")
    try {
      await host("/host/onboard", { op: p.op, key })
      setKey("")
      p.onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const t = `onb-images-${p.id}`
  return (
    <Row
      mark={p.mark}
      name={p.name}
      line={p.done ? p.doneLine : p.line}
      done={!!p.done}
      testid={t}
      action={p.done === false && !open && (
        <Button className={BIG} data-testid={`${t}-add`} onClick={() => setOpen(true)}>
          {c.addKey}
        </Button>
      )}
    >
      {p.done === false && open && (
        <form className="flex flex-col gap-2 border-t border-line pt-3" onSubmit={(e) => (e.preventDefault(), key.trim() && void save())}>
          <div className="flex gap-2">
            <input
              autoFocus
              data-testid={`${t}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={p.placeholder}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-label={p.label}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-ground px-3 font-mono text-sm text-ink placeholder:text-ink-4 focus:border-accent focus:outline-none"
            />
            <Button type="submit" variant="primary" className={BIG} disabled={!key.trim() || busy} data-testid={`${t}-save`}>
              {busy ? c.checking : c.save}
            </Button>
          </div>
          <button type="button" onClick={() => void openLink(p.keysPage)} className="self-start text-xs text-ink-3 underline-offset-4 hover:text-ink hover:underline" data-testid={`${t}-get`}>
            {p.get}
          </button>
          {error && <p className="text-sm text-fail" data-testid="onb-error" data-text={error}>{error}</p>}
        </form>
      )}
    </Row>
  )
}

function Row({ mark, name, line, done, testid, action, children }: { mark: ReactNode; name: string; line: string; done: boolean; testid: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-raised px-4 py-3" data-testid={testid} data-done={done} data-text={`${name}. ${line}`}>
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-ground">{mark}</span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[15px] text-ink">{name}</span>
          <span className="text-xs text-pretty text-ink-3">{line}</span>
        </div>
        {done ? <CheckIcon className="size-5 shrink-0 text-pass animate-in fade-in zoom-in-50 duration-300" aria-label="Connected" /> : action}
      </div>
      {children}
    </div>
  )
}

function Spinner() {
  return (
    <svg viewBox="0 0 20 20" className="size-4 text-ink" aria-hidden>
      <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      <path className="onb-spin" d="M10 2a8 8 0 0 1 8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
