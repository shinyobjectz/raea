import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react"
import Chevron from "~icons/solar/alt-arrow-right-linear"
import { sound } from "@/hardware/sound"
import "./rows.css"
import InboxIcon from "~icons/solar/inbox-line-linear"
import { EmptyNote } from "@/ui/EmptyState"
import CheckIcon from "~icons/solar/check-circle-linear"
import CopyIcon from "~icons/solar/copy-linear"
import WarnIcon from "~icons/solar/danger-triangle-linear"
import { cn } from "@/lib/cn"
import { WEB } from "@/host"
import { inWindow, openLink } from "@/lib/native"
import { Button } from "@/ui/primitives"

// Settings' own pieces: a section's head, a group of rows in one hairline box, a row (label, hint, control), and the
// states every section shows the same way: loading (skeleton rows), a notice (error, or something not available yet)
// and an empty line. Plus the host calls they share: ask the host, copy, open a page.

/** POST a host route; a refusal comes back as the host's own words. */
export async function host<T = unknown>(route: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
  if (!r) throw new Error("The feed's host isn't running, so this can't be changed here.")
  if (!r.ok) throw new Error((await r.text()) || `The host refused this (${r.status}).`)
  return r.json() as Promise<T>
}

/** Text onto the clipboard: the host's on the desktop (raea's window has no clipboard; in Chrome it's the same Mac),
 *  the browser's on the web, where the host may be another machine. */
export async function copy(text: string) {
  if (!WEB) return void (await host("/host/desk", { op: "copy", text }))
  if (!navigator.clipboard?.writeText) throw new Error("This browser can't copy from here.")
  await navigator.clipboard.writeText(text).catch(() => {
    throw new Error("The browser didn't allow copying.")
  })
}

/** A page in the person's browser (lib/native openLink): raea's window's own app.open there, which opens any http(s)
 *  page on the person's Mac, or a new tab in a browser. Never the host's /host/desk open, which opened only pages on
 *  its short list (not Kimi's sign-in, Discord or fal: 0.1.4 review B1), on the Mac the host runs on. Throws, in words
 *  the person reads, when it didn't open: useOpenPage and NotOpened say so beside the button. */
export async function openPage(url: string) {
  if (await openLink(url)) return
  throw new Error(inWindow() ? "raea couldn't open your browser." : "The browser blocked the new tab.")
}

/** A page that didn't open: its link, and why. */
export interface Unopened {
  url: string
  why: string
}

/** Opening pages from buttons: `open(url)` resolves true once the page opened; when it didn't, `unopened` holds its
 *  link and why, for <NotOpened> to show where the button is. */
export function useOpenPage() {
  const [unopened, setUnopened] = useState<Unopened | null>(null)
  const open = useCallback(
    (url: string) =>
      openPage(url).then(
        () => (setUnopened(null), true),
        (e: Error) => (setUnopened({ url, why: e.message }), false),
      ),
    [],
  )
  return { open, unopened }
}

/** A page that didn't open, said beside its button: why, and its link to copy into the browser by hand. */
export function NotOpened({ unopened, testid = "not-opened", className }: { unopened: Unopened | null; testid?: string; className?: string }) {
  if (!unopened) return null
  return (
    <div role="alert" data-testid={testid} data-text={unopened.url} className={cn("min-w-0 text-2xs leading-4", className)}>
      <p className="text-fail">{unopened.why} Copy its link to open it yourself:</p>
      <div className="mt-1 flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-ink-2 select-all" title={unopened.url}>
          {unopened.url}
        </span>
        <CopyButton text={unopened.url} label="Copy link" testid={`${testid}-copy`} />
      </div>
    </div>
  )
}

/** "just now", "4 min ago", "3 h ago", "2 days ago": against the real clock (lib/format's `ago` is the mock world's). */
export function since(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  const d = Math.floor(s / 86400)
  return `${d} day${d === 1 ? "" : "s"} ago`
}

/** A page's or a group's head: plain words, no icon (Settings' one head, 11-26). A hint, when there is one, is a line
 *  under it. */
export function SectionHead({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <header className="set-group mb-2 flex items-start gap-6">
      <div className="min-w-0 flex-1">
        <div className="set-head">{title}</div>
        {hint && <p className="set-note">{hint}</p>}
      </div>
      {action}
    </header>
  )
}

/** Rows in one box (the dashboard's .set), with an optional head above it and a line of note under it. Groups stack
 *  with room between them; never nested. */
export function Group({ label, children, testid, note }: { label?: string; children: ReactNode; testid?: string; note?: ReactNode }) {
  return (
    <section className="set-group" data-testid={testid}>
      {label && <div className="set-head">{label}</div>}
      <div className="set">{children}</div>
      {note && <p className="set-note">{note}</p>}
    </section>
  )
}

/** the words of a node, for search (a row's data-q) */
const words = (n: ReactNode): string => (typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(words).join(" ") : "")

/** Settings' one row (11-26, Shane: "consistent and super simple"): an icon tile, what it controls, one short hint,
 *  then a value and one control. `go` makes the whole row a link to a detail page (#/settings/<detail>) and ends it
 *  with a chevron. `q` is what search also finds it by (a detail's own rows' names). The markup is the dashboard's
 *  (settings.js row()), so the two draw one row. */
export function Row({
  label,
  hint,
  children,
  icon,
  testid,
  text,
  tone,
  value,
  q,
  go,
  wrap,
  className,
}: {
  label: ReactNode
  hint?: ReactNode
  children?: ReactNode
  icon?: ReactNode
  testid?: string
  /** the ui tool's text for this row (blitz/drive.mjs reads it) */
  text?: string
  tone?: "fail" | "warn"
  /** what it stands at, before the control: "3 MB of 100 GB limit", "1 of 2" */
  value?: ReactNode
  q?: string
  go?: string
  /** the hint may take more than one line (a path, an error said in full) */
  wrap?: boolean
  className?: string
}) {
  const dq = `${words(label)} ${words(hint)} ${q ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim()
  const body = (
    <>
      {icon && <span className="set-ic">{icon}</span>}
      <div className="k">
        <b>{label}</b>
        {hint && (
          <span className={cn(tone && `tone-${tone}`, wrap && "wrap")} title={typeof hint === "string" ? hint : undefined}>
            {hint}
          </span>
        )}
      </div>
      {value != null && value !== false && <span className="v">{value}</span>}
      {children && <div className="ctl">{children}</div>}
      {go && <Chevron className="go" aria-hidden />}
    </>
  )
  if (go)
    return (
      <a className={cn("set-row", className)} href={go} data-q={dq} data-testid={testid} data-text={text}>
        {body}
      </a>
    )
  return (
    <div className={cn("set-row", className)} data-q={dq} data-testid={testid} data-text={text}>
      {body}
    </div>
  )
}

/** How full something is: a thin bar, amber from 80%, red at 100% (Settings' colour means something, 11-26). */
export function Meter({ value, label, tone }: { value: number; label: string; tone?: "warn" | "fail" | null }) {
  const pct = Math.max(0, Math.round(value * 100))
  // a count whose limit is a place, not a ceiling (computers: all in use is amber, past it red) says its own tone
  const cls = tone !== undefined ? (tone === "fail" ? "full" : tone === "warn" && "near") : pct >= 100 ? "full" : pct >= 80 && "near"
  return (
    <span className={cn("meter", cls)} role="meter" aria-label={label} aria-valuenow={Math.min(pct, 100)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.min(pct, 100)}%` }} />
    </span>
  )
}
/** the tone a share of something takes: amber from 80%, red at 100% */
export const toneOf = (value: number): "warn" | "fail" | undefined => (value >= 1 ? "fail" : value >= 0.8 ? "warn" : undefined)

/** A state in a word, with its dot: green "Online now", "Up to date"; grey for off; the accent for something new. */
export function Status({ dot, children }: { dot: "on" | "off" | "new"; children: ReactNode }) {
  return (
    <>
      <i className={cn("set-dot", dot)} aria-hidden />
      {children}
    </>
  )
}

/** A plan's name as a chip: filled for the plan you have, outlined for one you don't. One you don't is pressable: it
 *  opens the same card as everywhere else (board-simple plan.js upgrade), ending in See plans. */
export function PlanChip({ plan, have, kind }: { plan: string; have?: boolean; kind?: string }) {
  if (have || !kind) return <span className={cn("set-chip", have && "have")}>{plan}</span>
  return (
    <button type="button" className="set-chip" onClick={(e) => (e.preventDefault(), e.stopPropagation(), void upgrade(kind))} title={`Part of ${plan}`}>
      {plan}
    </button>
  )
}

/** where a person changes their plan, as the dashboard says it (plan.js PLANS_URL) */
export const plansUrl = () => (globalThis as { raeaPlan?: { PLANS_URL?: string } }).raeaPlan?.PLANS_URL ?? "https://raea.io/account/billing/"
/** the plan's card for what's pressed (the dashboard's plan.js upgrade(kind)); its plans page when there's no card */
export async function upgrade(kind: string): Promise<void> {
  const plan = (globalThis as { raeaPlan?: { upgrade?: (kind: string) => Promise<boolean> } }).raeaPlan
  if (plan?.upgrade) return void (await plan.upgrade(kind))
  await openPage(plansUrl()).catch(() => undefined)
}

/** The on/off control of a settings row: the dashboard's switch (ink when on: an "on" isn't "good"). Busy, it can't
 *  be pressed. */
export function SetSwitch({ checked, onChange, label, testid, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; testid?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testid}
      data-text={checked ? "on" : "off"}
      onClick={() => (onChange(!checked), sound(checked ? "unlatch" : "latch"))}
    />
  )
}

/** A row's value changed in place: the field and Save and Cancel where the control was (Settings' one way to edit). */
export function InlineEdit({
  value,
  onSave,
  onCancel,
  label,
  prefix,
  placeholder,
  inputMode,
  testid,
}: {
  value: string
  onSave: (v: string) => Promise<unknown> | void
  onCancel: () => void
  label: string
  prefix?: string
  placeholder?: string
  inputMode?: "numeric" | "text"
  testid?: string
}) {
  const [v, setV] = useState(value)
  const [busy, setBusy] = useState(false)
  const save = () => {
    setBusy(true)
    void Promise.resolve(onSave(v.trim())).finally(() => setBusy(false))
  }
  return (
    <span className="set-actions">
      {prefix && <span className="text-xs text-ink-3">{prefix}</span>}
      <input
        className="set-field w-36"
        autoFocus
        aria-label={label}
        value={v}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => (e.key === "Enter" ? save() : e.key === "Escape" ? onCancel() : undefined)}
        data-testid={testid}
      />
      <Button variant="primary" disabled={busy} onClick={save} data-testid={testid && `${testid}-save`}>
        Save
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
    </span>
  )
}

/** A row's yes-or-no before something that can't be taken back: Cancel, and the action in red (Settings' one way to
 *  confirm; no dialogs). */
export function InlineConfirm({ ok, onOk, onCancel, busy, testid }: { ok: string; onOk: () => void; onCancel: () => void; busy?: boolean; testid?: string }) {
  return (
    <>
      <Button onClick={onCancel}>Cancel</Button>
      <Button onClick={onOk} disabled={busy} data-testid={testid} className="border-fail/40 text-fail hover:bg-fail-soft hover:text-fail">
        {ok}
      </Button>
    </>
  )
}

/** Loading: rows' shapes where the rows will be, no spinner in the middle of the page. */
export function Skeleton({ rows = 2, testid }: { rows?: number; testid?: string }) {
  return (
    <div className="set" aria-busy="true" aria-label="Loading" data-testid={testid}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="set-row">
          <div className="flex-1 space-y-2">
            <div className="h-2.5 w-40 rounded-full bg-hover" />
            <div className="h-2 w-64 rounded-full bg-hover/60" />
          </div>
          <div className="h-7 w-20 rounded-md bg-hover" />
        </div>
      ))}
    </div>
  )
}

/** Something to know: an error (with how to recover), or a thing that isn't available yet. */
export function Notice({ tone = "quiet", title, children, action, testid }: { tone?: "fail" | "quiet"; title: string; children?: ReactNode; action?: ReactNode; testid?: string }) {
  return (
    <div
      role={tone === "fail" ? "alert" : undefined}
      data-testid={testid}
      data-text={title}
      className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", tone === "fail" ? "border-fail/30 bg-fail-soft" : "border-line")}
    >
      <WarnIcon className={cn("mt-px size-4 shrink-0", tone === "fail" ? "text-fail" : "text-ink-4")} />
      <div className="min-w-0 flex-1">
        <div className={cn("text-xs", tone === "fail" ? "text-ink" : "text-ink-2")}>{title}</div>
        {children && <div className="mt-0.5 text-2xs leading-4 text-ink-3">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

/** "Not available yet": the one way Settings marks what raea can't do yet, beside a control it leaves out. */
export function Soon({ children = "Not available yet" }: { children?: ReactNode }) {
  return <span className="rounded-md border border-line px-1.5 py-0.5 text-2xs whitespace-nowrap text-ink-4">{children}</span>
}

/** Copies `text`, then says Copied for a moment (or why it couldn't). */
export function CopyButton({ text, label = "Copy", testid, variant = "quiet", after }: { text: string; label?: string; testid?: string; variant?: "quiet" | "primary"; after?: () => void | Promise<void> }) {
  const [done, setDone] = useState<"copied" | string | null>(null)
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(null), 1800)
    return () => clearTimeout(t)
  }, [done])
  return (
    <Button
      variant={variant}
      data-testid={testid}
      data-text={done === "copied" ? "Copied" : done ? `Couldn't copy: ${done}` : label}
      title={done && done !== "copied" ? done : undefined}
      onClick={() =>
        void copy(text)
          .then(async () => {
            setDone("copied")
            await after?.()
          })
          .catch((e: Error) => setDone(e.message))
      }
    >
      {done === "copied" ? <CheckIcon /> : <CopyIcon />}
      {done === "copied" ? "Copied" : done ? "Couldn't copy" : label}
    </Button>
  )
}

/** An empty list says what would be here and how it gets here. */
export function Empty({ children, testid, icon }: { children: ReactNode; testid?: string; icon?: ComponentType<{ className?: string }> }) {
  return (
    <EmptyNote icon={icon ?? InboxIcon} testid={testid}>
      {children}
    </EmptyNote>
  )
}

/** The on/off control alone, for a Row (ui/controls' Toggle carries its own label): the kit's switch. Busy, it can't
 *  be pressed. */
export { Switch } from "@/hardware/Switch"
