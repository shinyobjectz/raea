import { useEffect, useState } from "react"
import { WEB } from "@/host"
import { OS, osWords } from "@/lib/machine"
import { Button } from "@/ui/primitives"
import { useSettings } from "./store"
import { CopyButton, Group, host, InlineConfirm, Notice, NotOpened, Row, SetSwitch, Skeleton, useOpenPage } from "./ui"

// Help's pages (11-26: "Debugging" isn't what a person is doing): Report a problem (the person's words, and what this
// raea did), Help improve raea (what it may send), and Troubleshooting (what this raea is, and resetting settings).

interface Diag {
  version: string
  app: boolean
  host: { url: string | null; pid: number; up: number; node: string }
  machine: { name: string; system: string }
  api: string
  account: { login: string; device: string } | null
  auth: { state?: string; error?: string }
  reach: { on?: boolean; linked?: boolean; error?: string }
  update: { state?: string; error?: string }
  log: { path: string; exists: boolean }
}

const uptime = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`)

/** The report a person pastes into an issue: plain lines, nothing secret (no tokens; the account is a login). */
export function report(d: Diag | null, error: string | undefined, settings: { explain: boolean; showIds: boolean }) {
  // the page says which system it's on (raea's window's own navigator always claims a Mac)
  const lines = [`raea ${d?.version ?? "?"}${d?.app ? " (raea.app)" : ""}`, `page: ${WEB ? "web" : "desktop"} on ${{ mac: "macOS", windows: "Windows", linux: "Linux" }[OS]} · ${navigator.userAgent}`]
  if (!d) return [...lines, `host: unreachable (${error ?? "no answer"})`].join("\n")
  return [
    ...lines,
    `host: ${d.host.url ?? "no address yet"} · pid ${d.host.pid} · up ${uptime(d.host.up)} · node ${d.host.node}`,
    `computer: ${d.machine.name} · ${d.machine.system}`,
    `api: ${d.api}`,
    `account: ${d.account ? `${d.account.login} on device ${d.account.device}` : "signed out"} · auth ${d.auth.state ?? d.auth.error}`,
    `reach: ${d.reach.error ?? (d.reach.on ? (d.reach.linked ? "on, linked" : "on, linking") : "off")}`,
    `update: ${d.update.error ?? d.update.state}`,
    `log: ${d.log.path}${d.log.exists ? "" : " (not written yet)"}`,
    `settings: explain ${settings.explain ? "on" : "off"} · ids ${settings.showIds ? "on" : "off"}`,
  ].join("\n")
}

// required: sharing is the account's plan's (Free outside the EU, EEA, UK and Switzerland; raea-api usage.ts), so both
// show on and locked, with raea-api's note
export type Share = { signedIn: boolean; usage: boolean; crashes: boolean; required?: boolean; note?: string | null }

export function useShare() {
  const [share, setShare] = useState<Share | null>(null)
  const [error, setError] = useState<string>()
  useEffect(() => void host<Share>("/host/telemetry", { op: "share" }).then(setShare, (e: Error) => setError(e.message)), [])
  const set = (patch: Partial<Share>) => {
    if (!share) return
    setShare({ ...share, ...patch })
    host<Share>("/host/telemetry", { op: "set-share", ...patch }).then((v) => (setShare(v), setError(undefined)), (e: Error) => (setError(e.message), setShare(share)))
  }
  return { share, error, set }
}
/** Help improve raea's value, in a word or three */
/** the update's state in words (Update.tsx says the same on Help's row) */
const UPDATE_WORDS: Record<string, string> = { off: "Off in this build", idle: "Not checked yet", checking: "Checking", current: "Up to date", downloading: "Downloading", ready: "Ready: restart to update", available: "A newer version is out", failed: "Couldn't update" }
export const shareWord = (s: Share | null) => (!s ? "" : s.usage && s.crashes ? "On" : !s.usage && !s.crashes ? "Off" : s.usage ? "Usage on, crash reports off" : "Crash reports on, usage off")

/** Settings › Help improve raea: what this raea may send to raea (host/telemetry.ts), the account's two choices, the
 *  same ones raea.io's setup and raea.io/account show. */
export function ImproveRaea() {
  const { share, error, set } = useShare()
  const page = useOpenPage()
  return (
    <Group
      testid="share"
      note={
        <>
          {share?.required && share.note && (
            <span data-testid="share-note">
              {share.note}{" "}
              <button type="button" className="underline" onClick={() => void page.open("https://raea.io/account/billing/")}>See plans</button>
            </span>
          )}
          {error && <span className="tone-fail" data-testid="share-error">{error}</span>}
        </>
      }
    >
      <Row label="Usage statistics" hint="Which parts of raea you use. Never your prompts or files." q="telemetry analytics">
        <SetSwitch checked={share?.usage ?? false} onChange={(on) => set({ usage: on })} label="Usage statistics" testid="share-usage" disabled={!share?.signedIn || share.required} />
      </Row>
      <Row label="Crash reports" hint="Where raea broke, so we can fix it. Never your files." q="telemetry errors">
        <SetSwitch checked={share?.crashes ?? false} onChange={(on) => set({ crashes: on })} label="Crash reports" testid="share-crashes" disabled={!share?.signedIn || share.required} />
      </Row>
      <NotOpened unopened={page.unopened} testid="share-unopened" className="px-4 py-2" />
    </Group>
  )
}

type Sent = { id: string } | { error: string }

/** Settings › Report a problem (host/bugs.ts): the person's words, and, unless they turn it off, the last 20 minutes of
 *  what this raea did, which they can read before it goes. On the web, only the words go. */
export function ReportProblem() {
  const [text, setText] = useState("")
  const [attach, setAttach] = useState(true)
  const [shown, setShown] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<Sent | null>(null)
  const page = () => location.hash.split("/")[1] || "app"
  const preview = () =>
    shown !== null
      ? setShown(null)
      : void host<unknown>("/host/bug", { op: "preview" }).then(
          (v) => setShown(JSON.stringify(v, null, 2)),
          (e: Error) => setShown(`Couldn't gather it: ${e.message}`),
        )
  const send = () => {
    setBusy(true)
    host<{ id: string }>("/host/bug", { op: "send", text, diagnostics: attach && !WEB, page: page() }).then(
      (r) => (setSent(r), setText(""), setShown(null)),
      (e: Error) => setSent({ error: e.message }),
    ).finally(() => setBusy(false))
  }
  if (sent && "id" in sent)
    return (
      <Group testid="bug">
        <Row label="Sent. Thank you." hint={`We reply to your account's email. Reference ${sent.id}`} testid="bug-sent" text={sent.id}>
          <Button onClick={() => setSent(null)}>Report another</Button>
        </Row>
      </Group>
    )
  return (
    <Group testid="bug">
      <div className="px-4 py-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          placeholder="What went wrong, and what were you doing?"
          aria-label="What went wrong"
          className="set-field h-auto w-full resize-y py-2 leading-5"
          data-testid="bug-text"
        />
      </div>
      {!WEB && (
        <Row
          label={osWords("Include details about this Mac")}
          hint={
            <>
              The last 20 minutes of what raea did.{" "}
              <button type="button" className="underline" onClick={preview} data-testid="bug-preview">
                {shown !== null ? "Hide" : "See what's sent"}
              </button>
            </>
          }
        >
          <SetSwitch checked={attach} onChange={setAttach} label="Include details" testid="bug-attach" />
        </Row>
      )}
      {shown !== null && (
        <div className="px-4 py-3">
          <pre className="max-h-72 overflow-auto rounded-md bg-hover p-3 font-mono text-2xs leading-4 whitespace-pre-wrap text-ink-3" data-testid="bug-shown">
            {shown}
          </pre>
        </div>
      )}
      <Row label={sent && "error" in sent ? "That didn't send" : "Send it to raea"} hint={sent && "error" in sent ? "Try again in a moment" : "We reply to your account's email"} tone={sent && "error" in sent ? "fail" : undefined}>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={send} data-testid="bug-send">
          {busy ? "Sending…" : "Send"}
        </Button>
      </Row>
    </Group>
  )
}

/** Settings › Troubleshooting: what this raea is (to send us), item ids, moving projects from the earlier app, and
 *  resetting every setting */
export function Troubleshooting() {
  const { settings, set, reset } = useSettings()
  const [d, setD] = useState<Diag | null>(null)
  const [error, setError] = useState<string>()
  const [confirm, setConfirm] = useState(false)
  const [revealed, setRevealed] = useState<string>()
  const load = () => host<Diag>("/host/desk", { op: "diag" }).then((v) => (setD(v), setError(undefined)), (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  const text = report(d, error, settings)
  return (
    <>
      <section className="set-group">
        <div className="set-head flex items-center gap-3">
          <span className="flex-1">About this raea</span>
          <CopyButton text={text} label="Copy details" testid="diag-copy" />
        </div>
        {!d && !error && <Skeleton rows={3} />}
        {!d && error && (
          <Notice tone="fail" title="raea on this computer isn't answering" testid="diag-down" action={<Button onClick={() => void load()}>Try again</Button>}>
            Copy details still copies what this page knows.
          </Notice>
        )}
        {d && (
          <dl className="set text-xs" data-testid="diag" data-text={text}>
            {(
              [
                ["Version", d.app ? d.version : /^dev/i.test(d.version) ? "Development build" : `${d.version} · development build`],
                ["Address", `${d.host.url ?? "starting"} · up ${uptime(d.host.up)}`],
                ["Account", d.account ? d.account.login : "Not signed in"],
                ["Shown on raea.io", d.reach.error ? "Couldn't connect" : d.reach.on ? (d.reach.linked ? "On" : "Connecting") : "Off"],
                ["Updates", d.update.error ? "Couldn't check" : (UPDATE_WORDS[d.update.state ?? ""] ?? d.update.state ?? "-")],
                ["Server", d.api],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex gap-4 px-4 py-2.5" data-testid={`diag-${k.toLowerCase().replace(/\W+/g, "-")}`} data-text={v}>
                <dt className="w-32 shrink-0 text-ink-3">{k}</dt>
                <dd className="set-mono min-w-0 flex-1 truncate leading-5 text-ink-2">{v}</dd>
              </div>
            ))}
            <div className="flex items-center gap-4 px-4 py-2" data-testid="diag-log" data-text={d.log.path}>
              <dt className="w-32 shrink-0 text-ink-3">Log</dt>
              <dd className="set-mono min-w-0 flex-1 truncate leading-5 text-ink-2" title={d.log.path}>
                {d.log.path}
              </dd>
              {d.log.exists && (
                <Button onClick={() => void host("/host/desk", { op: "reveal", path: d.log.path }).then(() => setRevealed(undefined), (e: Error) => setRevealed(e.message))} data-testid="diag-reveal">
                  {OS === "mac" ? "Show in Finder" : OS === "windows" ? "Show in Explorer" : "Show in folder"}
                </Button>
              )}
            </div>
          </dl>
        )}
        {revealed && <p className="set-note tone-fail">{revealed}</p>}
      </section>
      <Group>
        <Row label="Show item ids" hint="On cards and item headers, to name one exactly." q="ids debug">
          <SetSwitch checked={settings.showIds} onChange={(on) => set("showIds", on)} label="Show item ids" testid="debug-ids" />
        </Row>
        {!WEB && <MoveAgain />}
        <Row label="Reset every setting" hint={confirm ? "Reset every setting to its default?" : "Preferences go back to defaults. Account, projects and agents stay."} q="defaults">
          {confirm ? <InlineConfirm ok="Reset" onOk={() => (reset(), setConfirm(false))} onCancel={() => setConfirm(false)} testid="reset-settings-confirm" /> : <Button onClick={() => setConfirm(true)} data-testid="reset-settings">Reset</Button>}
        </Row>
      </Group>
    </>
  )
}

/** raea.app v3: v2's projects moved in again, only those not moved yet (local-cloud/serve.ts /host/local-move) */
function MoveAgain() {
  const [said, setSaid] = useState<string>()
  const [moving, setMoving] = useState(false)
  const move = () => {
    setMoving(true)
    void fetch("/host/local-move", { method: "POST" })
      .then(async (r) => {
        if (!r.ok) throw new Error(await r.text())
        const m = (await r.json()) as { projects: number; files: number; skipped: string[] }
        setSaid(m.projects ? `Moved ${m.projects} project${m.projects === 1 ? "" : "s"}.` : "Nothing new to move.")
      })
      .catch((e: Error) => (console.error("raea: moving projects:", e.message), setSaid("Couldn't move them. Try again.")))
      .finally(() => setMoving(false))
  }
  return (
    <Row label="Move projects from the earlier raea app" hint={said ?? "Only ones not moved yet"} tone={said?.startsWith("Couldn't") ? "fail" : undefined} testid="general-move-again" q="migrate v2">
      <Button disabled={moving} onClick={move} data-testid="general-move-again-go">
        {moving ? "Moving…" : "Move"}
      </Button>
    </Row>
  )
}

/** the v2 page's Debugging section: Help's three pages one after another */
export function Debugging() {
  return (
    <>
      {!WEB && <ReportProblem />}
      {!WEB && <ImproveRaea />}
      <Troubleshooting />
    </>
  )
}
