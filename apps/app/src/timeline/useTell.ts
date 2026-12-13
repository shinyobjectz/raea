// Telling an item's agent of a sitting's edits from a view (tell.ts), with the way out for an item whose agent is
// gone: a task on the workspace's own agent, in the item's project, as a message sent from the feed starts one.
import { useCallback } from "react"
import { primaryOf } from "@/chat/provider"
import { startTask } from "@/feed/tasks"
import type { Item } from "@/model/types"
import { useSettings } from "@/settings/store"
import { tellAgent } from "./tell"

export function useTell() {
  const { settings, setThread } = useSettings()
  return useCallback(
    (item: Item, text: string) =>
      tellAgent(item, text, (title, prompt) => {
        const { member, model } = primaryOf(settings.workspace, settings)
        // no AI picked (there is no default, chat/provider.ts): said where the edits were sent, and they stay here
        if (!member) throw new Error("No AI is picked to take these edits: pick one in Settings → Agents. The edits are kept here")
        startTask(settings.workspace, member, item.project, title, setThread, prompt, undefined, model)
      }),
    [settings, setThread],
  )
}
