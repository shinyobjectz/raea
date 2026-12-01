// The looking packs (11-29, Shane on Dutch: "the agent clearly didnt see it. we should be encouraging the agent to look
// at video clips"; "a way of prompting the agent to go above and beyond by adding little surprises").
//   seen      a video made here has been looked at since its last render: `raea goal seen FILE` makes its contact
//             sheet and shows it, and `raea goal seen FILE "what I see and would change"` says what was seen. Both
//             are tied to the file as it is now (its time and size): a render after it needs a new look.
//   surprise  (off unless the brief turns it on) the look names the cut's one earned surprise with its moment in
//             seconds: `raea goal seen FILE "..." --surprise "12.5 s: the dog barks on the punchline"`.
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { bookkeeping } from "./naming.ts"

/** the least a look says: what's in it and what would change, not "looks good" */
export const SEEN_LEAST = 80
const MOMENT = /\b\d+(\.\d+)?\s*s\b/

const looked = (f: FileFacts) => f.made && f.kind === "video" && !bookkeeping(f.path)

export const seenPack = check<FileFacts>({ id: "seen", text: "its contact sheet looked at since its last render, and what was seen and would change said", over: "file", at: ["publish", "done"], needs: "sheet" }, async (f) => {
  if (!looked(f)) return
  const s = f.seen()
  const name = path.basename(f.path)
  if (!s) return found({ says: `${name} hasn't been looked at since its last render`, fix: `raea goal seen ${f.path}, look at every frame of the sheet, then raea goal seen ${f.path} "what you see and would change"` })
  if (s.seen.trim().length < SEEN_LEAST) found({ says: `what was seen of ${name} is ${s.seen.trim().length} characters: say what's in it, frame by frame, and what you'd change (${SEEN_LEAST} at least)`, fix: `raea goal seen ${f.path} "..."` })
})

export const surprisePack = check<FileFacts>({ id: "surprise", text: "one earned surprise, named with its moment in seconds", over: "file", at: ["publish", "done"] }, async (f) => {
  if (!looked(f)) return
  const s = f.seen()
  if (!s) return
  if (!s.surprise?.trim() || !MOMENT.test(s.surprise)) found({ says: `${path.basename(f.path)}'s surprise isn't named with its moment ("12.5 s: the dog barks on the punchline")`, fix: `raea goal seen ${f.path} "..." --surprise "SECONDS s: what it is"` })
})
