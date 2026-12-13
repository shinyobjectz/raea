import { useCallback, useEffect, useState } from "react"
import OpenIcon from "~icons/solar/arrow-right-up-linear"
import LockIcon from "~icons/solar/lock-keyhole-linear"
import DownloadIcon from "~icons/solar/download-minimalistic-linear"
import { cn } from "@/lib/cn"
import type { Item } from "@/model/types"
import { useStore } from "@/store"
import { CopyButton, NotOpened, Switch, useOpenPage } from "@/settings/ui"
import { Button, Segmented } from "@/ui/primitives"
import { addresses, expiry, planRequired, sentLine, share, sharingPlan, tally, type Link, type Sent } from "./api"
import { LinkComments } from "./LinkComments"
import { Upgrade } from "./Upgrade"
import { rememberVersion } from "./versions"

// The Share button's review link (docs/review.feature R4): one link per item, kept under the first item of its version
// chain, so a newer version goes onto the same URL as v2. Making one puts the file in the person's raea storage first;
// the page at raea.io/r/... then plays it to anyone with the link, never listed or indexed.

export const field = "h-7 min-w-0 rounded-md border border-line-strong bg-raised px-2 text-xs text-ink outline-none placeholder:text-ink-4 focus:border-accent/60"

const ENDS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
] as const
type Ends = (typeof ENDS)[number]["value"]

type View = { at: "loading" } | { at: "plan" } | { at: "error"; message: string } | { at: "ready"; live?: Link; last?: Link }

export function LinkPanel({ item, root, path }: { item: Item; root: Item; path: string }) {
  const [view, setView] = useState<View>({ at: "loading" })
  const load = useCallback(() => {
    setView({ at: "loading" })
    Promise.all([share<{ links: Link[] }>("links", { item: root.id }), sharingPlan()]).then(
      ([r, plan]) => {
        if (planRequired(r)) return setView({ at: "plan" })
        const live = r.links.find((l) => l.state === "live")
        // a link made before a downgrade stays manageable; a new one needs the plan
        if (!live && plan.share === false) return setView({ at: "plan" })
        setView({ at: "ready", live, last: live ? undefined : r.links[0] })
      },
      (e: Error) => setView({ at: "error", message: e.message }),
    )
  }, [root.id])
  useEffect(load, [load])

  if (view.at === "loading") return <Loading />
  if (view.at === "error") return <Failed message={view.message} retry={load} />
  if (view.at === "plan")
    return (
      <Upgrade plan="pro" feature="share" title="Review links are part of Pro" onUpgraded={load} testid="share-pro">
        Send a client a link to this {kind(item)}. They watch it in the browser, click the frame to leave a note, and approve it, with no account. Every new version goes onto the same link.
      </Upgrade>
    )
  if (view.live) return <LiveLink link={view.live} path={path} itemId={item.id} onChange={(l) => setView(l.state === "live" ? { at: "ready", live: l } : { at: "ready", last: l })} />
  return (
    <NewLink
      item={item}
      root={root}
      path={path}
      last={view.last}
      onMade={(live) => {
        rememberVersion(live, item.id)
        setView({ at: "ready", live })
      }}
      onPlan={() => setView({ at: "plan" })}
    />
  )
}

const kind = (item: Item) => (item.type === "look" ? "still" : item.type === "listen" ? "sound" : "video")

function Loading() {
  return (
    <div className="space-y-2.5 py-1" aria-busy="true" aria-label="Loading" data-testid="share-loading">
      <div className="h-2.5 w-40 rounded-full bg-hover" />
      <div className="h-7 rounded-md bg-hover/60" />
      <div className="h-2 w-56 rounded-full bg-hover/60" />
    </div>
  )
}

export function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2.5" role="alert" data-testid="share-failed">
      <p className="text-2xs leading-4 text-ink-2">{message}</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  )
}

function NewLink({ item, root, path, last, onMade, onPlan }: { item: Item; root: Item; path: string; last?: Link; onMade: (l: Link) => void; onPlan: () => void }) {
  const [title, setTitle] = useState(root.title)
  const [ends, setEnds] = useState<Ends>("30")
  const [download, setDownload] = useState(false)
  const [password, setPassword] = useState("")
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<string>()
  const make = () => {
    setMaking(true)
    setError(undefined)
    share<Link>("share", { path, item: root.id, project: item.project, title: title.trim() || root.title, days: Number(ends), download, password: password || undefined })
      .then((r) => (planRequired(r) ? onPlan() : onMade(r)), (e: Error) => setError(e.message))
      .finally(() => setMaking(false))
  }
  return (
    <div className="flex flex-col gap-3" data-testid="share-new">
      <div>
        <h3 className="text-xs font-medium text-ink">Share for review</h3>
        <p className="mt-1 text-2xs leading-4 text-ink-3">
          Anyone with the link can {kind(item) === "sound" ? "listen" : "watch"}, comment on a moment and approve, with no account. It's never listed or found by search.
        </p>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-2xs text-ink-4">Title on the page</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={field} data-testid="share-title" />
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">Link works for</span>
        <Segmented<Ends> label="Link works for" value={ends} onChange={setEnds} options={[...ENDS]} testid="share-ends" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">Reviewers can download the file</span>
        <Switch checked={download} onChange={setDownload} label="Reviewers can download the file" testid="share-download" />
      </div>
      <label className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">Password</span>
        <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" placeholder="None" maxLength={200} className={cn(field, "w-40")} data-testid="share-password" />
      </label>
      {error && (
        <p className="text-2xs leading-4 text-fail" role="alert" data-testid="share-error">
          {error}
        </p>
      )}
      {last && !error && (
        <p className="text-2xs leading-4 text-ink-4" data-testid="share-last">
          The last link for this {last.state === "stopped" ? "was stopped" : expiry(last.expires_at)}. A new link has a new address.
        </p>
      )}
      <Button variant="primary" className="justify-center" onClick={make} disabled={making} data-testid="share-make">
        {making ? "Uploading to your raea storage…" : "Create link"}
      </Button>
      {/* an upload of unknown length sweeps, as onboarding's downloads do (index.css onb-sweep) */}
      {making && (
        <div className="h-0.5 overflow-hidden rounded-full bg-hover" aria-hidden>
          <div className="onb-sweep h-full w-1/3 rounded-full bg-accent" />
        </div>
      )}
    </div>
  )
}

/** A live link to manage: its URL, sending it by email, a newer version of its item's file to put on it, its
 *  reviewers' comments, its settings and Stop. `path` and `itemId` are the item's newest file and id when it's on this computer (the Library's
 *  Review links has links whose item isn't), which is what offers the next version. An item a later version replaces
 *  is never offered: its file would go on the link as the newest (0.1.4 review: v1 offered "Make it v3"). */
export function LiveLink({ link, path, itemId, onChange }: { link: Link; path?: string; itemId?: string; onChange: (l: Link) => void }) {
  const { items } = useStore()
  const older = !!itemId && items.some((i) => i.replaces === itemId)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState(false)
  const [stopping, setStopping] = useState(false)
  const page = useOpenPage()
  // this item's file against the link's newest version: a newer one is offered as the next version on the same URL
  const [mine, setMine] = useState<string>()
  useEffect(() => {
    let live = true
    setMine(undefined)
    if (!path) return
    share<{ sha256: string }>("hash", { path }).then((r) => live && !planRequired(r) && setMine(r.sha256), () => undefined)
    return () => {
      live = false
    }
  }, [path])
  // this item's file isn't the link's: the next version when the item is the newest of its chain, else an older one
  const differs = mine !== undefined && link.version !== null && mine !== link.version.sha256
  const newer = differs && !older

  const run = (op: string, body: Record<string, unknown>) => {
    setBusy(true)
    setError(undefined)
    return share<Link>(op, body)
      .then((r) => {
        if (planRequired(r)) throw new Error(r.message)
        return r
      })
      .catch((e: Error) => (setError(e.message), undefined))
      .finally(() => setBusy(false))
  }
  const change = (body: Record<string, unknown>) => void run("change", { id: link.id, ...body }).then((l) => l && onChange(l))
  const update = () =>
    void run("share", { path, item: link.item, project: link.project, title: link.title }).then((l) => {
      if (!l) return
      if (itemId) rememberVersion(l, itemId)
      onChange(l)
    })
  const stop = () =>
    void run("stop", { id: link.id }).then((r) => r && onChange({ ...link, state: "stopped", stopped_at: Date.now() }))

  return (
    <div className="flex flex-col gap-3" data-testid="share-live" data-text={link.url}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-xs font-medium text-ink">{link.title}</h3>
          <p className="mt-0.5 text-2xs text-ink-4" data-testid="share-tally">
            {tally(link)} · {expiry(link.expires_at)}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-1 pt-0.5 text-ink-4 [&_svg]:size-3.5">
          {link.password && <LockIcon aria-label="Password on" />}
          {link.download && <DownloadIcon aria-label="Downloads on" />}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} aria-label="Review link" className={cn(field, "flex-1 font-mono text-2xs text-ink-2")} data-testid="share-url" />
        <CopyButton text={link.url} variant="primary" testid="share-copy" />
      </div>
      <EmailLink link={link} />
      {newer && (
        <div className="flex items-center gap-3 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2" data-testid="share-newer">
          <p className="min-w-0 flex-1 text-2xs leading-4 text-ink-2">The link shows v{link.version!.n}. This one is newer.</p>
          <Button onClick={update} disabled={busy} data-testid="share-update">
            Make it v{link.version!.n + 1}
          </Button>
        </div>
      )}
      {differs && older && (
        <p className="text-2xs leading-4 text-ink-3" data-testid="share-older">
          The link shows v{link.version!.n}. This is an older version, so it stays off the link: a new version goes on from the newest.
        </p>
      )}
      <LinkComments link={link} />
      {settings && <LinkSettings link={link} busy={busy} change={change} />}
      {error && (
        <p className="text-2xs leading-4 text-fail" role="alert" data-testid="share-error">
          {error}
        </p>
      )}
      <div className="flex items-center gap-1.5 border-t border-line pt-3">
        {stopping ? (
          <>
            <p className="min-w-0 flex-1 text-2xs leading-4 text-ink-2">Stop it? The link stops working for everyone.</p>
            <Button onClick={() => setStopping(false)}>Keep</Button>
            <Button onClick={stop} disabled={busy} className="border-fail/40 text-fail hover:bg-fail-soft hover:text-fail" data-testid="share-stop-yes">
              Stop sharing
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => void page.open(link.url)} data-testid="share-open">
              <OpenIcon />
              Open
            </Button>
            <Button onClick={() => setSettings(!settings)} aria-expanded={settings} data-testid="share-settings">
              {settings ? "Done" : "Settings"}
            </Button>
            <Button onClick={() => setStopping(true)} className="ml-auto text-ink-3" data-testid="share-stop">
              Stop sharing
            </Button>
          </>
        )}
      </div>
      <NotOpened unopened={page.unopened} testid="share-unopened" />
    </div>
  )
}

/** Email the live link to the people who should review it (raea docs/email.feature EM5h; host/share.ts send): up to 25
 *  addresses and a short note. The mail names the sender, the title and when the link ends, never the password.
 *  The person's own to do: agents can't send it. */
function EmailLink({ link }: { link: Link }) {
  const [to, setTo] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<string>()
  const list = addresses(to)
  const send = () => {
    setBusy(true)
    setError(undefined)
    setDone(undefined)
    share<Sent>("send", { id: link.id, to: list, note: note.trim() || undefined })
      .then((r) => {
        if (planRequired(r)) throw new Error(r.message)
        setDone(sentLine(r))
        if (r.sent) {
          setTo("")
          setNote("")
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), send())} data-testid="share-email">
      <div className="flex items-center gap-1.5">
        <input
          value={to}
          onChange={(e) => (setTo(e.target.value), setDone(undefined))}
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          placeholder="Email it to name@example.com"
          aria-label="Email the link to"
          className={cn(field, "flex-1")}
          data-testid="share-email-to"
        />
        <Button type="submit" disabled={busy || !list.length || list.length > 25} data-testid="share-email-send">
          {busy ? "Sending…" : "Send"}
        </Button>
      </div>
      {list.length > 0 && (
        <>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={280}
            rows={2}
            placeholder="A note with it (optional)"
            aria-label="A note with the link"
            className={cn(field, "h-auto resize-none py-1.5 leading-4")}
            data-testid="share-email-note"
          />
          <p className="text-2xs leading-4 text-ink-4" data-testid="share-email-hint">
            {list.length > 25
              ? "Up to 25 addresses at a time."
              : `${list.length === 1 ? "They get" : `${list.length} people get`} the link, its title and when it ends${link.password ? ", but not the password: send that another way" : ""}.`}
          </p>
        </>
      )}
      {error && (
        <p className="text-2xs leading-4 text-fail" role="alert" data-testid="share-email-error">
          {error}
        </p>
      )}
      {done && (
        <p className="text-2xs leading-4 text-ink-2" role="status" data-testid="share-email-done">
          {done}
        </p>
      )}
    </form>
  )
}

function LinkSettings({ link, busy, change }: { link: Link; busy: boolean; change: (b: Record<string, unknown>) => void }) {
  const [password, setPassword] = useState("")
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-line p-3" data-testid="share-link-settings">
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">Works for another</span>
        <span className="flex gap-1">
          {ENDS.map((e) => (
            <Button key={e.value} onClick={() => change({ days: Number(e.value) })} disabled={busy} className="h-6 px-2 text-2xs" data-testid={`share-extend-${e.value}`}>
              {e.label}
            </Button>
          ))}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">Reviewers can download the file</span>
        <Switch checked={link.download} onChange={(on) => change({ download: on })} disabled={busy} label="Reviewers can download the file" testid="share-link-download" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xs text-ink-4">{link.password ? "Password on" : "Password"}</span>
        <span className="flex items-center gap-1">
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            autoComplete="new-password"
            placeholder={link.password ? "New password" : "None"}
            maxLength={200}
            className={cn(field, "h-6 w-32 text-2xs")}
            data-testid="share-link-password"
          />
          <Button onClick={() => (change({ password }), setPassword(""))} disabled={busy || !password} className="h-6 px-2 text-2xs" data-testid="share-link-password-set">
            Set
          </Button>
          {link.password && (
            <Button onClick={() => change({ password: null })} disabled={busy} className="h-6 px-2 text-2xs" data-testid="share-link-password-off">
              Remove
            </Button>
          )}
        </span>
      </div>
    </div>
  )
}
