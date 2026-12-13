// Making or changing an agent, in one panel (Shane, 11-09: "an editing ui for creating and editing an agent and what an
// 'agent' is in terms of does it have certain prompts/tools/access"). An agent is a provider a chat could run on bare,
// with more on top (raea docs/agents.feature A6, Shane 11-12); raea ships none. Four things, each a section:
//   Who it is        name, what it does, its face (an animal head in a tone, A8): how it's @mentioned and shown
//   What it runs on  a provider (an ACP agent from the registry, signed in with its own account) and one of its
//                    models, or a command of your own; then that AI's own settings (how hard it thinks, its mode, its
//                    switches: AgentOptions.tsx), each on Default (the AI's defaults in Settings, A7) until set, and the
//                    environment and extra arguments it starts with
//   Instructions     its standing prompt, sent ahead of the project's context with its first message in each project
//   What it can use  raea's tools (the feed, boards and flows, the editor, the workspace), refused by the host when
//                    left off (host/acp/hub.ts); its own MCP servers and skills (Launch.mcp, Launch.skills); and its
//                    approvals: asking before each change, going ahead inside the project's folder (Launch.allowFolder),
//                    or always approved, never asking (Launch.approve)
// It belongs to the workspace (docs/organize.md): projects call it with an @mention, each call its own session. A
// change reaches a session the next time it opens: the host reopens a session whose launch changed, and instructions
// go with a session's first message.
import { Dialog } from "radix-ui"
import { useState, type ReactNode } from "react"
import { z } from "zod"
import Close from "~icons/solar/close-circle-linear"
import { useModels, useOptions, usePrefs } from "@/chat/models"
import { chatMember, PROVIDERS } from "@/chat/provider"
import { useSettings } from "@/settings/store"
import { cn } from "@/lib/cn"
import type { Agent, Launch } from "@/model/types"
import { useStore } from "@/store"
import { control } from "@/ui/form/Field"
import { membersIn } from "@/model/agents"
import { defaultLook, emojiOfLook, lookOf, type Look } from "@/model/looks"
import { AgentFace } from "@/ui/AgentFace"
import { LookPicker } from "@/ui/LookPicker"
import { Button, Segmented } from "@/ui/primitives"
import { argsOf, argsText, envOf, envText, LaunchFields, OptionFields, type Values } from "./AgentOptions"
import { allowed, TOOL_GROUPS, toolsToKeep } from "./tools"
import { nameOf } from "./sources/names"
import { SourcesControl } from "./sources/Sources"

const CUSTOM = "custom"

/** What the panel holds, checked before it saves. */
export const agentEditSchema = z
  .object({
    name: z.string().trim().min(1, "Give the agent a name.").max(32, "Keep it under 32 characters."),
    role: z.string().trim().max(80, "A few words: what it does."),
    hue: z.number().int().min(0).max(7),
    harness: z.string().min(1, "Pick the AI it runs on."),
    command: z.string(),
    model: z.string(),
    instructions: z.string().max(8000, "Keep its instructions under 8,000 characters; the project's brief carries the rest."),
    env: z.string(),
    args: z.string(),
  })
  .refine((a) => a.harness !== CUSTOM || a.command.trim(), { message: "The command that starts it, e.g. `my-agent --acp`.", path: ["command"] })
  .refine((a) => !envOf(a.env).bad.length, { message: "One NAME=value a line.", path: ["env"] })

/** what it may do without asking: nothing, its project's folder, or everything ("Always approve", Shane 11-09) */
export type Approval = "ask" | "folder" | "always"
type Draft = z.input<typeof agentEditSchema> & { tools: Set<string>; approval: Approval; options: Values; look?: Look; servers: string[]; skills: string[] }

// an agent with no launch runs on its provider, else nothing yet: there is no default AI (chat/provider.ts)
const harnessOf = (a: Agent) => (!a.launch ? (a.provider ?? "") : (a.launch.registry ?? CUSTOM))

function draftOf(agent: Agent | undefined, initial?: { name: string; role: string }, harness?: string): Draft {
  const l = agent?.launch
  return {
    name: agent?.name ?? initial?.name ?? "",
    role: agent?.role ?? initial?.role ?? "",
    hue: agent?.hue ?? 2,
    harness: agent ? harnessOf(agent) : (harness ?? ""),
    command: l && !l.registry ? [l.command, ...l.args].join(" ") : "",
    model: l?.model ?? "",
    instructions: agent?.instructions ?? "",
    tools: allowed(l?.tools),
    servers: (l?.mcp ?? []).map((m) => m.source),
    skills: (l?.skills ?? []).map((m) => m.source),
    approval: l?.approve ? "always" : l?.allowFolder ? "folder" : "ask",
    options: { ...l?.options },
    env: envText(l?.env),
    args: argsText(l?.extraArgs),
    // a new agent's face: one from a fresh id, so two made in a row don't look alike
    look: agent ? lookOf(agent, undefined, false) : defaultLook({ id: `${Date.now()}`, hue: 2 }),
  }
}

/** The launch a draft saves: what runs it, its MCP servers and skills, and what its place gave it (its folder) kept. */
export function launchOf(d: Draft, was: Launch | undefined): Launch {
  const [command, ...args] = d.command.trim().split(/\s+/)
  const runs = d.harness === CUSTOM ? { registry: undefined, command, args } : { registry: d.harness, command: "", args: [] }
  // the model goes with its provider (changing the provider clears it in the draft); a command of your own picks its own
  const model = d.harness !== CUSTOM && d.model ? d.model : undefined
  // its AI's options (a command of your own reports none here); environment goes with any, arguments with a provider
  // (a command of your own has its arguments in its command)
  const options = d.harness !== CUSTOM && Object.keys(d.options).length ? { ...d.options } : undefined
  const env = envOf(d.env).env
  const extraArgs = d.harness !== CUSTOM ? argsOf(d.args) : []
  const l: Launch = {
    ...was,
    ...runs,
    model,
    options,
    env: Object.keys(env).length ? env : undefined,
    extraArgs: extraArgs.length ? extraArgs : undefined,
    tools: toolsToKeep(d.tools),
    mcp: d.servers.length ? d.servers.map((source) => ({ name: nameOf(source), source })) : undefined,
    skills: d.skills.length ? d.skills.map((source) => ({ name: nameOf(source), source })) : undefined,
    allowFolder: d.approval === "folder" || undefined,
    approve: d.approval === "always" || undefined,
  }
  if (!l.registry) delete l.registry
  if (!l.model) delete l.model
  if (!l.options) delete l.options
  if (!l.env) delete l.env
  if (!l.extraArgs) delete l.extraArgs
  if (!l.tools) delete l.tools
  if (!l.mcp) delete l.mcp
  if (!l.skills) delete l.skills
  if (!l.allowFolder) delete l.allowFolder
  if (!l.approve) delete l.approve
  return l
}

export function AgentEditor({
  workspace,
  agent,
  open,
  onOpenChange,
  onSaved,
  callIn,
  initial,
  harness,
}: {
  workspace: string
  /** the agent to change; none makes a new one */
  agent?: Agent
  open: boolean
  onOpenChange: (o: boolean) => void
  onSaved?: (a: Agent) => void
  /** a new agent made from a project is called there at once */
  callIn?: string
  /** a brief names an agent that isn't connected yet: start from its name and role */
  initial?: { name: string; role: string }
  /** what runs a new one, to start from (Plugins' "Add another"): a provider's id (chat/provider.ts PROVIDERS) or "custom" */
  harness?: string
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-2 right-2 z-50 flex w-[min(600px,calc(100vw-16px))] flex-col rounded-xl border border-line-strong bg-overlay shadow-[0_24px_64px_-24px_rgb(0_0_0/0.8)]"
          data-testid="agent-editor"
        >
          {/* a fresh draft each time it opens */}
          {open && <Body key={agent?.id ?? "new"} workspace={workspace} agent={agent} close={() => onOpenChange(false)} onSaved={onSaved} callIn={callIn} initial={initial} harness={harness} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Body({ workspace, agent, close, onSaved, callIn, initial, harness }: { workspace: string; agent?: Agent; close: () => void; onSaved?: (a: Agent) => void; callIn?: string; initial?: { name: string; role: string }; harness?: string }) {
  const { addAgent, updateAgent, call } = useStore()
  // a new agent starts on the primary's AI when there is one; else the person picks (there is no default)
  const { settings } = useSettings()
  const [d, setD] = useState(() => draftOf(agent, initial, harness ?? chatMember(workspace, settings.chatOn)?.provider))
  const [tried, setTried] = useState(false)
  const [error, setError] = useState<string>()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  // what the workspace's other agents already have, to pick from without pasting it again
  const otherSources = (k: "mcp" | "skills") => [...new Set(membersIn(workspace).filter((a) => a.id !== agent?.id).flatMap((a) => (a.launch?.[k] ?? []).map((m) => m.source)))]
  const check = agentEditSchema.safeParse(d)
  const issue = (path: string) => (tried && !check.success ? check.error.issues.find((i) => i.path[0] === path)?.message : undefined)

  const look = d.look ?? defaultLook({ id: "new", hue: d.hue })
  const save = () => {
    setTried(true)
    if (!check.success) return
    try {
      const v = check.data
      const launch = launchOf(d, agent?.launch)
      const fields = { name: v.name, role: v.role || "agent", hue: v.hue, look, instructions: v.instructions.trim() || undefined }
      let saved: Agent
      if (agent) {
        updateAgent(agent.id, { ...fields, launch })
        saved = agent
      } else {
        saved = addAgent({ ...fields, workspace, launch })
        if (callIn) call(saved.id, callIn)
      }
      close()
      onSaved?.(saved)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const runners = [...PROVIDERS.map((p) => ({ value: p.id, label: p.name })), { value: CUSTOM, label: "Custom" }]
  // the provider's models, from its session's model option (chat/models.ts), as New chat offers them
  const models = useModels(d.harness === CUSTOM ? undefined : d.harness)
  // and its other options, each defaulting to what the person set for that AI in Settings → Agents (A7)
  const options = useOptions(d.harness === CUSTOM ? undefined : d.harness)
  const prefs = usePrefs(d.harness === CUSTOM ? undefined : d.harness)
  const runsName = PROVIDERS.find((p) => p.id === d.harness)?.name
  const toolCount = d.tools.size
  const total = TOOL_GROUPS.reduce((n, g) => n + g.tools.length, 0)

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <header className="flex items-start gap-3 border-b border-line px-5 py-4">
        <AgentFace emoji={emojiOfLook(look)} provider={d.harness || undefined} name={d.name || "New agent"} hue={d.hue} size={36} label={`${d.name || "New agent"}'s face`} />
        <div className="min-w-0 flex-1">
          <Dialog.Title className="truncate text-sm font-medium" data-testid="agent-editor-title">
            {agent ? `Edit ${agent.name}` : "New agent"}
          </Dialog.Title>
          <p className="mt-1 text-xs text-ink-3">An agent is one of your AIs with more on top: a name to @mention, the model it runs, standing instructions, the tools it may use, and what it may do without asking. Pick it in any chat's menu, or make it the primary.</p>
        </div>
        <Dialog.Close asChild>
          <button type="button" aria-label="Close" className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink">
            <Close className="size-4" />
          </button>
        </Dialog.Close>
      </header>

      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-5">
        <Section n={1} title="Who it is" does="How it's @mentioned, and the face it shows in the sidebar, its chats and the feed.">
          <div className="grid grid-cols-[1fr_1.4fr] gap-3">
            <Field label="Name" id="agent-name" error={issue("name")}>
              <input id="agent-name" autoFocus value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="Lighting" className={cn(control, "h-8")} data-testid="agent-name" aria-invalid={issue("name") ? true : undefined} />
            </Field>
            <Field label="What it does" id="agent-role" optional error={issue("role")}>
              <input id="agent-role" value={d.role} onChange={(e) => set("role", e.target.value)} placeholder="lights and exposure" className={cn(control, "h-8")} data-testid="agent-role" />
            </Field>
          </div>
          {/* its face: the icon of the AI it runs on, or an emoji wearing that icon (ui/AgentFace.tsx) */}
          <LookPicker look={look} onChange={(l) => setD((x) => ({ ...x, look: l }))} provider={d.harness || undefined} name={d.name} size={32} testid="agent-look" />
        </Section>

        <Section n={2} title="What it runs on" does="One of your AIs and its model. Each signs in with its own account the first time; raea never holds its login.">
          <div className="flex">
            <Segmented label="Runs on" value={d.harness} options={runners} onChange={(v) => setD((x) => ({ ...x, harness: v, model: "", options: {} }))} testid="agent-preset" />
          </div>
          {issue("harness") && <p role="alert" className="text-2xs text-fail" data-testid="agent-preset-error">{issue("harness")}</p>}
          {d.harness !== CUSTOM && models && models.options.length > 0 && (
            <Field label="Model" id="agent-model" optional hint={`Unset, it runs ${models.options.find((o) => o.value === models.current)?.name ?? "the AI's own default"}.`}>
              <select id="agent-model" value={d.model} onChange={(e) => set("model", e.target.value)} className={cn(control, "h-8")} data-testid="agent-model">
                <option value="">Its default</option>
                {models.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {d.harness === CUSTOM && (
            <Field label="Command" id="agent-command" hint="Runs in the project's folder: anything that speaks ACP over stdio." error={issue("command")}>
              <input id="agent-command" value={d.command} onChange={(e) => set("command", e.target.value)} placeholder="my-agent --acp" className={cn(control, "h-8 font-mono")} data-testid="agent-command" />
            </Field>
          )}
          {d.harness !== CUSTOM && options && (
            <div className="space-y-2 pt-1">
              <span className="block text-xs text-ink-2">{runsName}'s settings</span>
              <OptionFields options={options} values={d.options} onChange={(v) => set("options", v)} under={prefs?.options} underName={runsName} testid="agent-option" />
            </div>
          )}
          <details className="pt-1" open={!!(agent?.launch?.env || agent?.launch?.extraArgs)}>
            <summary className="cursor-pointer text-2xs font-medium text-ink-4 select-none hover:text-ink-2">How it starts</summary>
            <div className="pt-3">
              <LaunchFields env={d.env} args={d.args} onEnv={(t) => set("env", t)} onArgs={(t) => set("args", t)} noArgs={d.harness === CUSTOM} testid="agent-launch" envError={issue("env")} />
            </div>
          </details>
        </Section>

        <Section n={3} title="Instructions" does="Sent ahead of the project's context with its first message in each project: how it should work, what it checks, what it never does.">
          <Field label="Instructions" id="agent-instructions" optional error={issue("instructions")}>
            <textarea
              id="agent-instructions"
              rows={7}
              value={d.instructions}
              onChange={(e) => set("instructions", e.target.value)}
              placeholder={"Light every shot from one key, warm, from the window side.\nCheck exposure on the faces before posting.\nNever change the edit; post notes for the editor instead."}
              className={cn(control, "resize-y py-1.5 leading-5")}
              data-testid="agent-instructions"
            />
          </Field>
          <p className="text-2xs text-ink-4">A session that's already running gets new instructions the next time it starts.</p>
        </Section>

        <Section
          n={4}
          title="What it can use"
          does="raea's tools it may call. A tool left off isn't offered to it, and raea refuses it if asked."
          aside={
            <span className="text-2xs text-ink-4 tabular-nums" data-testid="agent-tool-count">
              {toolCount === total ? `All ${total}` : `${toolCount} of ${total}`}
            </span>
          }
        >
          <div className="divide-y divide-line rounded-lg border border-line">
            {TOOL_GROUPS.map((g) => (
              <ToolGroupRow key={g.id} group={g} ticked={d.tools} onChange={(tools) => set("tools", tools)} />
            ))}
          </div>
          <div className="space-y-2 pt-2">
            <span className="text-xs text-ink-2">Approvals</span>
            <div role="radiogroup" aria-label="Approvals" className="grid gap-1.5">
              <Choice on={d.approval === "ask"} onPick={() => set("approval", "ask")} title="Ask me each time" says="Every edit, command or file it writes waits for your yes." testId="agent-approve-ask" />
              <Choice on={d.approval === "folder"} onPick={() => set("approval", "folder")} title="Approve inside its project's folder" says="Changes inside the project's folder go ahead; anything outside it still asks." testId="agent-approve-folder" />
              <Choice on={d.approval === "always"} onPick={() => set("approval", "always")} title="Always approve" says="It never asks: every file, command and web request it makes goes ahead. Only for agents you trust." testId="agent-approve-always" />
            </div>
          </div>
          <div className="space-y-2 pt-2">
            <span className="text-xs text-ink-2">MCP servers</span>
            <SourcesControl value={d.servers} kind="servers" others={otherSources("mcp")} onChange={(v) => set("servers", v)} testId="agent-servers" />
          </div>
          <div className="space-y-2 pt-2">
            <span className="text-xs text-ink-2">Skills</span>
            <SourcesControl value={d.skills} kind="skills" others={otherSources("skills")} onChange={(v) => set("skills", v)} testId="agent-skills" />
          </div>
        </Section>
      </div>

      {error && (
        <p role="alert" className="mx-5 mb-3 rounded-md border border-fail/40 bg-fail-soft px-3 py-2 text-xs text-fail" data-testid="form-error">
          {error}
        </p>
      )}
      <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={tried && !check.success} data-testid={agent ? "save-agent" : "make-agent"}>
          {agent ? "Save" : "Add agent"}
        </Button>
      </footer>
    </form>
  )
}

/** A label, the control, then its error or hint: the form kit's frame (ui/form/Field.tsx), without a form hook. */
function Field({ label, id, hint, optional, error, children }: { label: string; id: string; hint?: ReactNode; optional?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline gap-2">
        <label htmlFor={id} className="text-xs text-ink-2">
          {label}
        </label>
        {optional && <span className="text-2xs text-ink-4">optional</span>}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-2xs text-fail" data-testid="field-error">
          {error}
        </p>
      ) : hint ? (
        <p className="text-2xs leading-4 text-ink-4">{hint}</p>
      ) : null}
    </div>
  )
}

function Section({ n, title, does, aside, children }: { n: number; title: string; does: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-labelledby={`agent-section-${n}`}>
      <div className="flex items-baseline gap-2">
        <span className="text-2xs text-ink-4 tabular-nums">{n}</span>
        <h3 id={`agent-section-${n}`} className="text-xs font-medium text-ink">
          {title}
        </h3>
        <span className="flex-1" />
        {aside}
      </div>
      <p className="-mt-2 text-xs text-ink-3">{does}</p>
      {children}
    </section>
  )
}

function ToolGroupRow({ group, ticked, onChange }: { group: (typeof TOOL_GROUPS)[number]; ticked: Set<string>; onChange: (t: Set<string>) => void }) {
  const on = group.tools.filter((t) => ticked.has(t.name)).length
  const all = on === group.tools.length
  const [open, setOpen] = useState(false)
  const flip = (names: string[], to: boolean) => {
    const next = new Set(ticked)
    names.forEach((n) => (to ? next.add(n) : next.delete(n)))
    onChange(next)
  }
  return (
    <div data-testid={`agent-tools-${group.id}`}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <Check state={all ? "on" : on ? "some" : "off"} label={group.label} onClick={() => flip(group.tools.map((t) => t.name), !all)} testId={`agent-tools-${group.id}-all`} />
        <button type="button" onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className="block text-xs text-ink">{group.label}</span>
          <span className="block truncate text-2xs text-ink-4">{group.does}</span>
        </button>
        <span className="text-2xs text-ink-4 tabular-nums">
          {on}/{group.tools.length}
        </span>
      </div>
      {open && (
        <ul className="space-y-1 pb-2.5 pl-10 pr-3">
          {group.tools.map((t) => (
            <li key={t.name} className="flex items-center gap-2.5">
              <Check state={ticked.has(t.name) ? "on" : "off"} label={t.label} onClick={() => flip([t.name], !ticked.has(t.name))} testId={`agent-tool-${t.name}`} />
              <span className="text-xs text-ink-2">{t.label}</span>
              <code className="ml-auto text-2xs text-ink-4">{t.name}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Check({ state, label, onClick, testId }: { state: "on" | "off" | "some"; label: string; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "some" ? "mixed" : state === "on"}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-accent",
        state === "off" ? "border-line-strong" : "border-accent bg-accent",
      )}
      data-testid={testId}
    >
      {state === "on" && (
        <svg viewBox="0 0 10 10" className="size-2.5" fill="none" aria-hidden>
          <path d="M2 5.2 4.1 7.2 8 3" stroke="var(--ground)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {state === "some" && <span className="h-0.5 w-2 rounded-full bg-[var(--ground)]" aria-hidden />}
    </button>
  )
}

function Choice({ on, onPick, title, says, testId }: { on: boolean; onPick: () => void; title: string; says: string; testId?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={cn("flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors duration-150", on ? "border-accent/60 bg-selected" : "border-line hover:border-line-strong")}
      data-testid={testId}
    >
      <span className={cn("mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border", on ? "border-accent" : "border-line-strong")}>{on && <span className="size-1.5 rounded-full bg-accent" />}</span>
      <span className="min-w-0">
        <span className="block text-xs text-ink">{title}</span>
        <span className="block text-2xs text-ink-4">{says}</span>
      </span>
    </button>
  )
}
