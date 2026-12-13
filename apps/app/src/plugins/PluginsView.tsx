import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Search from "~icons/solar/magnifer-linear"
import Check from "~icons/solar/check-circle-linear"
import Plug from "~icons/solar/plug-circle-linear"
import Widget from "~icons/solar/widget-add-linear"
import { cn } from "@/lib/cn"
import { copy, ObjectMenu, type Acts } from "@/menus/ObjectMenu"
import type { Connection, Provider } from "@/publish/client"
import { useConnections } from "@/settings/Connections"
import { useSessionTick } from "@/settings/Agents"
import { useSettings } from "@/settings/store"
import { AgentDialog } from "@/shell/forms/AgentDialog"
import { LAUNCH_PRESETS } from "@/acp/protocol"
import { useStore } from "@/store"
import { EmptyNote, EmptyState, Lines, TileHead } from "@/ui/EmptyState"
import { Button, Kbd } from "@/ui/primitives"
import { CATEGORIES, filter, PLUGINS, type Category, type Plugin } from "./catalog"
import { agentsOn, aiLine, grokLine, useAIs, useGrokBot, useInDesk, useKeyed, useKimiRegion } from "./data"
import { GrokBotBody } from "./GrokBot"
import { PluginMark } from "./marks"
import { InstalledSection, PendingNotice } from "./InstalledSection"
import { MakeYourOwn } from "./MakeYourOwn"
import { AcpBody, KeyBody, OAuthBody, Sheet } from "./Sheet"
import { Bone } from "@/ui/Loading"
import { osWords } from "@/lib/machine"

// Plugins: everything raea connects to, as a marketplace. Search and a category on top (and a plugin waiting for the
// person's approval, under them); what's connected first, as one row each with its accounts; the plugins the person
// added; then every category's plugins as tiles, each with one click to connect (an agent gets ready, a network's
// sign-in opens, a keyed service opens its key form); and last, Make your own: build one with your agent, or add one
// from a link (MakeYourOwn). A tile opens its sheet: every account it has here, adding another, renaming and removing.
// Settings → Connections and Agents read the same data.

/** Where one plugin stands here: how many accounts, and whether it can be connected at all. */
interface Standing {
  count: number
  connected: boolean
  /** why it can't be connected here, when it can't */
  unavailable?: string
  /** a word for the tile's footer */
  line: string
  /** still finding out (an ACP agent before this computer answers) */
  checking?: boolean
}

/** How many connected plugins show before "Show all". */
const FOLD = 6

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function PluginsView() {
  useStore() // the world's agents change
  useSessionTick()
  const { settings } = useSettings()
  const desk = useInDesk()
  // v3's agents are raea cloud's: v2's own (the world's) aren't counted, and an ACP command of your own has no runner
  const agentsOn_ = (p: Plugin, ws: string) => (desk ? [] : agentsOn(p, ws))
  const catalog = desk ? PLUGINS.filter((p) => p.how.kind !== "custom-acp") : PLUGINS
  const conns = useConnections()
  const keys = useKeyed()
  const ai = useAIs()
  const grok = useGrokBot()
  const kimiAt = useKimiRegion()
  const [q, setQ] = useState("")
  const [category, setCategory] = useState<Category | "all">("all")
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("open"))
  const [newAgent, setNewAgent] = useState<string | null>(null)
  const [allConnected, setAllConnected] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  // "/" searches, as in the feed and the library
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const providers = useMemo(() => new Map((conns.data?.providers ?? []).map((p) => [p.id, p])), [conns.data])
  const byProvider = useMemo(() => {
    const m = new Map<string, Connection[]>()
    for (const c of conns.data?.connections ?? []) m.set(c.provider, [...(m.get(c.provider) ?? []), c])
    return m
  }, [conns.data])

  const standing = useCallback(
    (p: Plugin): Standing => {
      const h = p.how
      if (h.kind === "soon") return { count: 0, connected: false, unavailable: "Coming soon", line: "Coming soon" }
      if (h.kind === "oauth") {
        const n = byProvider.get(h.provider)?.length ?? 0
        if (conns.error && !conns.data) return { count: 0, connected: false, unavailable: "Sign in to raea", line: "Needs raea's service" }
        if (conns.data && !providers.has(h.provider)) return { count: 0, connected: false, unavailable: "Coming soon", line: "Coming soon" }
        // still in review: only raea's test accounts can connect, so it's "Coming soon" unless one already has
        if (!n && providers.get(h.provider)?.live === false) return { count: 0, connected: false, unavailable: "Coming soon", line: "Coming soon" }
        return { count: n, connected: n > 0, line: n ? plural(n, "account") : "" }
      }
      if (h.kind === "key") {
        const n = keys.data?.accounts.filter((a) => a.plugin === h.plugin).length ?? 0
        return { count: n, connected: n > 0, line: n ? plural(n, "key") : "" }
      }
      // Grok Bot: on this computer or not, and connected once raea's skill is staged for it (host/grokbot.ts)
      if (h.kind === "app") {
        const f = grok.found
        if (!f) return grok.error ? { count: 0, connected: false, line: osWords("Couldn't look on this Mac") } : { count: 0, connected: false, line: osWords("Looking on this Mac…"), checking: true }
        if (!f.installed) return { count: 0, connected: false, line: osWords("Not on this Mac") }
        const added = grokLine(f).added
        return { count: added ? 1 : 0, connected: added, line: added ? "raea added" : f.signedIn === false ? "Not signed in" : osWords("On this Mac") }
      }
      const agents = agentsOn_(p, settings.workspace)
      if (h.kind === "custom-acp") return { count: agents.length, connected: agents.length > 0, line: agents.length ? plural(agents.length, "agent") : "" }
      // not looked yet: neither Connect nor connected, until this computer has answered
      if (!ai.ais && !agents.length) return ai.findError ? { count: 0, connected: false, line: osWords("Couldn't look on this Mac") } : { count: 0, connected: false, line: osWords("Looking on this Mac…"), checking: true }
      const here = aiLine(ai.ais?.find((f) => f.id === h.preset))
      const run = ai.runs[h.preset]
      const moving = run && run.phase !== "ready" && run.phase !== "failed"
      return {
        count: agents.length,
        connected: here.ready || agents.length > 0,
        line: moving ? "Connecting…" : agents.length ? plural(agents.length, "agent") : here.ready ? "Signed in" : "",
      }
    },
    [byProvider, conns.error, conns.data, providers, keys.data, settings.workspace, ai.ais, ai.runs, ai.findError, grok.found, grok.error],
  )

  const shown = filter(catalog, q, category)
  const connected = shown.filter((p) => standing(p).connected)
  // the list waits for this computer's AIs and raea's connections: shown before they answer, it reorders as they land
  // (the AIs come first once they count), and rows further down flash past in the first few
  const settling = (!ai.ais && !ai.findError) || (!conns.data && !conns.error)
  const plugin = catalog.find((p) => p.id === open) ?? null

  /** One click: what connecting means for this kind of plugin. */
  const connect = (p: Plugin) => {
    setOpen(p.id)
    const h = p.how
    if (h.kind === "acp") ai.connect(h.preset, p.name)
    else if (h.kind === "app") void (grok.found?.installed && grok.add())
    else if (h.kind === "custom-acp") setNewAgent("custom")
    else if (h.kind === "oauth" && !h.handle) {
      const pr = providers.get(h.provider)
      if (pr) void conns.start(pr)
    }
    // keys and Bluesky's handle: the sheet opens on its form
  }

  const sheetStanding = (p: Plugin) => {
    const s = standing(p)
    if (s.unavailable) return s.unavailable
    // an agent's "On this Mac" box says where it stands; here only its count
    if (desk && p.how.kind === "acp") return s.connected ? osWords("Signed in on this Mac.") : osWords("Not signed in on this Mac yet.")
    if (p.how.kind === "acp" || p.how.kind === "custom-acp") return s.count ? s.line : "No agents on it yet."
    if (p.how.kind === "app") return s.connected ? "raea's skill is staged for it." : "raea isn't in it yet."
    return s.connected ? s.line : "Not connected yet."
  }

  return (
    <div className="relative flex h-full" data-testid="plugins">
      <AgentDialog
        key={newAgent ?? "none"}
        workspace={settings.workspace}
        open={newAgent !== null}
        harness={newAgent ?? undefined}
        onOpenChange={(o) => !o && setNewAgent(null)}
        onMade={() => setNewAgent(null)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* v3's dashboard draws the page's title itself */}
        {!desk && (
          <header data-drag-region className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-6">
            <h1 className="text-sm font-medium">Plugins</h1>
            <span className="text-2xs text-ink-4 tabular-nums">{catalog.length} available</span>
          </header>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1040px] px-6 pt-6 pb-16 max-sm:px-4">
            {/* search, then the categories */}
            <div className="flex flex-wrap items-center gap-3">
              <label className="relative flex h-8 min-w-[220px] flex-1 items-center">
                <Search className="pointer-events-none absolute left-2.5 size-3.5 text-ink-4" />
                <input
                  ref={search}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && (setQ(""), e.currentTarget.blur())}
                  placeholder="Search plugins"
                  aria-label="Search plugins"
                  className="h-8 w-full rounded-md border border-line-strong bg-raised pr-8 pl-8 text-xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"
                  data-testid="plugins-search"
                />
                <span className="pointer-events-none absolute right-2">{!q && <Kbd>/</Kbd>}</span>
              </label>
              <div role="radiogroup" aria-label="Category" className="flex flex-wrap items-center gap-1" data-testid="plugins-categories">
                {(["all", ...CATEGORIES.map((c) => c.id)] as const).map((id) => {
                  const label = id === "all" ? "All" : CATEGORIES.find((c) => c.id === id)!.label
                  const n = id === "all" ? catalog.length : catalog.filter((p) => p.category === id).length
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={category === id}
                      onClick={() => setCategory(id)}
                      data-testid={`plugins-category-${id}`}
                      className={cn(
                        "flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-accent",
                        category === id ? "border-line-strong bg-selected text-ink" : "border-transparent text-ink-3 hover:bg-hover hover:text-ink",
                      )}
                    >
                      {label}
                      <span className={cn("font-mono text-2xs tabular-nums", category === id ? "text-ink-3" : "text-ink-4")}>{n}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* a plugin added and waiting for the person's approval, wherever they are on the page */}
            <PendingNotice />

            {shown.length === 0 ? (
              <EmptyState
                testid="plugins-none"
                tiles={[
                  <><TileHead icon={Plug} /><Lines n={2} /></>,
                  <><TileHead icon={Search} /><Lines n={3} /></>,
                  <><TileHead icon={Widget} /><Lines n={2} /></>,
                ]}
                title={`Nothing matches “${q}”`}
                line="Plugins are named for the service: try fal, Drive or Kimi, or look through All. Or make it yourself, below."
                action={<Button onClick={() => (setQ(""), setCategory("all"))}>Show every plugin</Button>}
              />
            ) : (
              <>
                {/* what's connected, first: one row each, with its accounts */}
                <section className="mt-8" aria-labelledby="plugins-connected" data-testid="plugins-connected">
                  <h2 id="plugins-connected" className="mb-3 flex items-baseline gap-2 text-sm font-medium text-ink">
                    Connected
                    {!settling && connected.length > 0 && <span className="font-mono text-2xs font-normal text-ink-4 tabular-nums">{connected.length}</span>}
                  </h2>
                  {settling ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2" aria-busy="true" data-testid="plugins-connected-settling">
                      {/* a row's shape (its mark, name and account) while this computer is looked over, not an empty box */}
                      {Array.from({ length: FOLD }, (_, i) => (
                        <div key={i} className="flex h-[62px] items-center gap-3 rounded-lg border border-line px-3">
                          <Bone className="size-8 shrink-0 rounded-md" />
                          <span className="flex min-w-0 flex-1 flex-col gap-2">
                            <Bone className="h-2.5" style={{ width: `${40 + ((i * 13) % 30)}%` }} />
                            <Bone className="h-2 w-1/3" />
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : connected.length === 0 ? (
                    <EmptyNote icon={Plug} testid="plugins-connected-empty">
                      {q || category !== "all" ? "None of these are connected yet." : "Nothing connected yet. Connect a plugin below and its accounts gather here."}
                    </EmptyNote>
                  ) : (
                    <>
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2">
                        {(allConnected ? connected : connected.slice(0, FOLD)).map((p) => (
                          <ConnectedRow key={p.id} p={p} s={standing(p)} active={open === p.id} onOpen={() => setOpen(p.id)} names={namesOf(p, byProvider, keys.data, desk ? "" : settings.workspace, ai.ais, grok.found)} />
                        ))}
                      </div>
                      {connected.length > FOLD && (
                        <button type="button" onClick={() => setAllConnected(!allConnected)} className="mt-2 rounded-md px-1 text-2xs text-ink-3 hover:text-ink" data-testid="plugins-connected-more">
                          {allConnected ? "Show fewer" : `Show all ${connected.length}`}
                        </button>
                      )}
                    </>
                  )}
                </section>

                {/* the plugins this person added (InstalledSection), once there's one */}
                {!q && category === "all" && <InstalledSection />}

                {CATEGORIES.filter((c) => shown.some((p) => p.category === c.id)).map((c) => (
                  <section key={c.id} className="mt-10" aria-labelledby={`plugins-${c.id}`} data-testid={`plugins-section-${c.id}`}>
                    <div className="mb-3">
                      <h2 id={`plugins-${c.id}`} className="text-sm font-medium text-ink">{c.label}</h2>
                      <p className="mt-0.5 text-xs text-ink-4">{c.line}</p>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-2">
                      {shown.filter((p) => p.category === c.id).map((p) => (
                        <Tile key={p.id} p={p} s={standing(p)} active={open === p.id} onOpen={() => setOpen(p.id)} onConnect={() => connect(p)} />
                      ))}
                    </div>
                  </section>
                ))}
              </>
            )}

            {/* what isn't here: built with an agent, or added from a link (MakeYourOwn), the marketplace's last shelf */}
            <MakeYourOwn onInstalled={() => (setQ(""), setCategory("all"), requestAnimationFrame(() => document.getElementById("plugins-installed-section")?.scrollIntoView({ behavior: "smooth", block: "start" })))} />
          </div>
        </div>
      </div>

      {plugin && (
        <Sheet plugin={plugin} onClose={() => setOpen(null)} standing={sheetStanding(plugin)}>
          {plugin.how.kind === "oauth" ? (
            <OAuthBody
              plugin={plugin as Plugin & { how: { kind: "oauth" } }}
              provider={providers.get(plugin.how.provider) as (Provider & { live?: boolean }) | undefined}
              connections={byProvider.get(plugin.how.provider) ?? []}
              labels={keys.data?.labels ?? {}}
              waiting={conns.waiting}
              startError={conns.startError}
              error={conns.error && !conns.data ? conns.error : undefined}
              onStart={conns.start}
              onChanged={() => void conns.reload()}
              onLabels={(labels) => keys.merge({ labels })}
            />
          ) : plugin.how.kind === "key" ? (
            <KeyBody key={plugin.id} plugin={plugin as Plugin & { how: { kind: "key" } }} data={keys.data} error={keys.error} onData={keys.merge} />
          ) : plugin.how.kind === "app" ? (
            <GrokBotBody g={grok} />
          ) : plugin.how.kind === "soon" ? (
            <EmptyNote icon={Widget} testid="plugin-soon">raea can't connect {plugin.name} yet. It's on the list; nothing here pretends otherwise.</EmptyNote>
          ) : (
            <AcpBody
              plugin={plugin}
              found={plugin.how.kind === "acp" ? ai.ais?.find((f) => f.id === (plugin.how as { preset: string }).preset) : undefined}
              run={plugin.how.kind === "acp" ? ai.runs[plugin.how.preset] : undefined}
              agents={agentsOn_(plugin, settings.workspace)}
              onConnect={(region) => plugin.how.kind === "acp" && ai.connect(plugin.how.preset, plugin.name, region)}
              onRestart={() => plugin.how.kind === "acp" && ai.restart(plugin.how.preset, plugin.name, ai.runs[plugin.how.preset]?.region)}
              kimi={kimiAt?.region}
              onNewAgent={() => setNewAgent(harnessOf(plugin))}
            />
          )}
        </Sheet>
      )}
    </div>
  )
}

/** The preset a new agent on this plugin starts from, in New agent's list. */
function harnessOf(p: Plugin): string {
  if (p.how.kind !== "acp") return "custom"
  const preset = p.how.preset
  return LAUNCH_PRESETS.some((l) => l.id === preset) ? preset : "custom"
}

/** The names of a plugin's accounts, for its connected row. */
function namesOf(p: Plugin, byProvider: Map<string, Connection[]>, keys: ReturnType<typeof useKeyed>["data"], workspace: string, ais: ReturnType<typeof useAIs>["ais"], grok: ReturnType<typeof useGrokBot>["found"]): string[] {
  const h = p.how
  if (h.kind === "app") return grok?.skill ? [grok.version ? `Grok Bot ${grok.version}` : "Grok Bot"] : []
  if (h.kind === "oauth") return (byProvider.get(h.provider) ?? []).map((c) => keys?.labels[c.id] ?? c.name ?? c.title)
  if (h.kind === "key") return (keys?.accounts ?? []).filter((a) => a.plugin === h.plugin).sort((a, b) => Number(b.active) - Number(a.active)).map((a) => a.label)
  const agents = agentsOn(p, workspace).map((a) => a.name)
  if (agents.length) return agents
  return h.kind === "acp" && aiLine(ais?.find((f) => f.id === h.preset)).ready ? [osWords("Signed in on this Mac")] : []
}

/** A plugin's right-click menu (menus/catalog.ts "plugin"): its sheet, Connect while it can be, its name. */
const pluginActs = (p: Plugin, s: Standing, onOpen: () => void, onConnect?: () => void): Acts => ({
  open: { run: onOpen },
  connect: !!onConnect && !s.connected && !s.unavailable && !s.checking && { run: onConnect },
  "copy-name": copy(p.name, "Copied the name"),
})

function ConnectedRow({ p, s, names, active, onOpen }: { p: Plugin; s: Standing; names: string[]; active: boolean; onOpen: () => void }) {
  const more = names.length - 2
  return (
    <ObjectMenu surface="plugin" acts={pluginActs(p, s, onOpen)} asChild>
    <button
      type="button"
      onClick={onOpen}
      aria-current={active || undefined}
      className={cn(
        "flex w-full min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 outline-none hover:border-line-strong hover:bg-raised focus-visible:border-accent",
        active ? "border-line-strong bg-raised" : "border-line bg-raised/40",
      )}
      data-testid={`plugins-connected-${p.id}`}
      data-text={s.line}
    >
      <PluginMark plugin={p} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          {/* neither is cut short: both are a word or two ("TikTok", "1 account"), and raea's page engine shrank them
              with room to spare */}
          <span className="shrink-0 text-xs font-medium whitespace-nowrap text-ink">{p.name}</span>
          <span className="shrink-0 text-2xs whitespace-nowrap text-ink-4">{s.line}</span>
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-1 overflow-hidden">
          {names.slice(0, 2).map((n, i) => (
            <span key={`${n}-${i}`} className="max-w-[140px] min-w-0 truncate rounded-full border border-line-strong px-1.5 text-2xs leading-[18px] text-ink-2">
              {n}
            </span>
          ))}
          {more > 0 && <span className="shrink-0 text-2xs text-ink-4">+{more}</span>}
        </span>
      </span>
    </button>
    </ObjectMenu>
  )
}

function Tile({ p, s, active, onOpen, onConnect }: { p: Plugin; s: Standing; active: boolean; onOpen: () => void; onConnect: () => void }) {
  return (
    <ObjectMenu surface="plugin" acts={pluginActs(p, s, onOpen, onConnect)} asChild>
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onOpen())}
      aria-label={`${p.name}: ${p.line}`}
      className={cn(
        "group/tile flex min-h-[132px] cursor-default flex-col rounded-xl border bg-raised/40 p-3.5 transition-[border-color,background-color] duration-150 outline-none hover:border-line-strong hover:bg-raised focus-visible:border-accent",
        active ? "border-line-strong bg-raised" : "border-line",
        s.unavailable && "bg-transparent",
      )}
      data-testid={`plugin-${p.id}`}
      data-text={s.connected ? "connected" : s.unavailable ?? "available"}
    >
      <div className="flex items-start gap-3">
        <span className={cn(s.unavailable && "opacity-60 grayscale")}>
          <PluginMark plugin={p} />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex items-center gap-1.5">
            <span className={cn("shrink-0 text-sm font-medium whitespace-nowrap", s.unavailable ? "text-ink-3" : "text-ink")}>{p.name}</span>
            {s.connected && <Check className="size-3.5 shrink-0 text-ink-3" aria-label="Connected" />}
          </div>
          <p className="mt-1 line-clamp-2 text-xs leading-[18px] text-ink-3">{p.line}</p>
        </div>
      </div>
      <div className="mt-auto flex items-center gap-2 pt-3">
        <span className="min-w-0 flex-1 truncate text-2xs text-ink-4">{s.connected ? s.line : s.unavailable ? "" : s.line}</span>
        {s.unavailable ? (
          <span className="rounded-md border border-line px-1.5 py-0.5 text-2xs whitespace-nowrap text-ink-4">{s.unavailable}</span>
        ) : s.checking ? (
          <span className="size-3 animate-spin rounded-full border-[1.5px] border-line-strong border-t-ink-3" aria-label={osWords("Looking on this Mac")} />
        ) : s.connected ? (
          <Button onClick={(e) => (e.stopPropagation(), onOpen())} data-testid={`plugin-manage-${p.id}`}>Manage</Button>
        ) : (
          <Button onClick={(e) => (e.stopPropagation(), onConnect())} data-testid={`plugin-connect-${p.id}`}>Connect</Button>
        )}
      </div>
    </div>
    </ObjectMenu>
  )
}
