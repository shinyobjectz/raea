// The looking packs (11-29, Shane on Dutch: "the agent clearly didnt see it. we should be encouraging the agent to look
// at video clips"; "a way of prompting the agent to go above and beyond by adding little surprises").
//   seen      a video made here has been looked at since its last render: `raea goal seen FILE` makes its contact
//             sheet and shows it, and `raea goal seen FILE "what I see and would change"` says what was seen. Both
//             are tied to the file as it is now (its time and size): a render after it needs a new look. A video's
//             design is judged apart, on its frames at full size (`--look "..."`): a sheet's tiles show what
//             happens, never whether the type, captions and cards look good (12-01, Shane on Dutch).
//   surprise  (off unless the brief turns it on) the look names the cut's one earned surprise with its moment in
//             seconds: `raea goal seen FILE "..." --surprise "12.5 s: the dog barks on the punchline"`.
import { spawnSync } from "node:child_process"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { RAEA, stem } from "../media.ts"
import { bookkeeping } from "./naming.ts"

/** the least a look says: what's in it and what would change, not "looks good" */
export const SEEN_LEAST = 80
const MOMENT = /\b\d+(\.\d+)?\s*s\b/

/** a look that says nothing of the design at full size (a sheet's tiles can't show it) */
export const unjudged = (s: { look?: string }) => (s.look?.trim().length ?? 0) < SEEN_LEAST

const looked = (f: FileFacts) => f.made && f.kind === "video" && !bookkeeping(f.path)

export const seenPack = check<FileFacts>({ id: "seen", text: "its contact sheet and its frames at full size looked at since its last render, and what was seen, how it looks and what would change said", over: "file", at: ["publish", "done"], needs: "sheet" }, async (f) => {
  if (!looked(f)) return
  const s = f.seen()
  const name = path.basename(f.path)
  if (!s) return found({ says: `${name} hasn't been looked at since its last render`, fix: `raea goal seen ${f.path}, look at every frame of the sheet, then raea goal seen ${f.path} "what you see and would change"` })
  if (s.seen.trim().length < SEEN_LEAST) found({ says: `what was seen of ${name} is ${s.seen.trim().length} characters: say what's in it, frame by frame, and what you'd change (${SEEN_LEAST} at least)`, fix: `raea goal seen ${f.path} "..."` })
  if (unjudged(s)) found({ says: `${name}'s design isn't judged at full size: its type, captions, cards and end, beside a reference ad's frame (${SEEN_LEAST} characters at least)`, fix: `raea goal seen ${f.path}, open each full-size frame beside a reference's, then raea goal seen ${f.path} "..." --look "how it looks beside the reference and what you changed"` })
})

export const surprisePack = check<FileFacts>({ id: "surprise", text: "one earned surprise, named with its moment in seconds", over: "file", at: ["publish", "done"] }, async (f) => {
  if (!looked(f)) return
  const s = f.seen()
  if (!s) return
  if (!s.surprise?.trim() || !MOMENT.test(s.surprise)) found({ says: `${path.basename(f.path)}'s surprise isn't named with its moment ("12.5 s: the dog barks on the punchline")`, fix: `raea goal seen ${f.path} "..." --surprise "SECONDS s: what it is"` })
})

/** what the second opinion is asked of a whole cut, picture and sound (`raea ask`, clef-omni) */
export const SECOND = [
  "Do the on-screen graphics (captions, cards, badges, the end card) look designed for this brand, at the level of a professionally produced social ad, rather than plain boxes of text?",
  "Is every word that matters large, sharp against what is behind it, and on long enough to read?",
  "Is the voice clear over everything else, with music and effects marking moments rather than filling space?",
  "In the first two seconds, is there a picture, a word or a sound that would make this audience stop?",
  "Is the frame free of clutter throughout: never more than two separate text boxes at once, and no text over a person?",
]
type Opinion = { says?: string; value?: number }

/** a second opinion on a cut, from clef watching and hearing all of it (12-01, Shane: "the agent itself should be
 *  watching and revising itself always and use clef omni as a secondary opinion or catch all"): each question's grade,
 *  lowest first, kept beside the file (FILE.second.json) for the file as it is now. It's an opinion, never the look:
 *  on 12-01 it graded Dutch's plain boxes "strong". Null where it couldn't be asked. */
export function second(file: string, ask = askSecond): string | null {
  const [st, kept] = [statSync(file), `${stem(file)}.second.json`]
  const stamp = `${Math.round(st.mtimeMs)} ${st.size}`
  try {
    const k = JSON.parse(readFileSync(kept, "utf8")) as { render: string; says: string }
    if (k.render === stamp) return k.says
  } catch {}
  const got = ask(file)
  if (got.length !== SECOND.length) return null
  const says = got.map((o, i) => ({ q: SECOND[i], says: o.says ?? "no answer", value: o.value ?? 0 })).sort((a, b) => a.value - b.value).map((o) => `  ${o.says}: ${o.q}`).join("\n")
  writeFileSync(kept, `${JSON.stringify({ render: stamp, says }, null, 1)}\n`)
  return says
}
function askSecond(file: string): Opinion[] {
  const r = spawnSync(RAEA, ["ask", file, ...SECOND, "--grade", "--json", "--brief", "none"], { cwd: path.dirname(file), encoding: "utf8", maxBuffer: 1 << 26 })
  return String(r.stdout ?? "").split("\n").flatMap((l) => { try { const o = JSON.parse(l); return o.answer ? [o as Opinion] : [] } catch { return [] } })
}
