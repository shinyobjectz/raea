// Settings › Your AI (11-26, one Settings): the one place the AI that runs your projects is picked, whether agents act
// without asking, whether they may share, and the way to sign in to another AI (Connections).
import { useEffect, useState } from "react"
import AiIcon from "~icons/solar/cpu-bolt-linear"
import ShieldIcon from "~icons/solar/shield-check-linear"
import ShareIcon from "~icons/solar/share-linear"
import KeyIcon from "~icons/solar/login-2-linear"
import { RunsOn } from "@/chat/RunsOn"
import { planRequired, share } from "@/share/api"
import { osWords } from "@/lib/machine"
import { useSettings } from "./store"
import { host, PlanChip, Row, SetSwitch, upgrade } from "./ui"

export function YourAI() {
  const { settings, set } = useSettings()
  return (
    <div className="set" data-testid="settings-ai">
      <Row icon={<AiIcon />} label="Runs your projects" hint={osWords("The AI your agents work with on this Mac")} testid="general-mac-agent" q="model ai claude codex kimi gemini agent">
        <RunsOn
          workspace={settings.workspace}
          // nothing picked: the host's default (local-cloud/serve.ts DEFAULT_AGENT)
          pick={{ on: settings.chatOn ?? "claude-acp", model: settings.chatModel?.[settings.chatOn ?? "claude-acp"] }}
          onPick={(p) => {
            set("chatOn", p.on)
            if (p.on && p.model) set("chatModel", { ...settings.chatModel, [p.on]: p.model })
          }}
          testid="general-mac-agent-on"
          align="end"
        />
      </Row>
      <ActWithoutAsking />
      <AgentsMayShare />
      <Row icon={<KeyIcon />} label="Sign in to another AI" hint="Claude, ChatGPT, Kimi and more, in Plugins" go="#/connections" q="connections sign in ai model" testid="settings-ai-connections" />
    </div>
  )
}

/** Agents act without asking (host/app-prefs.ts "approve"): every permission an agent asks for is allowed without
 *  asking, in every session. On unless turned off; said in amber while it's on. */
function ActWithoutAsking() {
  const [on, setOn] = useState<boolean>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    host<{ on: boolean }>("/host/desk", { op: "approve" }).then((s) => setOn(s.on), (e: Error) => setError(e.message))
  }, [])
  const change = (next: boolean) => host<{ on: boolean }>("/host/desk", { op: "approve", on: next }).then((s) => setOn(s.on), (e: Error) => setError(e.message))
  const hint = error ?? (on === false ? "Agents ask before commands, file changes or going online" : on ? "On: agents run commands, change files and go online without asking" : "Reading…")
  return (
    <Row icon={<ShieldIcon />} label="Agents act without asking" hint={hint} tone={error ? "fail" : on ? "warn" : undefined} testid="general-approve" q="approve permissions ask">
      {on !== undefined && <SetSwitch checked={on} onChange={change} label="Agents act without asking" testid="general-approve-switch" />}
    </Row>
  )
}

/** Agents can share (docs/review.feature R4): review links and inviting people, for the person. Pro's. */
function AgentsMayShare() {
  const [on, setOn] = useState<boolean>()
  const [needs, setNeeds] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => void share<{ on: boolean }>("agents").then((r) => (planRequired(r) ? setNeeds(true) : setOn(r.on)), (e: Error) => setError(e.message)), [])
  const change = (next: boolean) => void share<{ on: boolean }>("agents", { on: next }).then((r) => (planRequired(r) ? setNeeds(true) : setOn(r.on)), (e: Error) => setError(e.message))
  return (
    <Row
      icon={<ShareIcon />}
      label={<>Agents can share{needs && <PlanChip plan="Pro" kind="share" />}</>}
      hint={error ?? "Let agents make review links and invite people"}
      tone={error ? "fail" : undefined}
      testid="sharing-agents"
      q="share review links invite"
    >
      {needs ? <SetSwitch checked={false} onChange={() => void upgrade("share")} label="Agents can share" testid="sharing-agents-switch" /> : on !== undefined && <SetSwitch checked={on} onChange={change} label="Agents can share" testid="sharing-agents-switch" />}
    </Row>
  )
}
