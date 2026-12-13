import { useEffect, useRef, useState } from "react"
import LinkIcon from "~icons/solar/link-round-linear"
import { ask, useAsk, type Connection, type Provider } from "@/publish/client"
import { Button } from "@/ui/primitives"
import { Empty, Group, Notice, openPage, Row, SectionHead, since, Skeleton } from "./ui"

// Settings → Connections (raea docs/publish.md): the outside accounts raea may publish to or bring files from. Connect
// opens the network's own sign-in in the browser and this section looks again until the account arrives; a broken
// one (the network withdrew access, or a refresh was refused) says so and reconnects the same way; Remove revokes it
// at the network first. Nothing is posted from here.

const WAIT_MS = 2000
const WAIT_FOR = 120_000

function ConnectionRow({ c, onReconnect, onRemoved }: { c: Connection; onReconnect: () => void; onRemoved: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = () => {
    setBusy(true)
    ask("remove", { id: c.id }).then(onRemoved, (e: Error) => (setError(e.message), setBusy(false)))
  }
  const hint = error ?? (c.broken ? `Needs reconnecting: ${c.broken}` : `Connected ${since(new Date(c.created_at).toISOString())}`)
  return (
    <Row label={c.name ?? c.title} hint={<>{hint}{!c.broken && !error && <span className="ml-2 font-mono text-ink-4/80" title={c.scope}>{c.scope.split(/[ ,]+/).length} permissions</span>}</>} tone={c.broken || error ? "fail" : undefined} testid={`connection-${c.provider}`} text={c.name ?? c.title}>
      {confirm ? (
        <>
          <Button onClick={() => setConfirm(false)} disabled={busy}>Keep</Button>
          <Button variant="primary" onClick={remove} disabled={busy} data-testid={`connection-remove-confirm-${c.provider}`}>{busy ? "Removing…" : "Remove"}</Button>
        </>
      ) : (
        <>
          {c.broken && <Button variant="primary" onClick={onReconnect}>Reconnect</Button>}
          <Button onClick={() => setConfirm(true)} data-testid={`connection-remove-${c.provider}`}>Remove</Button>
        </>
      )}
    </Row>
  )
}

function AddRow({ p, onStart }: { p: Provider; onStart: (p: Provider, handle?: string) => Promise<void> }) {
  const handleNeeded = p.id === "bluesky"
  const [open, setOpen] = useState(false)
  const [handle, setHandle] = useState("")
  const [busy, setBusy] = useState(false)
  // a network still in review: "Coming soon", and pressed, what it waits on
  const [why, setWhy] = useState(false)
  const start = (h?: string) => {
    setBusy(true)
    void onStart(p, h).finally(() => setBusy(false))
  }
  if (p.live === false)
    return (
      <Row label={p.title} hint={why ? (p.soon ?? "Coming soon.") : undefined} testid={`connect-${p.id}`} text={p.title}>
        <Button onClick={() => setWhy((w) => !w)} aria-expanded={why} data-testid={`connect-soon-${p.id}`}>Coming soon</Button>
      </Row>
    )
  return (
    <Row label={p.title} hint={handleNeeded ? "Your handle, like name.bsky.social" : undefined} testid={`connect-${p.id}`} text={p.title}>
      {handleNeeded && open ? (
        <form className="flex items-center gap-2" onSubmit={(e) => (e.preventDefault(), handle.trim() && start(handle.trim()))}>
          <input
            autoFocus
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="name.bsky.social"
            aria-label="Bluesky handle"
            className="h-7 w-48 rounded-md border border-line-strong bg-raised px-2 text-xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"
          />
          <Button type="submit" variant="primary" disabled={busy || !handle.trim()}>Connect</Button>
        </form>
      ) : (
        <Button onClick={() => (handleNeeded ? setOpen(true) : start())} disabled={busy} data-testid={`connect-button-${p.id}`}>Connect</Button>
      )}
    </Row>
  )
}

/** raea-api's connections and networks, and Connect: the network's sign-in opened in the browser, then the list asked
 *  again until the new account arrives (or a while passes). Settings → Connections and Plugins share it. */
export function useConnections() {
  const { data, error, loading, reload } = useAsk<{ connections: Connection[]; providers: (Provider & { live?: boolean })[] }>("connections")
  const [waiting, setWaiting] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const waitUntil = useRef(0)

  // after Connect: look again until the new account is here, or give up quietly after a while
  const count = data?.connections.length ?? 0
  const seen = useRef(count)
  useEffect(() => {
    if (!waiting) return void (seen.current = count)
    if (count !== seen.current || Date.now() > waitUntil.current) return void setWaiting(null)
    const t = setTimeout(() => void reload(), WAIT_MS)
    return () => clearTimeout(t)
  }, [waiting, count, data, reload])

  const start = async (p: Provider, handle?: string) => {
    setStartError(null)
    try {
      const { url } = await ask<{ url: string }>("connect", { provider: p.id, handle })
      seen.current = count
      waitUntil.current = Date.now() + WAIT_FOR
      setWaiting(p.title)
      await openPage(url)
    } catch (e) {
      setStartError((e as Error).message)
    }
  }
  return { data, error, loading, reload, waiting, startError, start }
}

export function Connections() {
  const { data, error, loading, reload, waiting, startError, start } = useConnections()

  const byNetwork = new Map<string, Connection[]>()
  for (const c of data?.connections ?? []) byNetwork.set(c.title, [...(byNetwork.get(c.title) ?? []), c])

  return (
    <>
      <SectionHead
        title="Plugins"
        hint="Accounts raea can publish your renders to or bring files from. raea posts only when you press Publish, and never reads your feed or messages."
        action={<Button onClick={() => void (location.hash = "#/connections")} data-testid="connections-plugins">All plugins</Button>}
      />
      {loading && !data && <Skeleton rows={3} testid="connections-loading" />}
      {error && !data && <Notice tone="fail" title="Couldn't load your connections" action={<Button onClick={() => void reload()}>Try again</Button>}>{error}</Notice>}
      {data && (
        <>
          {waiting && <div className="mb-6"><Notice title={`Finish connecting ${waiting} in your browser`} testid="connections-waiting">This list updates when the account arrives.</Notice></div>}
          {startError && <div className="mb-6"><Notice tone="fail" title="Couldn't start connecting">{startError}</Notice></div>}
          {byNetwork.size === 0 ? (
            <div className="mb-8"><Empty testid="connections-empty" icon={LinkIcon}>No accounts yet. Connect one below and it shows up here, ready for the Publish page.</Empty></div>
          ) : (
            [...byNetwork].map(([title, list]) => (
              <Group key={title} label={title} testid={`connections-${list[0].provider}`}>
                {list.map((c) => (
                  <ConnectionRow key={c.id} c={c} onReconnect={() => void start({ id: c.provider, title: c.title })} onRemoved={() => void reload()} />
                ))}
              </Group>
            ))
          )}
          <Group label="Add an account" testid="connections-add">
            {/* the ones anyone can connect first, then those still in review */}
            {[...data.providers].sort((a, b) => Number(b.live !== false) - Number(a.live !== false)).map((p) => <AddRow key={p.id} p={p} onStart={start} />)}
          </Group>
        </>
      )}
    </>
  )
}
