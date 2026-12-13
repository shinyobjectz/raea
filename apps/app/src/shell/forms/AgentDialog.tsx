// New agent: the agent editor (src/agent/AgentEditor.tsx) opened empty. Kept as its own name for the places that make
// one (Settings → Agents, Plugins, a brief naming an agent that isn't connected yet). It belongs to the workspace, not a
// project (docs/organize.md): projects call it, and each call opens its session in that project's folder. Made from a
// project, it's called there at once.
import { AgentEditor } from "@/agent/AgentEditor"
import type { Agent } from "@/model/types"

export function AgentDialog({
  workspace,
  callIn,
  open,
  onOpenChange,
  onMade,
  initial,
  harness,
}: {
  workspace: string
  /** the project it was made from, which calls it at once */
  callIn?: string
  open: boolean
  onOpenChange: (o: boolean) => void
  onMade: (a: Agent) => void
  /** a brief names an agent that isn't connected yet: start from its name and role */
  initial?: { name: string; role: string }
  /** what runs it to start from (Plugins' "Add another"): a LAUNCH_PRESETS id or "custom" */
  harness?: string
}) {
  return <AgentEditor workspace={workspace} open={open} onOpenChange={onOpenChange} onSaved={onMade} callIn={callIn} initial={initial} harness={harness} />
}
