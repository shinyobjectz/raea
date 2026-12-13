// No workspace yet. A shipped app has no default anything (Shane 11-14: "there should be no longer a default anything.
// no internal no studio, its up to the user to set their workspace if not they are prompted to set it or an agent can
// set it up"): until the person names one here, or an agent makes one (`raea workspace init NAME`, which the store's
// listing finds within seconds), the app asks for it. Making it makes its folder under raea.root at once
// (host/workspace.ts workspaceDir), so an agent outside raea finds it too. Onboarding asks the same before Your project.
import { useEffect, useState, type ReactNode } from "react"
import Folder from "~icons/solar/folder-linear"
import { cn } from "@/lib/cn"
import { slug } from "@/model/disk"
import { useSettings } from "@/settings/store"
import { Emoji3d, useEmoji3dCode } from "@/ui/Emoji3d"
import { Button } from "@/ui/primitives"

/** Where a new workspace goes (raea.root, from the home folder), and making one: its folder, then the open workspace. */
export function useWorkspaceSetUp() {
  const { settings, set } = useSettings()
  const [root, setRoot] = useState<string>()
  useEffect(() => {
    void fetch("/host/workspaces")
      .then((r) => (r.ok ? (r.json() as Promise<{ root?: string }>) : {}))
      .then((b) => setRoot((b as { root?: string }).root), () => {})
  }, [])
  const make = async (name: string) => {
    const r = await fetch("/host/workspace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: name }) })
    if (!r.ok) throw new Error((await r.text()) || `raea couldn't make ${name}`)
    const made = (await r.json()) as { id: string; name: string }
    const named = settings.workspaces.find((w) => slug(w.name) === slug(made.name))
    if (!named) set("workspaces", [...settings.workspaces, { id: made.id, name: made.name }])
    set("workspace", named?.id ?? made.id)
  }
  return { root, make }
}

/** Where a folder is, the way a person reads it (Shane 11-14: "this also needs to be way friendlier"): the home folder
 *  left off and the folders as a trail, Documents › raea › acme-films, its last three when it's deep; never a path. */
export function trail(root: string | undefined, folder: string): string {
  const parts = [...(root ?? "").replace(/^~\/?/, "").split("/").filter(Boolean), folder || "…"]
  return (parts.length > 4 ? ["…", ...parts.slice(-3)] : parts).join(" › ")
}

/** three of raea's 3D emoji peeking over the folder's edge, bobbing in turn (raea's objects until 11-15); one the
 *  library hasn't sent yet is one the app bundles */
const PEEK = [
  { emoji: "🐱", bundled: "1f600" },
  { emoji: "🎬", bundled: "1f680" },
  { emoji: "🎮", bundled: "2764" },
]
function Peek({ emoji, bundled }: { emoji: string; bundled: string }) {
  return <Emoji3d code={useEmoji3dCode(emoji) ?? bundled} size={26} />
}

/** The name, typed on the folder it makes: a card with the folder's mark, the name as its label, where it goes on this
 *  computer, ideas to start from, and (in the app, for people who work with agents) the line an agent runs instead.
 *  `children` is the button (the shell's own; an onboarding step's is its Frame's action). */
export function WorkspaceName(props: {
  name: string
  onName: (n: string) => void
  root?: string
  error?: string
  children?: ReactNode
  label?: string
  placeholder?: string
  where?: string
  ideas?: string[]
  /** the line an agent would run, for the app's own set-up (onboarding leaves it out) */
  agentHint?: boolean
}) {
  const { name, onName, root, error, children, label = "Name", placeholder = "Acme Films", where = "On this computer in", ideas = [], agentHint = true } = props
  const folder = slug(name)
  return (
    <div className="flex flex-col gap-4">
      <div className="relative pt-4">
        <div className="pointer-events-none absolute top-0 right-6 flex gap-1.5" aria-hidden>
          {PEEK.map((p, i) => (
            <span key={p.emoji} className="set-up-peek" style={{ animationDelay: `${i * 260}ms` }}>
              <Peek {...p} />
            </span>
          ))}
        </div>
        <label className="relative flex items-center gap-3.5 rounded-xl border border-line-strong bg-raised px-4 py-3.5 transition-colors duration-150 focus-within:border-accent" data-testid="set-up-card">
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden>
            <Folder className="size-6" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-xs text-ink-3">{label}</span>
            <input
              autoFocus
              data-testid="set-up-name"
              value={name}
              onChange={(e) => onName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder={placeholder}
              className="w-full bg-transparent text-lg font-medium text-ink placeholder:text-ink-4 focus:outline-none"
            />
          </span>
        </label>
      </div>
      <p className="truncate text-xs text-ink-3" data-testid="set-up-folder" title={root ? `${root}/${folder}` : undefined}>
        {root ? (
          <>
            {where} <span className="text-ink-2">{trail(root, folder)}</span>
          </>
        ) : (
          " "
        )}
      </p>
      {ideas.length > 0 && (
        <div className="flex flex-wrap gap-2" data-testid="set-up-ideas">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => onName(idea)}
              aria-pressed={name.trim() === idea}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors duration-150",
                name.trim() === idea ? "border-accent bg-accent-soft text-ink" : "border-line-strong text-ink-2 hover:border-ink-4 hover:bg-hover hover:text-ink",
              )}
            >
              {idea}
            </button>
          ))}
        </div>
      )}
      {error && <p className="text-xs text-fail" data-testid="set-up-error">{error}</p>}
      {children}
      {agentHint && (
        <p className="text-xs text-ink-4">
          Working with an agent? It can make one too: <span className="font-mono text-ink-3">raea workspace init {name.trim() ? JSON.stringify(name.trim()) : "NAME"}</span>
        </p>
      )}
    </div>
  )
}

/** The main area while there's no workspace: what one is, and naming it. */
export function SetUp() {
  const { root, make } = useWorkspaceSetUp()
  const [name, setName] = useState("My studio")
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const go = () => {
    if (!slug(name) || busy) return
    setBusy(true)
    setError(undefined)
    make(name.trim()).catch((e: Error) => setError(e.message)).finally(() => setBusy(false))
  }
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-ground px-6" data-testid="set-up-workspace">
      <form className="flex w-full max-w-md flex-col gap-5" onSubmit={(e) => (e.preventDefault(), go())}>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold text-ink">Set up your workspace</h1>
          <p className="text-sm text-pretty text-ink-2">It's the folder where raea keeps your projects, agents and footage. Name it for your studio, a client or a show.</p>
        </div>
        <WorkspaceName name={name} onName={setName} root={root} error={error} label="Workspace name" ideas={["My studio", "Client work", "Side projects"]}>
          <Button type="submit" variant="primary" className="h-10 self-start px-4" disabled={!slug(name) || busy} data-testid="set-up-make">
            {busy ? "Making it…" : "Make workspace"}
          </Button>
        </WorkspaceName>
      </form>
    </div>
  )
}
