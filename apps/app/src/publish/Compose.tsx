import { useEffect, useMemo, useState, type ReactNode } from "react"
import { AnimatePresence, motion } from "motion/react"
import LinkIcon from "~icons/solar/link-round-linear"
import Plus from "~icons/solar/add-circle-linear"
import CheckIcon from "~icons/solar/check-read-linear"
import { cn } from "@/lib/cn"
import { ResizeEdge, usePanelWidth } from "@/ui/resize"
import { Button, Segmented } from "@/ui/primitives"
import { Notice, Skeleton, Switch } from "@/settings/ui"
import { ask, useAsk, type Connection, type Field, type Network, type Post } from "./client"
import { Checks } from "./Checks"
import { checksFor, worst, type Check } from "./guidelines"
import { readBusy, type Busy } from "./frames"
import { Logo } from "./Logo"
import { MediaPane } from "./MediaPane"
import type { Ready } from "./marked"
import { localInput, type Source } from "./sources"
import { WhenPicker } from "./WhenPicker"
import { specOf } from "./specs"
import { TikTokDeclaration, TikTokFields, tiktokProblems, type Creator } from "./TikTok"

// A new post's second step: the video on the left, three short questions on the right. Where to: each connected
// account a tile with its network's mark, pressed on (a check pops in) or off. Say something: one caption for all,
// with each chosen network's characters left as a chip; a destination can have its own. When: now or a time. Under
// the tiles, each chosen account's own fields (a YouTube title, a Slack channel) and how it does against its
// network's guidelines (guidelines.ts: shape, crop and safe zone from the frames, length, size, caption, hashtags).
// "Mark ready" keeps it all as content ready to post, waiting at the top of Publish; nothing is sent until the person presses
// Publish or Schedule.

export interface Draft {
  caption?: string
  targets?: string[]
  /** networks whose accounts start picked (the Export window's Post to), once the accounts are known */
  networks?: string[]
  /** a copy of the film to post in its place (publish/handoff.ts) */
  file?: { path: string; aspect?: number }
}

type Values = Record<string, unknown>

const fieldDefaults = (fields: Field[], title: string): Values =>
  Object.fromEntries(fields.map((f) => [f.id, f.id === "title" ? title : (f.default ?? (f.kind === "toggle" ? false : f.kind === "choice" ? (f.required ? "" : f.choices?.[0]) : ""))]))

function FieldControl({ f, value, set, connection }: { f: Field; value: unknown; set: (v: unknown) => void; connection: string }) {
  const [channels, setChannels] = useState<{ id: string; name: string }[] | null>(null)
  useEffect(() => {
    if (f.kind === "channel") void ask<{ channels: { id: string; name: string }[] }>("channels", { id: connection }).then((r) => setChannels(r.channels), () => setChannels([]))
  }, [f.kind, connection])
  // a few short choices fit a segmented control; more, or longer ones, are a select
  const label = (c: string) => c[0].toUpperCase() + c.slice(1).replace(/_/g, " ").toLowerCase()
  const segmented = (f.choices ?? []).map(label).join("").length <= 22
  const input = "h-7 w-full rounded-md border border-line-strong bg-raised px-2 text-xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"
  return (
    <label className="flex items-center gap-3">
      <span className="w-20 shrink-0 text-2xs text-ink-4">{f.label}</span>
      <span className="min-w-0 flex-1">
        {f.kind === "text" && <input className={input} value={String(value ?? "")} onChange={(e) => set(e.target.value)} aria-label={f.label} data-testid={`field-${f.id}`} />}
        {f.kind === "toggle" && <Switch checked={value === true} onChange={set} label={f.label} testid={`field-${f.id}`} />}
        {f.kind === "choice" && segmented && (
          <Segmented label={f.label} value={String(value)} onChange={set} options={(f.choices ?? []).map((c) => ({ value: c, label: label(c) }))} testid={`field-${f.id}`} />
        )}
        {f.kind === "choice" && !segmented && (
          <select className={input} value={String(value)} onChange={(e) => set(e.target.value)} aria-label={f.label} data-testid={`field-${f.id}`}>
            {f.choices!.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        )}
        {f.kind === "channel" && (
          <select className={input} value={String(value ?? "")} onChange={(e) => set(e.target.value)} aria-label={f.label} data-testid={`field-${f.id}`} disabled={!channels}>
            <option value="">{channels ? "Pick a channel" : "Loading channels…"}</option>
            {channels?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </span>
    </label>
  )
}

export function Compose({ source, at: preset, draft, ready, onPosted, onReady, toConnections }: {
  source: Source
  at?: number
  draft?: Draft
  /** content marked ready earlier: its targets, captions and fields filled in */
  ready?: Ready
  onPosted: (p: Post) => void
  onReady?: (r: Omit<Ready, "at">) => Promise<unknown>
  toConnections: () => void
}) {
  const conns = useAsk<{ connections: Connection[] }>("connections")
  const nets = useAsk<{ networks: Network[] }>("networks")
  const panel = usePanelWidth("publish-compose", 440, 340, 720)
  const byNet = useMemo(() => new Map((nets.data?.networks ?? []).map((n) => [n.id, n])), [nets.data])
  const dests = useMemo(() => (conns.data?.connections ?? []).filter((c) => byNet.has(c.provider) && !c.broken), [conns.data, byNet])

  const [caption, setCaption] = useState(ready?.caption ?? draft?.caption ?? "")
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries((ready?.targets.map((t) => t.connection) ?? draft?.targets ?? []).map((id) => [id, true])))
  const [own, setOwn] = useState<Record<string, string | undefined>>(() => Object.fromEntries((ready?.targets ?? []).filter((t) => t.caption !== undefined).map((t) => [t.connection, t.caption])))
  const [values, setValues] = useState<Record<string, Values>>(() => Object.fromEntries((ready?.targets ?? []).filter((t) => t.fields).map((t) => [t.connection, t.fields as Values])))
  // a network handed in picks its accounts once they're known, unless some are picked already
  useEffect(() => {
    if (!draft?.networks?.length || !dests.length) return
    setOn((o) => (Object.values(o).some(Boolean) ? o : Object.fromEntries(dests.filter((c) => draft.networks!.includes(c.provider)).map((c) => [c.id, true]))))
  }, [dests, draft?.networks])
  const [busy, setBusy] = useState<Busy | null | undefined>(undefined)
  const [marking, setMarking] = useState<"idle" | "saving" | "saved">("idle")
  useEffect(() => {
    let live = true
    void readBusy(source.video).then((b) => live && setBusy(b))
    return () => void (live = false)
  }, [source.video])
  const [when, setWhen] = useState<"now" | "later">(preset ? "later" : "now")
  const [at, setAt] = useState(preset ? localInput(preset) : "")
  const [shape, setShape] = useState<{ aspect: number; duration: number } | null>(null)
  const title = source.title.replace(/\.[a-z0-9]{2,4}$/i, "")
  const duration = source.duration ?? shape?.duration ?? 0
  const [sending, setSending] = useState(false)
  /** TikTok destinations' accounts, as creator_info gave them (null: couldn't be read) */
  const [creators, setCreators] = useState<Record<string, Creator | null>>({})
  const [error, setError] = useState<string | null>(null)

  const chosen = dests.filter((c) => on[c.id])
  const valuesOf = (c: Connection) => values[c.id] ?? fieldDefaults(byNet.get(c.provider)!.limits.fields, title)
  const textOf = (c: Connection) => own[c.id] ?? caption

  // each chosen destination against its network's guidelines, and the reminders its network gives once
  const aspect = source.aspect ?? shape?.aspect ?? 16 / 9
  const checks = new Map<string, Check[]>(chosen.map((c) => {
    const n = byNet.get(c.provider)!
    return [c.id, checksFor(c.provider, n.title, n.limits, { duration, aspect, busy }, textOf(c))]
  }))
  const inUse = [...new Set(chosen.map((c) => c.provider))]
  const warnings = inUse.flatMap((id) => (specOf(id).notes ?? []).map((t) => `${byNet.get(id)!.title}: ${t}`))
  const zones = inUse.filter((id) => specOf(id).safe).map((id) => ({ network: id, title: byNet.get(id)!.title, zone: specOf(id).safe! }))
  const problems = chosen.flatMap((c) => {
    const n = byNet.get(c.provider)!, v = valuesOf(c), p: string[] = []
    if (c.provider === "tiktok") p.push(...tiktokProblems(v, c.id in creators ? creators[c.id] : undefined, duration))
    else for (const f of n.limits.fields) if (f.required && (v[f.id] === undefined || v[f.id] === "")) p.push(`${n.title} needs a ${f.label.toLowerCase()}`)
    for (const k of checks.get(c.id) ?? []) if (k.state === "fail") p.push(`${n.title}: ${k.detail ?? k.label}`)
    return p
  })
  const later = when === "later" ? Date.parse(at) : NaN
  if (when === "later" && !(later > Date.now())) problems.push("pick a time in the future")
  // the networks using the shared caption, each once, for their characters-left chips
  const shared = [...new Map(chosen.filter((c) => own[c.id] === undefined).map((c) => [c.provider, byNet.get(c.provider)!])).values()]

  const markReady = () => {
    if (!onReady) return
    setMarking("saving")
    setError(null)
    onReady({
      key: source.key,
      source,
      caption,
      targets: chosen.map((c) => ({ connection: c.id, network: c.provider, caption: own[c.id], fields: valuesOf(c) })),
      checks: Object.fromEntries(inUse.map((id) => [id, worst(chosen.filter((c) => c.provider === id).flatMap((c) => checks.get(c.id) ?? []))])),
      by: "person",
    }).then(() => setMarking("saved"), (e: Error) => (setError(e.message), setMarking("idle")))
  }

  const publish = () => {
    setSending(true)
    setError(null)
    ask<{ post: Post }>("post", {
      source: source.body,
      item: source.item,
      caption,
      at: when === "later" ? later : undefined,
      targets: chosen.map((c) => ({ connection: c.id, caption: own[c.id], fields: valuesOf(c) })),
    }).then((r) => onPosted(r.post), (e: Error) => (setError(e.message), setSending(false)))
  }

  const loading = (conns.loading && !conns.data) || (nets.loading && !nets.data)
  const failed = conns.error ?? nets.error
  const ease = [0.16, 1, 0.3, 1] as const
  return (
    <div className="flex min-h-0 flex-1">
      <MediaPane source={source} warnings={warnings} zones={zones} onShape={(a, d) => setShape({ aspect: a, duration: d })} />
      <aside style={{ width: panel.width }} className="relative flex shrink-0 flex-col border-l border-line" data-testid="publish-compose">
        <ResizeEdge panel={panel} side="left" label="Resize post panel" />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pt-5 pb-8">
          {loading && <Skeleton rows={4} testid="publish-loading" />}
          {failed && !loading && <Notice tone="fail" title="Couldn't load your accounts" action={<Button onClick={() => (conns.reload(), nets.reload())}>Try again</Button>}>{failed}</Notice>}
          {!loading && !failed && dests.length === 0 && (
            <div className="flex flex-col items-center py-16 text-center" data-testid="publish-no-accounts">
              <motion.span animate={{ y: [0, -6, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-raised ring-1 ring-line">
                <LinkIcon className="size-6 text-ink-3" />
              </motion.span>
              <p className="mb-5 text-sm text-ink-2">Connect where you post</p>
              <Button variant="primary" onClick={toConnections}>Connect accounts</Button>
            </div>
          )}
          {!loading && !failed && dests.length > 0 && (
            <>
              <Section n={1} title="Where to?" done={chosen.length > 0} note={chosen.length ? `${chosen.length} picked` : undefined}>
              <div className="grid grid-cols-3 gap-2.5" data-testid="publish-destinations">
                {dests.map((c, i) => {
                  const n = byNet.get(c.provider)!
                  const active = !!on[c.id]
                  const state = active ? worst(checks.get(c.id) ?? []) : "pass"
                  return (
                    <motion.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: i * 0.03, ease }} data-testid={`dest-${c.provider}`} data-text={active ? "on" : "off"}>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        transition={{ duration: 0.12 }}
                        onClick={() => setOn({ ...on, [c.id]: !active })}
                        aria-pressed={active}
                        aria-label={`Publish to ${n.title}${c.name ? `, ${c.name}` : ""}`}
                        data-testid={`dest-switch-${c.provider}`}
                        className={cn(
                          "relative flex h-[86px] w-full flex-col items-center justify-center gap-2 rounded-xl border px-2 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent",
                          active ? "border-accent bg-accent-soft" : "border-line bg-ground hover:border-line-strong",
                        )}
                      >
                        <Logo network={c.provider} className={cn("size-6 transition-opacity duration-150", !active && "opacity-70")} />
                        <span className={cn("max-w-full truncate text-2xs", active ? "text-ink" : "text-ink-3")}>{c.name ?? n.title}</span>
                        <AnimatePresence>
                          {active && (
                            <motion.span key="on" initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={{ type: "spring", stiffness: 520, damping: 22 }} className="absolute top-1.5 right-1.5 flex size-[18px] items-center justify-center rounded-full bg-accent">
                              <CheckIcon className="size-3 text-accent-ink" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                        {active && state === "fail" && <span className="absolute top-2 left-2 size-2 rounded-full bg-fail" aria-label="has a problem" />}
                      </motion.button>
                    </motion.div>
                  )
                })}
                <button type="button" onClick={toConnections} className="flex h-[86px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-ink-4 transition-colors duration-150 hover:border-ink-4 hover:text-ink-2" aria-label="Connect another account">
                  <Plus className="size-5" />
                  <span className="text-2xs">Add</span>
                </button>
              </div>

              <AnimatePresence initial={false}>
                {chosen.map((c) => {
                  const n = byNet.get(c.provider)!
                  return (
                    <motion.div key={c.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease }} className="overflow-hidden">
                      <div className="mt-3 space-y-2.5 rounded-lg border border-line bg-ground px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <Logo network={c.provider} className="size-3.5" />
                          <span className="min-w-0 flex-1 truncate text-xs text-ink-2">{c.name ?? n.title}</span>
                        </div>
                        {c.provider === "tiktok" ? (
                          <TikTokFields connection={c.id} value={valuesOf(c)} set={(v) => setValues({ ...values, [c.id]: v })} onCreator={(k) => setCreators((m) => ({ ...m, [c.id]: k }))} />
                        ) : (
                          n.limits.fields.map((f) => (
                            <FieldControl key={f.id} f={f} connection={c.id} value={valuesOf(c)[f.id]} set={(v) => setValues({ ...values, [c.id]: { ...valuesOf(c), [f.id]: v } })} />
                          ))
                        )}
                        <Checks checks={checks.get(c.id) ?? []} network={c.provider} />
                        {own[c.id] === undefined ? (
                          <button type="button" className="text-2xs text-ink-4 hover:text-ink" onClick={() => setOwn({ ...own, [c.id]: caption })} data-testid={`dest-own-${c.provider}`}>
                            Own caption for {n.title}
                          </button>
                        ) : (
                          <div>
                            <textarea
                              value={own[c.id]}
                              onChange={(e) => setOwn({ ...own, [c.id]: e.target.value })}
                              rows={3}
                              aria-label={`${n.title} caption`}
                              className="w-full resize-y rounded-lg border border-line-strong bg-raised px-3 py-2 text-xs leading-5 text-ink outline-none focus:border-accent"
                              data-testid={`dest-caption-${c.provider}`}
                            />
                            <div className="mt-1 flex justify-between text-2xs">
                              <button type="button" className="text-ink-4 hover:text-ink" onClick={() => setOwn({ ...own, [c.id]: undefined })}>Use the shared caption</button>
                              <span className={cn("font-mono", own[c.id]!.length > n.limits.caption ? "text-fail" : "text-ink-4")}>{n.limits.caption - own[c.id]!.length}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )
                })}
              </AnimatePresence>
              </Section>

              <Section n={2} title="Say something" done={caption.trim().length > 0}>
              <textarea
                id="publish-caption"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={4}
                placeholder="A line to go with it…"
                className="w-full resize-y rounded-lg border border-line-strong bg-ground px-4 py-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-4 focus:border-accent"
                data-testid="publish-caption"
              />
              {shared.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5" data-testid="caption-count">
                  {shared.map((n) => {
                    const left = n.limits.caption - caption.length
                    return (
                      <span key={n.id} className={cn("flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-2xs tabular", left < 0 ? "bg-fail-soft text-fail" : "bg-hover text-ink-4")} title={`${n.title}: ${n.limits.caption} characters`}>
                        <Logo network={n.id} mono className="size-3" />
                        {left}
                      </span>
                    )
                  })}
                </div>
              )}
              </Section>

              <Section n={3} title="When?" done note={when === "now" ? "Right away" : undefined}>
              <div className="flex flex-wrap items-center gap-3">
                <Segmented label="When" value={when} onChange={setWhen} testid="publish-when" options={[{ value: "now", label: "Now" }, { value: "later", label: "Later" }]} />
                {when === "later" && (
                  <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="w-full">
                    <WhenPicker value={at} onChange={setAt} testid="publish-at" />
                  </motion.div>
                )}
              </div>
              </Section>
            </>
          )}
        </div>
        {dests.length > 0 && (
          <footer className="shrink-0 border-t border-line bg-side px-5 py-4">
            {error && <p className="mb-3 text-2xs leading-4 text-fail" role="alert" data-testid="publish-error">{error}</p>}
            {chosen.some((c) => c.provider === "tiktok") && (
              <TikTokDeclaration branded={chosen.some((c) => c.provider === "tiktok" && valuesOf(c).disclose === true && valuesOf(c).branded === true)} />
            )}
            {!error && chosen.length > 0 && problems.length > 0 && <p className="mb-3 text-2xs leading-4 text-ink-4" data-testid="publish-problems">First: {problems.join("; ")}.</p>}
            <div className="flex gap-2">
              {onReady && (
                <Button className="h-10 shrink-0 px-4" disabled={chosen.length === 0 || marking === "saving" || problems.some((p) => !p.startsWith("pick a time"))} onClick={markReady} data-testid="publish-mark-ready">
                  {marking === "saved" ? "Marked ready" : marking === "saving" ? "Saving…" : "Mark ready"}
                </Button>
              )}
              <Button variant="primary" className="h-10 flex-1 justify-center gap-2.5 text-sm" disabled={sending || chosen.length === 0 || problems.length > 0} onClick={publish} data-testid="publish-button">
                {chosen.length > 0 && (
                  <span className="flex -space-x-1" aria-hidden>
                    {inUse.slice(0, 4).map((id) => <span key={id} className="flex size-5 items-center justify-center rounded-full"><Logo network={id} mono className="size-3" /></span>)}
                  </span>
                )}
                <span>{sending ? "Uploading…" : chosen.length === 0 ? "Pick where to post" : `${when === "later" ? "Schedule to" : "Post to"} ${chosen.length}`}</span>
              </Button>
            </div>
          </footer>
        )}
      </aside>
    </div>
  )
}

/** One question of the post, as a card: its number (a check once it's answered), its title, then what answers it. */
function Section({ n, title, done, note, children }: { n: number; title: string; done?: boolean; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-raised">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className={cn("flex size-5 items-center justify-center rounded-full font-mono text-2xs transition-colors duration-200", done ? "bg-accent text-accent-ink" : "bg-hover text-ink-3 ring-1 ring-line-strong")}>
          {done ? <CheckIcon className="size-3" /> : n}
        </span>
        <h3 className="flex-1 text-sm font-medium text-ink">{title}</h3>
        {note && <span className="text-2xs text-ink-4">{note}</span>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}
