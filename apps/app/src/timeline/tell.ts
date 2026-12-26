// Who a sitting's edits are told to (docs/timeline.feature TL9b).
import { toPoster } from "@/agent/notes"
import { askAgent } from "@/chat/ask"
import type { Item } from "@/model/types"

/** The edits' message to whoever made the item: its poster's inbox while its session is open, else a new chat with the
 *  edits in its box. */
export async function tellAgent(item: Item, text: string): Promise<void> {
  if (item.by?.inbox && !item.by.gone) return void (await toPoster(item, text))
  askAgent(text)
}
