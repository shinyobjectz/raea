// The sidebar's search (Projects and Chats): what was typed read as words and a few plain filters, and each thing
// scored by where the words land. Every word must be found somewhere in the thing; a word found whole or at a word's
// start counts for more than one found inside a word or only as its letters in order ("lnch" finds "launch").
//
//   in:launch         only in the project whose name the word finds        agent:kimi  or  @kimi   only that agent's
//   is:archived       archived ones (searching Chats looks in them anyway) is:working             an agent at work now
//   today  yesterday  week                                                  when it was last written to

export interface Query {
  words: string[]
  in?: string
  agent?: string
  archived?: boolean
  working?: boolean
  /** written to since this many days ago began (0 today, 1 yesterday only, 7 this week) */
  days?: 0 | 1 | 7
}

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")

export function parse(text: string): Query {
  const q: Query = { words: [] }
  for (const raw of text.trim().split(/\s+/).filter(Boolean)) {
    const w = fold(raw)
    const filter = /^(in|agent|is):(.*)$/.exec(w)
    if (filter && filter[1] === "in" && filter[2]) q.in = filter[2]
    else if (filter && filter[1] === "agent" && filter[2]) q.agent = filter[2]
    else if (w.length > 1 && w.startsWith("@")) q.agent = w.slice(1)
    else if (w === "is:archived") q.archived = true
    else if (w === "is:working") q.working = true
    else if (w === "today") q.days = 0
    else if (w === "yesterday") q.days = 1
    else if (w === "week") q.days = 7
    // a filter still being typed ("in:", "is:w") narrows nothing yet and isn't a word to find
    else if (!filter && w !== "@") q.words.push(w)
  }
  return q
}

export const empty = (q: Query) => !q.words.length && !q.in && !q.agent && !q.archived && !q.working && q.days === undefined

/** Where `word` is in `text` (both folded): [start, end) and how good the find is, or null. */
function locate(text: string, word: string): { at: [number, number][]; score: number } | null {
  let from = 0
  let best: { at: [number, number][]; score: number } | null = null
  for (;;) {
    const i = text.indexOf(word, from)
    if (i < 0) break
    const start = i === 0 || /[^a-z0-9]/.test(text[i - 1])
    const whole = start && (i + word.length === text.length || /[^a-z0-9]/.test(text[i + word.length]))
    const score = whole ? 1 : start ? 0.85 : 0.55
    if (!best || score > best.score) best = { at: [[i, i + word.length]], score }
    if (whole) break
    from = i + 1
  }
  if (best || word.length < 3) return best
  // its letters in order, starting at a word's start and never more than two letters apart
  for (let s = 0; s < text.length; s++) {
    if (text[s] !== word[0] || (s > 0 && /[a-z0-9]/.test(text[s - 1]))) continue
    const at: [number, number][] = [[s, s + 1]]
    let p = s
    let ok = true
    for (let k = 1; k < word.length; k++) {
      const n = text.indexOf(word[k], p + 1)
      if (n < 0 || n - p > 3) {
        ok = false
        break
      }
      if (at[at.length - 1][1] === n) at[at.length - 1][1] = n + 1
      else at.push([n, n + 1])
      p = n
    }
    if (ok) return { at, score: 0.3 }
  }
  return null
}

export interface Field {
  /** what the field is, said beside a find that isn't in the name ("chat", "card") */
  as?: string
  text: string
  weight: number
}

export interface Found {
  score: number
  /** the first field's (the name's) letters that were found, for marking them */
  marks: [number, number][]
  /** the find that wasn't in the name, when one was needed: its field and text */
  also?: { as: string; text: string; marks: [number, number][] }
}

/** How well `fields` answer the words: null when a word is found in none of them. The first field is the name. */
export function find(words: string[], fields: Field[]): Found | null {
  const folded = fields.map((f) => fold(f.text))
  let score = 0
  const marks: [number, number][] = []
  let also: Found["also"]
  for (const w of words) {
    let best: { f: number; at: [number, number][]; score: number } | null = null
    for (let f = 0; f < fields.length; f++) {
      const hit = locate(folded[f], w)
      if (hit && (!best || hit.score * fields[f].weight > best.score)) best = { f, at: hit.at, score: hit.score * fields[f].weight }
    }
    if (!best) return null
    score += best.score
    if (best.f === 0) marks.push(...best.at)
    else if (!also || also.text === fields[best.f].text) also = { as: fields[best.f].as ?? "", text: fields[best.f].text, marks: [...(also?.marks ?? []), ...best.at] }
  }
  marks.sort((a, b) => a[0] - b[0])
  return { score, marks, ...(also ? { also } : {}) }
}

/** `text` cut at the marks: [piece, found?] in order, for drawing the found letters stronger. */
export function pieces(text: string, marks: [number, number][]): [string, boolean][] {
  const out: [string, boolean][] = []
  let at = 0
  for (const [a, b] of [...marks].sort((x, y) => x[0] - y[0])) {
    if (a < at || b > text.length) continue
    if (a > at) out.push([text.slice(at, a), false])
    out.push([text.slice(a, b), true])
    at = b
  }
  if (at < text.length) out.push([text.slice(at), false])
  return out
}

/** Whether `iso` is within the query's days: today, yesterday only, or the last seven days. */
export function within(iso: string, days: Query["days"], now = new Date()): boolean {
  if (days === undefined) return true
  const t = new Date(iso)
  if (Number.isNaN(+t)) return false
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (days === 0) return +t >= midnight
  if (days === 1) return +t >= midnight - 86_400_000 && +t < midnight
  return +t >= midnight - 6 * 86_400_000
}
