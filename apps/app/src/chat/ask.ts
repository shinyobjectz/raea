// The one way raea.app hands an agent something to do: a new chat in the open workspace with the words in its box, to
// read and send (the dashboard's chats.js, #/chats/new?ask=). Nothing says it was sent until the person sends it.
import { say } from "../../../../zoo/prompts.ts"

export function askAgent(words: string) {
  location.hash = `#/chats/new?ask=${encodeURIComponent(words)}`
}

/** A note on a project's file: the person's words, and where what's made of them goes. */
export const taskPrompt = (words: string, projectName: string) => `${words}\n\n(${say("app.session.task", { project: projectName })})`

/** Why a round of notes goes to a new chat: the item's poster, outside raea, is no longer open. */
export const handedOver = (by: string, source?: string) => [say("app.session.poster_gone", { by }), ...(source ? [say("app.session.source", { source })] : [])].join(" ")
