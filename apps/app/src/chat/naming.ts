// A chat's name (Thread.title). A new chat is named from its first message by this rule, at once and on this computer:
// the ask without its preamble, cut to its first clause and a few words. A name the person gave (Thread.renamed) is
// never replaced. A small local model could write a better one from the first exchange; it would go through
// `nameFor` here, with this rule as what shows until it answers and when there is none.

/** openers that say nothing about the task: dropped from the front, as often as they repeat */
const PREAMBLE = /^(?:(?:hey|hi|hello|ok|okay|so|also|and|then|now|well|please|pls|kindly|quick(?:ly)?|small note(?: to)?|note)\b[\s,:;.!-]*|(?:can|could|would|will) (?:you|we|u)\b(?: please)?[\s,]*|(?:i|we) (?:want|need|would like|wanna|'d like)(?: you)? to\b[\s,]*|(?:let'?s|lets)\b[\s,]*|(?:make sure|be sure)(?: that| to)?\b[\s,]*|(?:i (?:think|notice|noticed|see|saw)(?: that)?|it (?:seems|looks) like)\b[\s,]*|(?:we|you) (?:should|have to|need to|must)(?: also)?\b[\s,]*|(?:help me(?: to)?|go ahead and|try to)\b[\s,]*)+/i

const MAX_WORDS = 8
const MAX_CHARS = 52

/** A short name for a chat that starts with `text`. */
export function nameFor(text: string): string {
  let t = text.replace(/```[\s\S]*?```/g, " ").replace(/\[[^\]]*\]\([^)]*\)/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim()
  for (let i = 0; i < 4; i++) {
    const next = t.replace(PREAMBLE, "")
    if (next === t || !next) break
    t = next
  }
  // its first clause: up to the first full stop, question mark, line of dashes or " so that"/" because"
  const clause = t.split(/(?<=[^.\d])[.?!](?:\s|$)|\s[-–—]\s|;\s|,\s(?:and|but|so|because|then)\b|\s(?:so that|because|since|which means)\s/i)[0].trim()
  const words = (clause || t).split(" ")
  let out = ""
  for (const w of words.slice(0, MAX_WORDS)) {
    if (out && (out + " " + w).length > MAX_CHARS) break
    out = out ? `${out} ${w}` : w
  }
  out = out.replace(/[\s,:;.!?-]+$/, "").slice(0, MAX_CHARS)
  // cut mid-thought: no trailing joining word
  out = out.replace(/\s(?:and|or|the|a|an|to|of|for|with|in|on|at|that|so|is|are|be)$/i, "")
  if (!out) return "New chat"
  return out[0].toUpperCase() + out.slice(1)
}
