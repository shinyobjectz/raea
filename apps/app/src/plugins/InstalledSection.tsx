import { useState } from "react"
import Box from "~icons/solar/box-linear"
import { cn } from "@/lib/cn"
import { Button } from "@/ui/primitives"
import { change, useInstalled, type Installed } from "./installed"
import { PERMISSIONS, type Permission } from "./manifest"

// The Plugins page's Installed section (docs/ecosystem.feature EC2): a plugin anyone made, added for this person from
// npm by name, from a Git URL, or from a folder on this computer (MakeYourOwn's Add from a link). Installing runs none of its code: it waits,
// off, on a card that says what it adds, what it may do and which hosts it may reach, until the person approves it.
// After that each one can be turned off and on, or removed. A folder plugin reloads as its author saves.

const POINT_LABEL = { tool: "a tool on items", panel: "a panel beside the feed", item: "a kind of feed item", lane: "a timeline lane" } as const
const KIND_LABEL = { npm: "npm", git: "Git", folder: "folder" } as const

/** The plugins this person added, each reviewable, reversible and removable. Shown once there's one: adding is the
 *  marketplace's last section (MakeYourOwn), not a box on top. */
export function InstalledSection() {
  const { plugins, error } = useInstalled()
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const run = async (what: string, body: Record<string, unknown>) => {
    setBusy(what)
    setFailed(null)
    try {
      await change(body)
      return true
    } catch (e) {
      setFailed((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }
  if (!plugins.length && !error) return null

  return (
    <section className="mt-10 scroll-mt-6" id="plugins-installed-section" aria-labelledby="plugins-installed" data-testid="plugins-installed">
      <div className="mb-3">
        <h2 id="plugins-installed" className="flex items-baseline gap-2 text-sm font-medium text-ink">
          Installed
          {plugins.length > 0 && <span className="font-mono text-2xs font-normal text-ink-4 tabular-nums">{plugins.length}</span>}
        </h2>
        <p className="mt-0.5 text-xs text-ink-4">Plugins you added: tools, panels and item types in the app, and parts your compositions import, in every project.</p>
      </div>
      {(failed ?? error) && (
        <p role="alert" className="mb-2 rounded-md border border-[color-mix(in_oklch,var(--color-red-500)_40%,transparent)] px-3 py-2 text-xs whitespace-pre-wrap text-ink-2" data-testid="plugin-install-error">
          {failed ?? error}
        </p>
      )}
      <div className="grid gap-2">
        {plugins.map((p) => (
          <PluginCard key={p.name} p={p} busy={busy} run={run} />
        ))}
      </div>
    </section>
  )
}

/** A plugin waiting for the person's approval says so under the search, wherever the page is scrolled to. */
export function PendingNotice() {
  const { plugins } = useInstalled()
  const waiting = plugins.filter((p) => !p.approved)
  if (!waiting.length) return null
  const names = waiting.map((p) => p.manifest?.title ?? p.name)
  return (
    <div className="mt-4 flex items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft/40 px-3 py-2 text-xs text-ink-2" data-testid="plugins-pending">
      <Box className="size-4 shrink-0 text-accent" />
      <span className="min-w-0 flex-1 truncate">
        {names.length === 1 ? `${names[0]} is waiting for you to approve it` : `${names.length} plugins are waiting for you to approve them`}
      </span>
      <Button onClick={() => document.getElementById("plugins-installed-section")?.scrollIntoView({ behavior: "smooth", block: "start" })} data-testid="plugins-pending-review">
        Review
      </Button>
    </div>
  )
}

function PluginCard({ p, busy, run }: { p: Installed; busy: string | null; run: (what: string, body: Record<string, unknown>) => Promise<boolean> }) {
  const m = p.manifest
  const pending = !p.approved
  const id = p.name.replace(/[^a-z0-9]+/gi, "-")
  return (
    <div className={cn("rounded-xl border p-3.5", pending ? "border-accent/50 bg-accent-soft/40" : "border-line bg-raised/40")} data-testid={`installed-${id}`} data-state={pending ? "pending" : p.enabled ? "on" : "off"}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium text-ink">{m?.title ?? p.name}</span>
            <span className="font-mono text-2xs text-ink-4">
              {p.name}
              {m && `@${m.version}`}
            </span>
            <span className="rounded border border-line px-1 text-2xs text-ink-4">{KIND_LABEL[p.source.kind]}</span>
            {p.source.kind === "folder" && <span className="text-2xs text-ink-4">reloads as you save</span>}
          </div>
          {m?.description && <p className="mt-1 text-xs text-ink-3">{m.description}</p>}
        </div>
        {!pending && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button onClick={() => void run(`enable:${p.name}`, { op: "enable", name: p.name, enabled: !p.enabled })} disabled={busy !== null} data-testid={`installed-toggle-${id}`}>
              {p.enabled ? "Turn off" : "Turn on"}
            </Button>
            <Button onClick={() => void run(`remove:${p.name}`, { op: "remove", name: p.name })} disabled={busy !== null} data-testid={`installed-remove-${id}`}>
              Remove
            </Button>
          </div>
        )}
      </div>

      {p.problems?.length ? (
        <ul className="mt-2 list-disc pl-5 text-xs text-ink-2" data-testid={`installed-problems-${id}`}>
          {p.problems.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}

      {m && (pending || p.enabled) && (
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-3" data-testid={`installed-review-${id}`}>
          <div>
            <dt className="text-2xs text-ink-4">Adds</dt>
            <dd className="mt-0.5 text-ink-2">
              {m.contributes.length || m.imports.length ? (
                <ul>
                  {m.contributes.map((c) => (
                    <li key={c.id}>
                      {c.title} <span className="text-ink-4">({POINT_LABEL[c.point]})</span>
                    </li>
                  ))}
                  {m.imports.map((i) => (
                    <li key={i}>
                      <span className="font-mono">{i}</span> <span className="text-ink-4">(for compositions)</span>
                    </li>
                  ))}
                </ul>
              ) : (
                "Components your compositions import by its name"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-2xs text-ink-4">May</dt>
            <dd className="mt-0.5 text-ink-2">
              {m.permissions.length ? (
                <ul>
                  {m.permissions.map((x) => (
                    <li key={x}>{PERMISSIONS[x as Permission]}</li>
                  ))}
                </ul>
              ) : (
                "Only read what it's shown on"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-2xs text-ink-4">Reaches</dt>
            <dd className="mt-0.5 font-mono text-ink-2" data-testid={`installed-network-${id}`}>
              {m.network.length ? m.network.join(", ") : <span className="font-sans">No network</span>}
            </dd>
          </div>
        </dl>
      )}

      {pending && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => void run(`approve:${p.name}`, { op: "approve", name: p.name })} disabled={busy !== null || !!p.problems?.length} data-testid={`installed-approve-${id}`}>
            Approve and turn on
          </Button>
          <Button onClick={() => void run(`remove:${p.name}`, { op: "remove", name: p.name })} disabled={busy !== null} data-testid={`installed-cancel-${id}`}>
            Cancel install
          </Button>
          <span className="text-2xs text-ink-4">Nothing it contains has run yet.</span>
        </div>
      )}
    </div>
  )
}
