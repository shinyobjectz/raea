import { motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import Close from "~icons/solar/close-linear"
import Pen from "~icons/solar/pen-2-linear"
import Plus from "~icons/solar/add-circle-linear"
import Out from "~icons/solar/square-arrow-right-up-linear"
import UserPlus from "~icons/solar/user-plus-linear"
import Check from "~icons/solar/check-circle-linear"
import { cn } from "@/lib/cn"
import type { Agent } from "@/model/types"
import { ask, type Connection, type Provider } from "@/publish/client"
import { agentStanding } from "@/settings/Agents"
import { CopyButton, host, Notice, NotOpened, since, useOpenPage } from "@/settings/ui"
import { AgentMark, Button } from "@/ui/primitives"
import { EmptyNote } from "@/ui/EmptyState"
import { ResizeEdge, usePanelWidth } from "@/ui/resize"
import { CATEGORIES, type Plugin } from "./catalog"
import { useSettings } from "@/settings/store"
import { aiLine, keyed, PHASE, useInDesk, type Connect, type Field, type Found, type KeyAccount, type KeyedList, type KimiRegion } from "./data"
import { PluginMark } from "./marks"
import { OS, osWords } from "@/lib/machine"

// where host/secret-store.ts keeps a key: the login Keychain on a Mac, a file sealed by DPAPI on Windows
const KEPT = OS === "windows" ? "Keys you add stay on this PC, sealed to your Windows account" : osWords("Keys you add stay in this Mac's Keychain")

// One plugin, opened from the page: what it is, every account it has here (as many as the person has: two Drives,
// three Instagrams, a work and a personal fal key), and adding another. Docked on the right like the Publish page's
// post sheet; on a narrow window it covers the page. Esc closes it.

const input = "h-8 w-full rounded-md border border-line-strong bg-raised px-2.5 text-xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"

export function Sheet({ plugin, onClose, children, standing }: { plugin: Plugin; onClose: () => void; children: ReactNode; standing: ReactNode }) {
  const still = useReducedMotion()
  const panel = usePanelWidth("plugin-sheet", 400, 320, 720)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !(e.target instanceof HTMLInputElement && e.target.value) && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  const category = CATEGORIES.find((c) => c.id === plugin.category)!
  return (
    <motion.aside
      key={plugin.id}
      initial={still ? false : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      aria-label={plugin.name}
      // the person's width beside the list; over it on a narrow window, as before
      style={{ "--panel-w": `${panel.width}px` } as CSSProperties}
      className="flex shrink-0 flex-col border-l border-line bg-ground max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:w-full max-lg:max-w-[420px] max-lg:shadow-[-24px_0_48px_-24px_rgb(0_0_0/0.7)] lg:relative lg:w-[var(--panel-w)]"
      data-testid="plugin-sheet"
      data-text={plugin.id}
    >
      <ResizeEdge panel={panel} side="left" label="Resize plugin panel" className="max-lg:hidden" />
      <header className="flex h-12 shrink-0 items-center justify-end border-b border-line px-3">
        <button type="button" onClick={onClose} className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-none" aria-label="Close" data-testid="plugin-sheet-close">
          <Close className="size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-8">
        <div className="flex items-start gap-3.5">
          <PluginMark plugin={plugin} size="lg" />
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="text-base font-medium text-ink">{plugin.name}</h2>
            <p className="mt-0.5 text-2xs text-ink-4">{category.label}</p>
          </div>
        </div>
        <p className="mt-4 text-xs leading-5 text-pretty text-ink-3">{plugin.line}</p>
        <div className="mt-3 text-2xs leading-4 text-ink-4">{standing}</div>
        <div className="mt-6">{children}</div>
      </div>
    </motion.aside>
  )
}

/** A list's head: its name and count, and what adds to it. */
function ListHead({ label, count, action }: { label: string; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-2 flex h-7 items-center gap-2 px-1">
      <h3 className="flex-1 text-2xs font-medium text-ink-4">
        {label}
        {count !== undefined && count > 0 && <span className="ml-1.5 font-mono text-ink-4/80 tabular-nums">{count}</span>}
      </h3>
      {action}
    </div>
  )
}

/** One account: its name (renamed in place), a line under it, and its actions. */
function AccountRow({ name, sub, badge, actions, onRename, testid, tone, avatar }: { name: string; sub: ReactNode; badge?: ReactNode; avatar?: ReactNode; actions?: ReactNode; onRename?: (label: string) => Promise<void>; testid?: string; tone?: "fail" }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(name)
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    if (!onRename || !value.trim() || value.trim() === name) return setEditing(false)
    onRename(value.trim()).then(() => setEditing(false), (e: Error) => setError(e.message))
  }
  return (
    <div className="group/acct flex min-h-14 items-center gap-3 px-3.5 py-2.5" data-testid={testid} data-text={name}>
      <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line bg-raised text-2xs font-medium text-ink-2 uppercase" aria-hidden>
        {avatar ?? name.replace(/^[^\p{L}\p{N}]+/u, "")[0] ?? "?"}
      </span>
      <div className="min-w-0 flex-1">
        {editing ? (
          <form onSubmit={(e) => (e.preventDefault(), save())} className="flex items-center gap-1.5">
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setValue(name), setEditing(false))} aria-label="Account name" className={cn(input, "h-7")} data-testid={testid && `${testid}-name`} />
          </form>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs text-ink">{name}</span>
            {badge}
            {onRename && (
              <button type="button" onClick={() => (setValue(name), setEditing(true))} aria-label={`Rename ${name}`} title="Rename" className="grid size-5 place-items-center rounded text-ink-4 opacity-0 transition-opacity duration-150 group-hover/acct:opacity-100 hover:text-ink focus-visible:opacity-100" data-testid={testid && `${testid}-rename`}>
                <Pen className="size-3" />
              </button>
            )}
          </div>
        )}
        <div className={cn("mt-0.5 truncate text-2xs leading-4", tone === "fail" || error ? "text-fail" : "text-ink-4")}>{error ?? sub}</div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  )
}

/** Remove, then Keep or Remove again: nothing goes on one click. */
function RemoveButton({ onRemove, testid, label = "Remove" }: { onRemove: () => Promise<unknown>; testid?: string; label?: string }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!confirm)
    return (
      <Button onClick={() => setConfirm(true)} data-testid={testid}>
        {label}
      </Button>
    )
  return (
    <>
      <Button onClick={() => setConfirm(false)} disabled={busy}>Keep</Button>
      <Button variant="primary" disabled={busy} onClick={() => (setBusy(true), void onRemove().finally(() => setBusy(false)))} data-testid={testid && `${testid}-confirm`}>
        {busy ? "Removing…" : label}
      </Button>
    </>
  )
}

const Box = ({ children }: { children: ReactNode }) => <div className="divide-y divide-line rounded-xl border border-line">{children}</div>

// ---- accounts on a network (raea-api) ----

export function OAuthBody({
  plugin,
  provider,
  connections,
  labels,
  waiting,
  startError,
  error,
  onStart,
  onChanged,
  onLabels,
}: {
  plugin: Plugin & { how: { kind: "oauth" } }
  provider?: Provider & { live?: boolean }
  connections: Connection[]
  labels: Record<string, string>
  waiting: string | null
  startError: string | null
  error?: string
  onStart: (p: Provider, handle?: string) => Promise<void>
  onChanged: () => void
  onLabels: (labels: Record<string, string>) => void
}) {
  const [handle, setHandle] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const start = (h?: string) => {
    if (!provider) return
    setBusy(true)
    void onStart(provider, h).finally(() => (setBusy(false), setHandle(null)))
  }
  const add = () => (plugin.how.handle ? setHandle("") : start())
  if (error) return <Notice tone="fail" title={`Couldn't reach ${plugin.name} through raea`}>{error}</Notice>
  if (!provider) return <Notice title="Coming soon">raea's service doesn't connect {plugin.name} yet.</Notice>
  return (
    <>
      {waiting && <div className="mb-4"><Notice title={`Finish connecting ${waiting} in your browser`} testid="plugin-waiting">This list updates when the account arrives.</Notice></div>}
      {startError && <div className="mb-4"><Notice tone="fail" title="Couldn't start connecting">{startError}</Notice></div>}
      <ListHead
        label="Accounts"
        count={connections.length}
        action={connections.length > 0 && handle === null && (
          <Button onClick={add} disabled={busy} data-testid={`plugin-add-${plugin.id}`}>
            <UserPlus /> Add another
          </Button>
        )}
      />
      {handle !== null && (
        <form className="mb-3 flex items-center gap-2" onSubmit={(e) => (e.preventDefault(), handle.trim() && start(handle.trim()))}>
          <input autoFocus value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="name.bsky.social" aria-label={`${plugin.name} handle`} className={input} data-testid="plugin-handle" />
          <Button type="submit" variant="primary" disabled={busy || !handle.trim()}>Connect</Button>
        </form>
      )}
      {connections.length === 0 ? (
        handle === null && (
          <div className="space-y-3">
            <EmptyNote icon={UserPlus} testid="plugin-accounts-empty">No {plugin.name} accounts yet. Connect one and it's ready for Publish.</EmptyNote>
            <Button variant="primary" onClick={add} disabled={busy} data-testid={`plugin-connect-sheet-${plugin.id}`}>
              Connect {plugin.name}
            </Button>
          </div>
        )
      ) : (
        <Box>
          {connections.map((c) => {
            const own = labels[c.id]
            const name = own ?? c.name ?? c.title
            const sub = c.broken ? `Needs reconnecting: ${c.broken}` : `${own && c.name ? `${c.name} · ` : ""}Connected ${since(new Date(c.created_at).toISOString())}`
            return (
              <AccountRow
                key={c.id}
                name={name}
                sub={sub}
                tone={c.broken ? "fail" : undefined}
                testid={`plugin-account-${c.id}`}
                onRename={(label) => keyed<{ labels: Record<string, string> }>("label", { connection: c.id, label }).then((r) => onLabels(r.labels))}
                actions={
                  <>
                    {c.broken && <Button variant="primary" onClick={() => start()}>Reconnect</Button>}
                    <RemoveButton testid={`plugin-remove-${c.id}`} onRemove={() => ask("remove", { id: c.id }).then(onChanged)} />
                  </>
                }
              />
            )
          })}
        </Box>
      )}
      <p className="mt-4 px-1 text-2xs leading-4 text-ink-4">
        {plugin.id === "drive" || plugin.id === "youtube"
          ? "Each Google account is its own connection: Google asks which one when you add another."
          : "Each account is its own connection; sign in to the other account on the network's page when you add another."}
        {provider.live === false && ` ${provider.soon ?? "This network is still in review, so only raea's test accounts can connect."}`}
      </p>
    </>
  )
}

// ---- keys kept on this computer ----

function KeyForm({ plugin, fields, first, onSaved, onCancel }: { plugin: Plugin & { how: { kind: "key" } }; fields: Field[]; first: boolean; onSaved: (d: KeyedList) => void; onCancel?: () => void }) {
  const [label, setLabel] = useState("")
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const keys = useOpenPage()
  const ready = fields.every((f) => f.optional || values[f.env]?.trim())
  const save = () => {
    setBusy(true)
    setError(null)
    keyed("add", { plugin: plugin.how.plugin, label, fields: values }).then(
      (d) => (setBusy(false), onSaved(d)),
      (e: Error) => (setBusy(false), setError(e.message)),
    )
  }
  return (
    <form className="space-y-3 rounded-xl border border-line-strong bg-raised/50 p-3.5" onSubmit={(e) => (e.preventDefault(), ready && save())} data-testid="plugin-key-form">
      <label className="block">
        <span className="mb-1 block text-2xs font-medium text-ink-3">Name</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={first ? "Personal" : "Work, a client, …"} className={input} data-testid="plugin-key-label" />
      </label>
      {fields.map((f, i) => (
        <label key={f.env} className="block">
          <span className="mb-1 flex items-baseline gap-2 text-2xs font-medium text-ink-3">
            {f.label}
            <span className="font-mono font-normal text-ink-4">{f.env}</span>
            {f.optional && <span className="font-normal text-ink-4">optional</span>}
          </span>
          <input
            autoFocus={i === 0}
            type={f.kind === "url" ? "url" : "password"}
            autoComplete="off"
            spellCheck={false}
            value={values[f.env] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [f.env]: e.target.value }))}
            placeholder={f.kind === "url" ? "https://…" : "Paste it here"}
            className={cn(input, "font-mono")}
            data-testid={`plugin-key-${f.env}`}
          />
        </label>
      ))}
      {error && <p className="text-2xs leading-4 text-fail" role="alert">{error}</p>}
      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" variant="primary" disabled={busy || !ready} data-testid="plugin-key-save">
          {busy ? "Saving…" : "Save"}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <button type="button" onClick={() => void keys.open(plugin.how.keysAt)} className="ml-auto flex items-center gap-1 rounded text-2xs text-ink-3 underline-offset-4 hover:text-ink hover:underline" data-testid="plugin-key-get">
          Get a key <Out className="size-3" />
        </button>
      </div>
      <NotOpened unopened={keys.unopened} testid="plugin-key-unopened" />
    </form>
  )
}

/** OpenRouter's own sign-in in the browser (host/openrouter.ts): a key lands in Your AI, no paste. made.app has no such
 *  sign-in: its OAuth tokens reach only its MCP server, never the API raea gen calls, so a made key is pasted. */
function OpenRouterSignIn({ onDone }: { onDone: () => void }) {
  const [state, setState] = useState<"idle" | "waiting" | "failed">("idle")
  const [error, setError] = useState<string | null>(null)
  const t = useRef<ReturnType<typeof setInterval>>(undefined)
  const page = useOpenPage()
  useEffect(() => () => clearInterval(t.current), [])
  const go = async () => {
    setError(null)
    try {
      const { url } = await host<{ url: string }>("/host/onboard", { op: "openrouter-signin" })
      setState("waiting")
      // a page that didn't open says so with its link (NotOpened): the sign-in waits for it all the same
      await page.open(url)
      clearInterval(t.current)
      t.current = setInterval(async () => {
        const r = await host<{ openrouter: boolean; signin: { state: string; error?: string } | null }>("/host/onboard", { op: "images" }).catch(() => null)
        if (r?.signin?.state === "signed-in" || (r?.openrouter && r.signin?.state !== "waiting")) return clearInterval(t.current), setState("idle"), onDone()
        if (r?.signin?.state === "failed") return clearInterval(t.current), setState("failed"), setError(r.signin.error ?? "the sign-in stopped")
      }, 2000)
    } catch (e) {
      setState("failed")
      setError((e as Error).message)
    }
  }
  return (
    <div className="space-y-2">
      <Button variant="primary" onClick={() => void go()} disabled={state === "waiting"} data-testid="plugin-openrouter-signin">
        {state === "waiting" ? "Waiting for OpenRouter…" : "Sign in with OpenRouter"}
      </Button>
      {state === "waiting" && <p className="text-2xs leading-4 text-ink-4">Finish signing in in your browser; the key arrives here by itself.</p>}
      {state === "waiting" && <NotOpened unopened={page.unopened} testid="plugin-openrouter-unopened" />}
      {error && <p className="text-2xs leading-4 text-fail" role="alert">{error}</p>}
    </div>
  )
}

export function KeyBody({ plugin, data, error, onData }: { plugin: Plugin & { how: { kind: "key" } }; data: KeyedList | null; error: string | null; onData: (d: Partial<KeyedList>) => void }) {
  const fields = data?.plugins.find((p) => p.id === plugin.how.plugin)?.fields ?? []
  const accounts = (data?.accounts ?? []).filter((a) => a.plugin === plugin.how.plugin)
  const [adding, setAdding] = useState(accounts.length === 0)
  useEffect(() => void (accounts.length === 0 && setAdding(true)), [accounts.length])
  if (error && !data) return <Notice tone="fail" title={osWords("Couldn't read the keys on this Mac")}>{error}</Notice>
  if (!data) return <div className="h-24 rounded-xl border border-line bg-hover/40" aria-busy="true" />
  const act = (op: string, b: Record<string, unknown>) => keyed(op, b).then((d) => onData(d))
  const where = (a: KeyAccount) => (a.source === "env" ? "Found in ~/.raea/env" : a.source === "keychain" ? "Found in Your AI" : `Added ${since(new Date(a.created).toISOString())}`)
  return (
    <>
      <ListHead
        label="Accounts"
        count={accounts.length}
        action={accounts.length > 0 && !adding && (
          <Button onClick={() => setAdding(true)} data-testid={`plugin-add-${plugin.id}`}>
            <Plus /> Add another
          </Button>
        )}
      />
      {accounts.length > 0 && (
        <div className="mb-4">
          <Box>
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                name={a.label}
                testid={`plugin-account-${a.id}`}
                badge={a.active && <span className="flex items-center gap-1 rounded-full border border-line-strong px-1.5 text-2xs leading-4 text-ink-2" data-testid="plugin-in-use"><Check className="size-3" />In use</span>}
                sub={<><span className="font-mono">••••{a.tail}</span> · {where(a)}</>}
                onRename={a.source === "raea" ? (label) => act("rename", { id: a.id, label }) : undefined}
                actions={
                  <>
                    {!a.active && <Button onClick={() => void act("use", { id: a.id })} data-testid={`plugin-use-${a.id}`}>Use</Button>}
                    <RemoveButton testid={`plugin-remove-${a.id}`} onRemove={() => act("remove", { id: a.id })} />
                  </>
                }
              />
            ))}
          </Box>
        </div>
      )}
      {adding && (
        <div className="space-y-3">
          {plugin.how.signIn === "openrouter" && accounts.length === 0 && (
            <>
              <OpenRouterSignIn onDone={() => void keyed("list").then(onData)} />
              <p className="px-1 text-2xs text-ink-4">Or paste a key you already have:</p>
            </>
          )}
          <KeyForm plugin={plugin} fields={fields} first={accounts.length === 0} onSaved={(d) => (onData(d), setAdding(false))} onCancel={accounts.length ? () => setAdding(false) : undefined} />
        </div>
      )}
      <p className="mt-4 px-1 text-2xs leading-4 text-ink-4">
        {plugin.how.plugin === "made" || plugin.how.plugin === "openrouter"
          ? `${KEPT}, and the one in use reaches every agent raea starts.`
          : `${KEPT}. The one in use is written to ~/.raea/env, where raea gen reads it.`}{" "}
        Switch with Use. Nothing is sent to raea's service.
      </p>
    </>
  )
}

// ---- ACP agents ----

/** Kimi's two account systems, as Plugins names them */
const KIMI_SITE: Record<KimiRegion, string> = { global: "kimi.ai", "mainland-cn": "kimi.com" }

/** Which Kimi account system to sign in at: two small choices, the one in use marked. */
function KimiChoice({ region, onPick }: { region?: KimiRegion; onPick: (r: KimiRegion) => void }) {
  return (
    <div className="mt-2.5 flex items-center gap-2 text-2xs text-ink-3" data-testid="plugin-kimi-region" data-region={region ?? ""}>
      <span>Kimi account at</span>
      {(["global", "mainland-cn"] as const).map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={region === r}
          onClick={() => onPick(r)}
          data-testid={`plugin-kimi-region-${r}`}
          className={cn("rounded-md border px-2 py-0.5 font-mono", region === r ? "border-accent bg-accent-soft/40 text-ink" : "border-line-strong hover:border-ink-4 hover:text-ink")}
        >
          {KIMI_SITE[r]}
        </button>
      ))}
    </div>
  )
}

/** An AI's login waiting on the person: its code to enter, and its page. Kimi Code and Claude open that page themselves
 *  on a login started on this computer (login.opened), and it's said so; Open page (Open again) opens it in the person's
 *  browser (lib/native: raea's window's app.open), and its link is there to copy when the page opened out of sight or
 *  the host is another computer. A page that didn't open says so (0.1.4 review B1). */
function LoginLine({ login }: { login: NonNullable<Connect["login"]> }) {
  const { open, unopened } = useOpenPage()
  return (
    <div className="mt-2.5 space-y-2">
      <div className="flex items-center gap-2">
        {login.code && (
          <>
            <span className="rounded-md border border-line-strong bg-ground px-2 py-1 font-mono text-sm tracking-wider text-ink" data-testid="plugin-run-code" data-text={login.code}>{login.code}</span>
            <CopyButton text={login.code} label="Copy code" />
          </>
        )}
        {login.url && (
          <Button onClick={() => void open(login.url!)} data-testid="plugin-run-open">
            {login.opened ? "Open again" : "Open page"}
          </Button>
        )}
      </div>
      {login.url && (
        <div data-testid="plugin-run-link" data-text={login.url}>
          <p className="text-2xs leading-4 text-ink-3">{login.opened ? "Its sign-in page opened in your browser. Not there? Open it again, or copy its link:" : "Open its sign-in page, or copy its link into your browser:"}</p>
          <div className="mt-1 flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2 select-all" title={login.url}>
              {login.url}
            </span>
            <CopyButton text={login.url} label="Copy link" testid="plugin-run-copy" />
          </div>
        </div>
      )}
      <NotOpened unopened={unopened} testid="plugin-run-unopened" />
    </div>
  )
}

function RunLine({ run, onRetry, onRestart, onRegion }: { run: Connect; onRetry: () => void; onRestart: () => void; onRegion?: (r: KimiRegion) => void }) {
  const pct = run.total ? Math.round(((run.got ?? 0) / run.total) * 100) : null
  return (
    <div className={cn("rounded-xl border px-3.5 py-3", run.phase === "failed" ? "border-fail/30 bg-fail-soft" : "border-line-strong bg-raised/50")} data-testid="plugin-run" data-text={run.phase}>
      <div className="flex items-center gap-2 text-xs text-ink">
        {run.phase !== "failed" && run.phase !== "ready" && <span className="size-3 animate-spin rounded-full border-[1.5px] border-line-strong border-t-ink-2" aria-hidden />}
        {run.phase === "ready" && <Check className="size-3.5 text-pass" />}
        {PHASE[run.phase]}
        {run.phase === "install" && pct !== null && <span className="font-mono text-2xs text-ink-4 tabular-nums">{pct}%</span>}
        {run.phase === "ready" && run.seconds && <span className="text-2xs text-ink-4">answered in {run.seconds} s</span>}
      </div>
      {run.phase === "login" && (run.login?.code || run.login?.url) ? (
        <LoginLine login={run.login} />
      ) : (
        run.phase === "login" && <p className="mt-1 text-2xs leading-4 text-ink-3">{run.browser ? "Its sign-in page opened in your browser." : "Finish signing in where it asks."}</p>
      )}
      {/* ChatGPT's or Google's page in the browser can't be opened again from here: a new sign-in can */}
      {run.phase === "login" && run.browser && (
        <div className="mt-2">
          <Button onClick={onRestart} data-testid="plugin-run-restart">Start again</Button>
        </div>
      )}
      {/* a Kimi login says where it signs in; the other system starts it again there */}
      {run.phase === "login" && run.region && onRegion && <KimiChoice region={run.region} onPick={(r) => r !== run.region && onRegion(r)} />}
      {run.phase === "failed" && (
        <div className="mt-1 flex items-start gap-3">
          <p className="flex-1 text-2xs leading-4 text-ink-2">{run.needsKey ? `It needs an API key for ${run.needsKey}. Add one in Settings → Agents, or sign in with its own CLI.` : `${run.part ? `${run.part}: ` : ""}${run.error ?? "it stopped"}`}</p>
          <Button onClick={onRetry}>Try again</Button>
        </div>
      )}
    </div>
  )
}

export function AcpBody({ plugin, found, run, agents, onConnect, onRestart, onNewAgent, kimi }: { plugin: Plugin; found?: Found; run?: Connect; agents: Agent[]; onConnect: (region?: KimiRegion) => void; onRestart: () => void; onNewAgent: () => void; /** Kimi's: the account system its login would sign in at now */ kimi?: KimiRegion }) {
  const here = plugin.how.kind === "acp" ? aiLine(found) : null
  // Kimi's system as picked here; until then, the host's own choice (its pin, the person's earlier pick, a guess)
  const [picked, setPicked] = useState<KimiRegion>()
  const isKimi = plugin.how.kind === "acp" && plugin.how.preset === "kimi"
  const openAgent = (id: string) => void (location.hash = `#/agent/${id}`)
  const desk = useInDesk()
  const { settings } = useSettings()
  // raea.app v3: one AI runs this computer's projects (Settings → General; the host's default is Claude Code)
  const preset = plugin.how.kind === "acp" ? plugin.how.preset : null
  const runsHere = !!preset && (settings.chatOn ?? "claude-acp") === preset
  return (
    <>
      {here && (
        <div className="mb-6">
          <ListHead label={osWords("On this Mac")} />
          {run && run.phase !== "ready" ? (
            <RunLine run={run} onRetry={() => onConnect(picked ?? run.region)} onRestart={onRestart} onRegion={isKimi ? (r) => (setPicked(r), onConnect(r)) : undefined} />
          ) : (
            <Box>
              <div className="flex min-h-14 items-center gap-3 px-3.5 py-2.5" data-testid="plugin-acp-here" data-text={here.line}>
                <span className={cn("size-1.5 shrink-0 rounded-full", here.ready ? "bg-pass" : here.fail ? "bg-fail" : "bg-ink-4")} aria-hidden />
                <span className={cn("min-w-0 flex-1 text-xs leading-5", here.fail ? "text-fail" : "text-ink-2")}>{here.line}</span>
                {!here.ready && found && (
                  <Button variant="primary" onClick={() => onConnect(picked)} data-testid={`plugin-acp-connect-${plugin.id}`}>Connect</Button>
                )}
              </div>
              {isKimi && !here.ready && found && (
                <div className="border-t border-line px-3.5 pb-2.5">
                  <KimiChoice region={picked ?? kimi} onPick={setPicked} />
                </div>
              )}
            </Box>
          )}
        </div>
      )}
      {desk ? (
        <>
          <ListHead label={osWords("This Mac's projects")} />
          <Box>
            <div className="flex min-h-12 items-center gap-3 px-3.5 py-2.5" data-testid="plugin-runs-here" data-text={runsHere ? "runs" : "not"}>
              <span className="min-w-0 flex-1 text-xs leading-5 text-ink-2">
                {runsHere ? "Runs your projects" : here?.ready ? osWords(`Another AI runs this Mac's projects.`) : `Sign in to ${plugin.name} first, then it can run your projects.`}
              </span>
              {/* one place picks the AI (11-26, one Settings): Settings › Your AI › Runs your projects */}
              {preset && (
                <a href="#/settings/ai" className="text-2xs text-ink-3 underline hover:text-ink" data-testid={`plugin-use-${plugin.id}`}>
                  Change in Settings
                </a>
              )}
            </div>
          </Box>
          <p className="mt-4 px-1 text-2xs leading-4 text-ink-4">{`${plugin.name} signs in with its own login, in its own CLI; raea never reads or keeps those credentials. Your agents are on the Agents page.`}</p>
        </>
      ) : (
      <>
      <ListHead
        label={`Agents on ${plugin.name}`}
        count={agents.length}
        action={
          <Button onClick={onNewAgent} data-testid={`plugin-new-agent-${plugin.id}`}>
            <UserPlus /> New agent
          </Button>
        }
      />
      {agents.length === 0 ? (
        <EmptyNote icon={UserPlus} testid="plugin-agents-empty">
          No agents run on {plugin.name} yet. Add one, then @mention it in a project to call it in.
        </EmptyNote>
      ) : (
        <Box>
          {agents.map((a) => {
            const st = agentStanding(a)
            return (
              <AccountRow
                key={a.id}
                name={a.name}
                sub={st.line}
                tone={st.fail ? "fail" : undefined}
                testid={`plugin-agent-${a.id}`}
                avatar={<AgentMark agent={a} size={14} />}
                actions={
                  <>
                    {st.login?.code && <CopyButton text={st.login.code} label="Copy code" />}
                    <Button onClick={() => openAgent(a.id)}>Open</Button>
                  </>
                }
              />
            )
          })}
        </Box>
      )}
      <p className="mt-4 px-1 text-2xs leading-4 text-ink-4">
        {plugin.how.kind === "custom-acp"
          ? "Anything that speaks ACP over stdio. It runs in the project's folder with the keys raea keeps for it."
          : `Each agent signs in with ${plugin.name}'s own login, in its own CLI; raea never reads or keeps those credentials.`}
      </p>
      </>
      )}
    </>
  )
}
