import { useEffect, useState } from "react"
import People from "~icons/solar/users-group-rounded-linear"
import UserPlus from "~icons/solar/user-plus-linear"
import { AgentDialog } from "@/shell/forms/AgentDialog"
import { AgentEditor } from "@/agent/AgentEditor"
import type { Agent } from "@/model/types"
import { sessionState } from "@/acp/session"
import { agentsIn, membersIn } from "@/model/agents"
import { world } from "@/model/data"
import { useSettings } from "./store"
import { useStore } from "@/store"
import { lookOf, PRIMARY_LOOK, providerOfAgent } from "@/model/looks"
import { LookButton } from "@/ui/LookPicker"
import { AgentHead } from "@/ui/Head"
import { memberOf, primaryOf, providerNamed } from "@/chat/provider"
import { RunsOn, runsOnLine } from "@/chat/RunsOn"
import { AIOptions } from "./AIOptions"
import { CopyButton, Empty, Group, Row, SectionHead } from "./ui"

// Each agent's own login, as its connection reports it (host/acp/bridge.ts, src/acp/session.ts). An agent signs in
// with its own CLI (kimi, Claude over ACP, ...); the feed never reads or keeps those credentials, so this only says
// where each one stands, and when one asks for a login, its link and code.

type State = ReturnType<typeof sessionState>

/** Where an agent's own login stands, in a line (Settings → Agents and Plugins share it). */
export function standing(launch: { registry?: string; command: string; args: string[] } | undefined, s: State): { line: string; fail?: boolean; login?: { url: string; code?: string } } {
  if (!launch) return { line: "A recorded sample: it doesn't run or sign in." }
  if (!s) return { line: "Not started yet. It connects on its first prompt, signed in with its own login." }
  if (s.kind === "login") return { line: s.code ? `Needs its own login: enter ${s.code} at ${s.url}` : `Needs its own login at ${s.url}`, login: s }
  if (s.kind === "opening") return { line: "Connecting…" }
  if (s.kind === "closed") return { line: s.error ? `Stopped: ${s.error}` : "Stopped.", fail: !!s.error }
  return { line: `Connected${s.agent ? ` as ${s.agent}` : ""}, signed in with its own login.` }
}

/** Sessions change outside React (the bridge's events): read them again every second while this is shown. */
export function useSessionTick() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
}

/** An agent's login standing: the first of its sessions that has started says where it stands. */
export const agentStanding = (a: Agent) =>
  standing(a.launch, world.connections.filter((c) => c.agent === a.id).map((c) => sessionState(c.id)).find(Boolean))

export function Agents() {
  const { updateAgent } = useStore() // and re-read the world when agents change
  useSessionTick()
  // agents belong to the workspace (docs/organize.md); an agent signs in once, whichever channel calls it
  const { settings, set } = useSettings()
  const primary = primaryOf(settings.workspace, settings)
  const agents = agentsIn(settings.workspace)
  const [adding, setAdding] = useState(false)
  // the agent being changed in the editor: its name, what runs it, its instructions, its tools and files
  const [editing, setEditing] = useState<string>()
  // an agent's page is outside Settings: App follows the hash
  const open = (id: string) => void (location.hash = `#/agent/${id}`)
  return (
    <>
      <AgentDialog workspace={settings.workspace} open={adding} onOpenChange={setAdding} onMade={(a) => open(a.id)} />
      <AgentEditor workspace={settings.workspace} agent={agents.find((a) => a.id === editing)} open={!!editing} onOpenChange={(o) => !o && setEditing(undefined)} />
      <SectionHead
        title="Agents"
        hint="Every chat runs on an AI you've connected, on one of its models. An agent is that with more on top: a name, standing instructions, the tools it may use. raea makes none for you. Each AI signs in with its own login; raea never reads or keeps it."
        action={
          <button type="button" onClick={() => setAdding(true)} className="flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs text-ink-2 hover:bg-hover hover:text-ink" data-testid="new-agent">
            <UserPlus className="size-3.5" /> New agent
          </button>
        }
      />
      {/* the primary (A6a): the one harness at the workspace's root, and what everything unpicked runs on. Any AI or
          agent can be it; there's no Director beyond this choice */}
      <Group label="Primary" testid="agents-primary">
        <Row
          icon={
            // an AI's face as the primary is the workspace's (A8), kept when the AI under it changes; an agent of yours
            // as the primary keeps its own; with none picked yet (#26), the face it will have
            <LookButton
              look={primary.member ? lookOf(primary.member, settings.looks, true) : lookOf({ id: PRIMARY_LOOK, hue: 0 }, settings.looks, true)}
              onChange={(l) => (primary.member && !primary.member.provider ? updateAgent(primary.member.id, { look: l }) : set("looks", { ...settings.looks, [PRIMARY_LOOK]: l }))}
              provider={primary.member ? providerOfAgent(primary.member) : undefined}
              name={primary.member?.name ?? "Primary"}
              size={24}
              label="Change your primary's face"
              testid="primary-look"
            />
          }
          label="Runs the workspace"
          hint="Its own chats, at the workspace's root, and every chat, message and task you don't pick something else for. There is no default: until one is picked here or in Your AI, raea asks before anything runs."
          testid="primary-row"
        >
          <RunsOn
            workspace={settings.workspace}
            pick={{ on: settings.chatOn, model: primary.model }}
            onPick={(p) => {
              set("chatOn", p.on)
              if (p.on && p.model) set("chatModel", { ...settings.chatModel, [p.on]: p.model })
            }}
            testid="primary-on"
            align="end"
          />
        </Row>
        {/* what the person calls the AI under the primary (settings.names): an agent of theirs keeps its own name, in
            its editor */}
        {primary.member?.provider && primary.member.provider !== "raea" && (
          <Row label="What you call it" hint="Its name in its chats, your feed and @ mentions. Clear it to use the AI's own name." testid="primary-name-row">
            <input
              data-testid="primary-name"
              value={settings.names?.[primary.member.provider] ?? ""}
              placeholder={providerNamed(primary.member.provider).name}
              maxLength={40}
              onChange={(e) => {
                const p = primary.member!.provider!
                const { [p]: _, ...rest } = settings.names ?? {}
                set("names", e.target.value.trim() ? { ...rest, [p]: e.target.value } : rest)
              }}
              className="h-8 w-44 rounded-md border border-line-strong bg-raised px-2.5 text-sm text-ink placeholder:text-ink-4 focus:border-accent focus:outline-none"
            />
          </Row>
        )}
      </Group>
      {/* each connected AI's own settings (A7): thinking, mode, its switches, how it starts */}
      <AIOptions />
      {agents.length === 0 && <Empty testid="agents-empty" icon={People}>No agents yet. A chat runs on an AI as it is; make an agent with New agent when you want one with its own instructions and tools.</Empty>}
      {agents.length > 0 && (
        <Group label="Your agents" testid="agents-workspace">
          {agents
            .map((a) => {
              const st = agentStanding(a)
              const how = runsOnLine(a) || null
              return (
                <Row
                  key={a.id}
                  icon={<LookButton look={lookOf(a, settings.looks, false)} provider={providerOfAgent(a)} name={a.name} onChange={(look) => updateAgent(a.id, { look })} size={24} label={`Change ${a.name}'s face`} testid={`agent-look-${a.id}`} />}
                  label={
                    <span className="flex items-baseline gap-2">
                      {a.name}
                      {how && <span className="truncate text-2xs text-ink-4">on {how}</span>}
                    </span>
                  }
                  hint={st.line}
                  tone={st.fail ? "fail" : undefined}
                  testid={`agent-auth-${a.id}`}
                  text={st.line}
                >
                  {st.login?.code && <CopyButton text={st.login.code} label="Copy code" testid={`agent-auth-code-${a.id}`} />}
                  {st.login && <CopyButton text={st.login.url} label="Copy link" />}
                  <button type="button" onClick={() => setEditing(a.id)} className="h-7 rounded-md px-2 text-xs text-ink-3 hover:bg-hover hover:text-ink" data-testid={`agent-edit-${a.id}`}>
                    Edit
                  </button>
                  <button type="button" onClick={() => open(a.id)} className="h-7 rounded-md px-2 text-xs text-ink-3 hover:bg-hover hover:text-ink" data-testid={`agent-open-${a.id}`}>
                    Open
                  </button>
                </Row>
              )
            })}
        </Group>
      )}
      <Archived />
    </>
  )
}

/** Agents archived (from the sidebar's right-click, before 11-15), in this workspace: each brought back with Restore. */
function Archived() {
  const { settings, set } = useSettings()
  const ws = settings.workspace
  const archived = Object.keys(settings.archivedAgents ?? {})
    .map((id) => memberOf(ws, id))
    .filter((a): a is Agent => !!a && membersIn(ws).some((m) => m.id === a.id))
  if (!archived.length) return null
  const restore = (id: string) => {
    const { [id]: _, ...rest } = settings.archivedAgents ?? {}
    set("archivedAgents", rest)
  }
  return (
    <Group label="Archived" testid="agents-archived">
      {archived.map((a) => (
        <Row key={a.id} icon={<AgentHead agent={a} size={24} />} label={a.name} hint="Archived. Its chats and files are kept." testid={`agent-archived-${a.id}`}>
          <button type="button" onClick={() => restore(a.id)} className="h-7 rounded-md px-2 text-xs text-ink-3 hover:bg-hover hover:text-ink" data-testid={`agent-restore-${a.id}`}>
            Restore
          </button>
        </Row>
      ))}
    </Group>
  )
}
