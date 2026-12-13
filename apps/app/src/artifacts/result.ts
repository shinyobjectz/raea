import type { Item } from "@/model/types"

/** The turn an agent gets when its artifact sends a result: which artifact, and what the person answered. */
export function resultPrompt(item: Pick<Item, "id" | "title">, result: string): string {
  return `The person answered your artifact "${item.title}" (item ${item.id}):\n${result}\n\nCarry on with that answer.`
}
