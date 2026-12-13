// The fingerprint verbs a shell command ran, which the host counts (host/fingerprint-uses.ts). Pure.

/** A command with its quoted strings blanked, except a `sh -c "…"`'s, so a grep for "raea fingerprint score" or an
 *  antsy run's --for "…" isn't read as a run of it. */
const unquoted = (cmd: string) => cmd.replace(/(?<!-c\s)(["'])(?:(?!\1)[^\\]|\\.)*\1/g, (q) => " ".repeat(q.length))

const VALUED = /^(--was|--sheet|--profile|--as|-o|--out|--project|--axis|--at|--words|--box|--fp)$/

/** The fingerprint verbs a shell command ran (through cd, &&, antsy run … --, a loop), each with the file after it
 *  when it names one; a verb's --help is reading its usage, not running it. */
export function fingerprintVerbs(cmd: string): { verb: string; file?: string }[] {
  const bare = unquoted(cmd)
  return [...bare.matchAll(/\braea fingerprint ([a-z][\w-]*)((?:[ \t]+[^\s|;&]*)*)/g)].flatMap((m): { verb: string; file?: string }[] => {
    // the words after the verb, as the command wrote them (quoted file names too)
    const rest = cmd.slice(m.index! + m[0].length - m[2].length, m.index! + m[0].length)
    const words = (rest.match(/"[^"]*"|'[^']*'|[^\s|;&]+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ""))
    if (words.some((w) => w === "--help" || w === "-h")) return []
    // the piece itself: not a flag, nor a flag's value (--was the cut before, --sheet where the boxes go)
    const file = words.find((w, i) => !w.startsWith("-") && !w.startsWith("$") && !VALUED.test(words[i - 1] ?? "") && /\.[a-z0-9]{2,4}$/i.test(w))
    return [{ verb: m[1], ...(file ? { file } : {}) }]
  })
}
