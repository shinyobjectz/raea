// What a chat holds of what its tools took and gave (11-16: one chat's kept file was 257 MB, 255 screenshots of about
// half a megabyte each in its tool results, which the chat never draws, and all of it was read into the window each
// time the chat opened). A picture's or a file's data is left out, with its size kept as `omitted`; a tool's text
// past LONG characters is cut, saying how much more there was. The kept file on this computer still has all of it
// (host/sessions.ts): the page lightens an update once it is saved there, and the host lightens what it reads back.
import { osWords } from "../lib/machine.ts"

/** The most of one string of a tool's input, output or content that a chat holds. */
export const LONG = 16_000

/** Makes a tool call's update light, in place: how many characters it let go (0 when there was nothing to). Only a
 *  tool call's input, output, content and _meta are touched; what the person and the agent said stays whole. */
export function lighten(u: unknown): number {
  if (!u || typeof u !== "object") return 0
  const o = u as Record<string, unknown>
  if (o.sessionUpdate !== "tool_call" && o.sessionUpdate !== "tool_call_update") return 0
  let gone = 0
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") {
      if (v.length <= LONG) return v
      gone += v.length - LONG
      return osWords(`${v.slice(0, LONG)}\n… (${(v.length - LONG).toLocaleString("en-US")} more characters, kept on this Mac)`)
    }
    if (!v || typeof v !== "object" || depth > 12) return v
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) v[i] = walk(v[i], depth + 1)
      return v
    }
    const r = v as Record<string, unknown>
    // a picture or a sound a tool gave (ACP's image and audio blocks), a file's bytes (a resource's blob), or a file
    // Claude read, as its own response has it (_meta.claudeCode.toolResponse.file.base64): base64
    for (const k of ["data", "blob", "base64"] as const) {
      const s = r[k]
      if (typeof s !== "string" || !s || (k === "data" && r.type !== "image" && r.type !== "audio")) continue
      r.omitted = (typeof r.omitted === "number" ? r.omitted : 0) + s.length
      r[k] = ""
      gone += s.length
    }
    for (const k of Object.keys(r)) r[k] = walk(r[k], depth + 1)
    return r
  }
  // and what the agent's adapter says beside it: Claude's carries each tool's whole response (every file it read, every
  // picture), which nothing in raea reads
  for (const k of ["rawInput", "rawOutput", "content", "_meta"]) if (k in o) o[k] = walk(o[k], 0)
  return gone
}
