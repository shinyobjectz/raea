// Who a sitting's edits are told to (docs/timeline.feature TL9b).
import { toPoster } from "@/agent/notes"
import { continueTask } from "@/feed/tasks"
import { world } from "@/model/data"
import type { Item } from "@/model/types"

/** The edits' message to whoever made the item: its poster's inbox when it came from outside raea, else its agent's
 *  session (opened for it when none is). An item whose agent is gone (its connection no longer there) goes to
 *  `start`, which opens a task for it on the workspace's own agent; with none given it throws, and the edits stay. */
export async function tellAgent(item: Item, text: string, start?: (title: string, prompt: string) => void): Promise<void> {
  if (item.by?.inbox) return void (await toPoster(item, text))
  const conn = world.connections.find((c) => c.id === item.connection)
  const agent = conn && world.agents.find((a) => a.id === conn.agent)
  const title = `Timeline edits on ${item.title}`
  if (conn && agent) return continueTask(conn.id, item.project, title, agent.name, text, `tl-${Date.now()}`)
  if (start) return start(title, text)
  throw new Error("This film has no agent to tell: the edits are kept here")
}
