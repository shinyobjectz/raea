// The end of the Plugins marketplace: what isn't in it, made or added (Shane 11-09: "a more user friendly card or
// interactive wizard for creating a plugin with your agent or uploading any kind of link... better laid out among the
// marketplace concept so it feels natural", in place of an install box on top). Two cards, as the catalog's tiles are:
// Build one with your agent (a short wizard: what it should do, where it shows, then a chat that builds it as a raea
// package in its own folder, checks it and offers it for the person's approval, docs/ecosystem.feature EC9), and Add
// from a link (an npm name, a Git URL or a folder installs, off until approved; any other link starts the wizard from it).
import { useState } from "react"
import Link from "~icons/solar/link-round-angle-linear"
import Magic from "~icons/solar/magic-stick-3-linear"
import Panel from "~icons/solar/sidebar-minimalistic-linear"
import Cursor from "~icons/solar/cursor-linear"
import Cards from "~icons/solar/widget-4-linear"
import Layers from "~icons/solar/layers-minimalistic-linear"
import Question from "~icons/solar/question-circle-linear"
import { primaryOf } from "@/chat/provider"
import { PickPrimary } from "@/chat/PickPrimary"
import { startChat } from "@/chat/sessions"
import { cn } from "@/lib/cn"
import { useSettings } from "@/settings/store"
import { control } from "@/ui/form/Field"
import { FormDialog } from "@/ui/form/FormDialog"
import { Button } from "@/ui/primitives"
import { change } from "./installed"
import { useInDesk } from "./data"
import { osWords } from "@/lib/machine"

/** Where a plugin shows up, as the person would say it; "any" lets the agent choose. */
const WHERE = [
  { value: "tool", label: "A tool in the toolbar", line: "Works on the picture: measure, draw, pick, ask about a place", icon: Cursor },
  { value: "panel", label: "A panel beside the feed", line: "Always there while you work", icon: Panel },
  { value: "item", label: "A kind of feed item", line: "Something agents post that you use in the feed", icon: Cards },
  { value: "parts", label: "Parts for compositions", line: "Components and effects your videos import", icon: Layers },
  { value: "any", label: "Not sure", line: "Your agent picks", icon: Question },
] as const
type Where = (typeof WHERE)[number]["value"]

/** A repository's page on a Git host, with or without https:// */
const GIT_HOST = /^(https?:\/\/)?(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/\s]+\/[^/\s]+/

/** What a link is, read as it's typed: something to install, or something to build from. */
export function linkKind(s: string): { kind: "npm" | "git" | "folder" | "web" | "none"; says: string } {
  const t = s.trim()
  if (!t) return { kind: "none", says: "" }
  if (/^(\/|~\/|\.\.?\/)/.test(t)) return { kind: "folder", says: osWords("A folder on this Mac: installed from it, and it reloads as its author saves") }
  if (/^(git@|git\+|ssh:\/\/)/.test(t) || /\.git$/.test(t) || GIT_HOST.test(t))
    return { kind: "git", says: "A Git repository: installed from it" }
  if (/^https?:\/\/(www\.)?npmjs\.com\/package\//.test(t)) return { kind: "npm", says: "An npm package: installed by its name" }
  if (/^https?:\/\//.test(t)) return { kind: "web", says: "Not a package: your agent can build a plugin from it (an API, a service, a tool's docs)" }
  if (/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(@[\w.^~<>=-]+)?$/i.test(t)) return { kind: "npm", says: "An npm package: installed by its name" }
  return { kind: "none", says: "An npm name (@you/raea-grain), a Git URL, a folder (~/code/my-plugin) or any link" }
}

/** What's installed for what was typed: an npmjs.com page's package name, a Git host's page as https://; else as typed. */
export const installable = (s: string) => {
  const t = s.trim().replace(/\/+$/, "")
  if (/^https?:\/\/(www\.)?npmjs\.com\/package\//.test(t)) return t.replace(/^https?:\/\/(www\.)?npmjs\.com\/package\//, "")
  // a Git host's page typed without its scheme is still its repository
  return GIT_HOST.test(t) && !/^https?:\/\//.test(t) ? `https://${t}` : t
}

/** What the chat that builds it starts with: the ask, then how a raea plugin is made, so any provider can do it. */
export function buildPrompt(what: string, where: Where, from?: string): string {
  const shows = where === "any" ? "wherever it fits best (a tool in a preview's toolbar, a panel beside the feed, a kind of feed item, or parts compositions import)" : WHERE.find((w) => w.value === where)!.label.toLowerCase()
  return [
    `Make me a raea plugin: ${what.trim()}`,
    `It shows up as ${shows}.${from ? ` Start from ${from}.` : ""}`,
    "",
    "Make it a raea package in a folder of its own (~/raea-plugins/<name>): an npm package whose package.json has a \"raea\" key (its title, \"app\": { \"contributes\": [{ \"point\": \"tool\" | \"panel\" | \"item\", \"id\", \"title\", \"entry\": \"./app/X.tsx\" }], \"permissions\", \"network\" } for what it adds to the app, \"engine\": { \"imports\" } for parts compositions import). Each entry is a React .tsx that talks to the app only through @raea/app. Ask for only the permissions and hosts it needs.",
    "A tool goes in the toolbar at the bottom of every preview (feed items, compositions, components, models: its \"on\" names which). With \"runs\": \"stage\" it works on the picture itself: app.onStage(e => ...) is told each press, move and let-go (x, y from 0 to 1, and on a press the part under it: its name, its code's place, its 3D point), app.marks([...]) draws dots, lines, boxes and labels over the picture, app.compose(text) writes into the box the person sends notes from (permission composer:write), app.cursor, app.size(px) sizes its small panel over the toolbar (0 hides it) and app.done() hands back to Select. Give it an \"icon\" (ruler, pen, pipette, magic, crop, text, target, camera, palette, scissors, sun, eye, pin, widget), a one-letter \"key\" the app doesn't use, and a \"hint\".",
    "Check it with `raea app check DIR`, then show me the folder: I install it from Plugins → Add from a link, read what it adds and may do, and approve it. Tell me what you made and how to use it.",
  ].join("\n")
}

export function MakeYourOwn({ onInstalled }: { onInstalled?: () => void }) {
  const [wizard, setWizard] = useState<{ from?: string } | null>(null)
  const [adding, setAdding] = useState(false)
  return (
    <section className="mt-10" aria-labelledby="plugins-make" data-testid="plugins-make">
      <div className="mb-3">
        <h2 id="plugins-make" className="text-sm font-medium text-ink">
          Make your own
        </h2>
        <p className="mt-0.5 text-xs text-ink-4">Not here? Your agent builds it, or add one from anywhere. Nothing runs until you've read what it does and approved it.</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-2">
        <MakeCard icon={Magic} title="Build one with your agent" line="Say what it should do; your agent writes it, checks it and hands it to you to approve." action="Start" onClick={() => setWizard({})} testId="plugins-make-build" />
        <MakeCard icon={Link} title="Add from a link" line={osWords("An npm package, a Git repository, a folder on this Mac, or any link to build one from.")} action="Add" onClick={() => setAdding(true)} testId="plugins-make-link" />
      </div>
      <BuildWizard open={!!wizard} from={wizard?.from} onOpenChange={(o) => !o && setWizard(null)} />
      <AddLink
        open={adding}
        onOpenChange={setAdding}
        onInstalled={() => (setAdding(false), onInstalled?.())}
        onBuild={(from) => (setAdding(false), setWizard({ from }))}
      />
    </section>
  )
}

function MakeCard({ icon: Icon, title, line, action, onClick, testId }: { icon: typeof Magic; title: string; line: string; action: string; onClick: () => void; testId: string }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onClick())}
      aria-label={`${title}: ${line}`}
      className="group/tile flex min-h-[132px] cursor-default flex-col rounded-xl border border-dashed border-line-strong bg-transparent p-3.5 transition-[border-color,background-color] duration-150 outline-none hover:border-accent/60 hover:bg-raised/60 focus-visible:border-accent"
      data-testid={testId}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <span className="text-sm font-medium text-ink">{title}</span>
          <p className="mt-1 line-clamp-2 text-xs leading-[18px] text-ink-3">{line}</p>
        </div>
      </div>
      <div className="mt-auto flex justify-end pt-3">
        <Button onClick={(e) => (e.stopPropagation(), onClick())}>{action}</Button>
      </div>
    </div>
  )
}

/** Two steps: what it should do (and where it shows), then who builds it; Start opens the chat that does. */
function BuildWizard({ open, from, onOpenChange }: { open: boolean; from?: string; onOpenChange: (o: boolean) => void }) {
  const { settings, setThread } = useSettings()
  const desk = useInDesk()
  const [what, setWhat] = useState("")
  const [where, setWhere] = useState<Where>("any")
  const [step, setStep] = useState<1 | 2>(1)
  const [error, setError] = useState<string>()
  const { member, model } = primaryOf(settings.workspace, settings)
  const close = (o: boolean) => {
    onOpenChange(o)
    if (!o) (setStep(1), setError(undefined))
  }
  const submit = () => {
    if (!what.trim()) return setError("Say what it should do: a sentence is enough")
    // raea.app v3: a chat with the workspace's agent, the ask written in its box (raea cloud's chats.js #/chats/new?ask=)
    if (desk) {
      close(false)
      setWhat("")
      location.hash = `#/chats/new?ask=${encodeURIComponent(buildPrompt(what, where, from))}`
      return
    }
    if (step === 1) return (setError(undefined), setStep(2))
    // no AI picked yet (there is no default): step 2 shows the pick, and Start waits for it
    if (!member) return setError("Pick the AI that builds it")
    const conn = startChat(settings.workspace, member, undefined, buildPrompt(what, where, from), setThread, model)
    close(false)
    setWhat("")
    location.hash = `#/session/${conn}`
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={close}
      title="Build a plugin with your agent"
      description={step === 1 ? "What should it do? Your agent writes it as a raea package and hands it to you to approve." : "Your agent builds it in a chat of its own, where you can steer it."}
      onSubmit={submit}
      error={error}
      testId="plugin-wizard"
      footer={
        <>
          {step === 2 && <Button onClick={() => setStep(1)}>Back</Button>}
          <Button type="submit" variant="primary" data-testid="plugin-wizard-next">
            {step === 1 && !desk ? "Next" : "Start building"}
          </Button>
        </>
      }
    >
      {step === 1 ? (
        <>
          {from && (
            <p className="truncate rounded-md border border-line bg-side px-2.5 py-1.5 font-mono text-2xs text-ink-3" data-testid="plugin-wizard-from">
              From {from}
            </p>
          )}
          <label className="block space-y-1.5">
            <span className="text-xs text-ink-2">What it does</span>
            <textarea
              value={what}
              onChange={(e) => setWhat(e.target.value)}
              rows={3}
              autoFocus
              placeholder="Show my Frame.io comments beside the feed, and post my replies back"
              className={cn(control, "resize-none py-2 text-sm")}
              data-testid="plugin-wizard-what"
            />
          </label>
          <div className="space-y-1.5">
            <span className="text-xs text-ink-2">Where it shows up</span>
            <div role="radiogroup" aria-label="Where it shows up" className="grid grid-cols-2 gap-1.5">
              {WHERE.map((w) => (
                <button
                  key={w.value}
                  type="button"
                  role="radio"
                  aria-checked={where === w.value}
                  onClick={() => setWhere(w.value)}
                  className={cn(
                    "flex items-start gap-2 rounded-lg border p-2.5 text-left transition-colors duration-150",
                    where === w.value ? "border-accent/60 bg-selected" : "border-line hover:border-line-strong",
                    w.value === "any" && "col-span-2",
                  )}
                  data-testid={`plugin-wizard-where-${w.value}`}
                >
                  <w.icon className={cn("mt-px size-4 shrink-0", where === w.value ? "text-accent" : "text-ink-3")} />
                  <span className="min-w-0">
                    <span className="block text-xs text-ink">{w.label}</span>
                    <span className="block text-2xs leading-4 text-ink-4">{w.line}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3 text-xs text-ink-2" data-testid="plugin-wizard-review">
          {!member && <PickPrimary why="Pick the AI that builds it" />}
          <div className="rounded-lg border border-line bg-side p-3">
            <p className="text-ink">{what.trim()}</p>
            <p className="mt-1 text-2xs text-ink-4">{WHERE.find((w) => w.value === where)!.label}{from ? ` · from ${from}` : ""}</p>
          </div>
          <ol className="list-decimal space-y-1 pl-4 text-ink-3">
            <li>{member?.name ?? "The AI you pick"} writes it in a folder of its own and checks it.</li>
            <li>It shows you the folder; you add it here and read what it adds and may do.</li>
            <li>It runs once you approve it, and reloads as it's changed.</li>
          </ol>
          {member && <p className="text-2xs text-ink-4">Runs on {member.name}, as New chat would; change that in New chat.</p>}
        </div>
      )}
    </FormDialog>
  )
}

/** One field that reads what's pasted: a package installs (off until approved); any other link builds from it. */
function AddLink({ open, onOpenChange, onInstalled, onBuild }: { open: boolean; onOpenChange: (o: boolean) => void; onInstalled: () => void; onBuild: (from: string) => void }) {
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const k = linkKind(input)
  const submit = async () => {
    if (k.kind === "none") return setError(input.trim() ? k.says : "Paste a package name, a Git URL, a folder or a link")
    if (k.kind === "web") return onBuild(input.trim())
    setBusy(true)
    setError(undefined)
    try {
      await change({ op: "install", input: installable(input) })
      setInput("")
      onInstalled()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => (onOpenChange(o), !o && setError(undefined))}
      title="Add a plugin from a link"
      description="It's added off: you read what it adds, what it may do and where it may connect, then approve it."
      onSubmit={() => void submit()}
      error={error}
      testId="plugin-add"
      footer={
        <Button type="submit" variant="primary" disabled={busy || k.kind === "none"} data-testid="plugin-add-go">
          {busy ? "Adding…" : k.kind === "web" ? "Build from this" : "Add"}
        </Button>
      }
    >
      <label className="block space-y-1.5">
        <span className="text-xs text-ink-2">Link</span>
        <input
          value={input}
          onChange={(e) => (setInput(e.target.value), setError(undefined))}
          autoFocus
          placeholder="@you/raea-grain, github.com/you/plugin, ~/code/my-plugin, or any link"
          className={cn(control, "h-9 font-mono text-xs placeholder:font-sans")}
          data-testid="plugin-install-input"
        />
        <span className={cn("block text-2xs leading-4", k.kind === "none" ? "text-ink-4" : "text-ink-3")} data-testid="plugin-add-kind" data-kind={k.kind}>
          {k.says || osWords("An npm name, a Git URL, a folder on this Mac, or any link")}
        </span>
      </label>
    </FormDialog>
  )
}
