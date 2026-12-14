// The API paths a module names, read from its source: every string or template literal that starts "/v1/" or "/auth/",
// with each ${…} a hole, and the method when it is a call's first argument (api(path, {method}), request(…)). The
// dashboard's gate (apps/dashboard/test/contract.test.ts) holds each against the contract; a path built some other way
// is the transport's to check as it is sent (apps/dashboard transport.js).
// A small tokenizer, not a parser: comments, strings, templates (nested), and regex literals told from division by the
// token before them, which is all a path needs.

/** a path a source names: its text with each ${…} as HOLE, its line, and its methods when a call's init says them
 *  (null: not a call's first argument, so any method) */
export type Named = { path: string; line: number; methods: string[] | null }
export const HOLE = "\u0000"

const PATH = /^\/(v1|auth)\//
/** the calls whose first argument is an API path: transport.js's api and request (their init says the method), and the
 *  dashboard's own small wrappers, each of one method */
const CALLS: Record<string, string | null> = { api: null, request: null, get: "GET", post: "POST", put: "PUT", del: "DELETE" }
// a "/" after one of these starts a regex literal, not a division
const BEFORE_REGEX = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^", "=>", "return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", ""])

type Tok = { k: "id" | "str" | "tpl" | "p"; v: string; line: number }

function tokens(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0, line = 1
  const last = () => out.at(-1)
  const prev = () => { const t = last(); return !t ? "" : t.k === "p" || t.k === "id" ? t.v : "x" }
  const nl = (s: string) => { for (const c of s) if (c === "\n") line++ }
  // a template from its opening ` (src[i]): its text with holes; the code in each hole is tokenized too
  const template = (): string => {
    const at = line
    let text = ""
    i++
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") { text += src.slice(i, i + 2); i += 2; continue }
      if (src[i] === "$" && src[i + 1] === "{") {
        i += 2
        let depth = 1
        const start = out.length
        while (i < src.length && depth > 0) {
          const c = src[i]
          if (c === "{") depth++
          if (c === "}") { depth--; if (depth === 0) break }
          step()
        }
        i++ // the hole's }
        out.splice(start) // a hole's own tokens aren't the module's calls (a nested path is read on its own below)
        text += HOLE
        continue
      }
      if (src[i] === "\n") line++
      text += src[i++]
    }
    i++
    void at
    return text
  }
  // one token (or a comment or space) from src[i]
  const step = () => {
    const c = src[i]
    if (c === "\n") { line++; i++; return }
    if (/\s/.test(c)) { i++; return }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; return }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); const end = e < 0 ? src.length : e + 2; nl(src.slice(i, end)); i = end; return }
    if (c === '"' || c === "'") {
      const at = line
      let j = i + 1, text = ""
      while (j < src.length && src[j] !== c && src[j] !== "\n") { if (src[j] === "\\") { text += src[j + 1]; j += 2; continue } text += src[j++] }
      i = j + 1
      out.push({ k: "str", v: text, line: at })
      return
    }
    if (c === "`") {
      const at = line
      const before = out.length
      const v = template()
      // the paths inside holes were dropped with the hole's tokens: read them again from the hole's own text
      out.length = before
      out.push({ k: "tpl", v, line: at })
      return
    }
    if (c === "/" && BEFORE_REGEX.has(prev())) {
      let j = i + 1, cls = false
      while (j < src.length && src[j] !== "\n") {
        if (src[j] === "\\") { j += 2; continue }
        if (src[j] === "[") cls = true
        else if (src[j] === "]") cls = false
        else if (src[j] === "/" && !cls) break
        j++
      }
      j++
      while (/[a-z]/i.test(src[j] ?? "")) j++
      i = j
      out.push({ k: "p", v: "regex", line })
      return
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 64))
    if (id) { out.push({ k: "id", v: id[0], line }); i += id[0].length; return }
    const num = /^\d[\w.]*/.exec(src.slice(i, i + 32))
    if (num) { out.push({ k: "id", v: "0", line }); i += num[0].length; return }
    const op = src.startsWith("=>", i) ? "=>" : c
    out.push({ k: "p", v: op, line })
    i += op.length
  }
  while (i < src.length) step()
  return out
}

/** every template's text, the ones inside holes too (a hole's own paths: `${on ? `/v1/a` : `/v1/b`}`) */
function holesOf(src: string): { v: string; line: number }[] {
  const found: { v: string; line: number }[] = []
  const re = /\$\{/g
  for (let m; (m = re.exec(src)); ) {
    // the hole's code, up to its matching brace; its own literals are read as a module's
    let depth = 1, j = m.index + 2
    while (j < src.length && depth > 0) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++ }
    const inner = src.slice(m.index + 2, j - 1)
    if (/["'`]\/(v1|auth)\//.test(inner)) {
      const line = src.slice(0, m.index).split("\n").length
      for (const t of tokens(inner)) if ((t.k === "str" || t.k === "tpl") && PATH.test(t.v)) found.push({ v: t.v, line: line + t.line - 1 })
    }
  }
  return found
}

/** the methods an init object names (its tokens from the {), or null when it names none it can read */
function methodsOf(toks: Tok[], at: number): string[] | null {
  if (toks[at]?.v !== "{") return ["GET"]
  let depth = 0
  for (let j = at; j < toks.length; j++) {
    const t = toks[j]
    if (t.k === "p" && (t.v === "{" || t.v === "(" || t.v === "[")) depth++
    if (t.k === "p" && (t.v === "}" || t.v === ")" || t.v === "]")) { depth--; if (depth === 0) return ["GET"] }
    if (depth === 1 && t.k === "id" && t.v === "method" && toks[j + 1]?.v === ":") {
      const ms: string[] = []
      for (let k = j + 2; k < toks.length; k++) {
        const u = toks[k]
        if (depth === 1 && u.k === "p" && (u.v === "," || u.v === "}")) break
        if (u.k === "str") ms.push(u.v.toUpperCase())
        else if (u.k === "id" && !["true", "false"].includes(u.v) && toks[k + 1]?.v !== "?" && ms.length === 0 && toks[k - 1]?.v === ":") return null
      }
      return ms.length ? ms : null
    }
    if (depth === 1 && t.k === "p" && t.v === "." && toks[j + 1]?.v === "." ) return null // ...spread: it may hold the method
  }
  return null
}

/** the API paths a source names */
export function scan(src: string): Named[] {
  const toks = tokens(src)
  const out: Named[] = []
  toks.forEach((t, j) => {
    if ((t.k !== "str" && t.k !== "tpl") || !PATH.test(t.v)) return
    const name = toks[j - 1]?.v === "(" && toks[j - 2]?.k === "id" && toks[j - 3]?.v !== "." ? toks[j - 2].v : ""
    const fixed = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined
    const methods = fixed ? [fixed] : fixed === undefined ? null : toks[j + 1]?.v === ")" ? ["GET"] : toks[j + 1]?.v === "," ? methodsOf(toks, j + 2) : null
    out.push({ path: t.v, line: t.line, methods })
  })
  for (const h of holesOf(src)) out.push({ path: h.v, line: h.line, methods: null })
  return out
}

/** whether a named path is one of the routes' (rows of [method, path, …]): its query and any hole glued to its end
 *  aside (`/v1/x${q ? `?q=…` : ""}`), each segment against the route's, a hole any text and a :name any segment; its
 *  methods, when it says them, each the route's */
export function listedPath(rows: readonly (readonly [string, string, ...unknown[]])[], n: Named): boolean {
  let p = n.path.replace(/\?[\s\S]*$/, "")
  while (p.endsWith(HOLE) && p.length > 1 && p.at(-2) !== "/" && p.at(-2) !== HOLE) p = p.slice(0, -1)
  while (p.endsWith(HOLE + HOLE)) p = p.slice(0, -1)
  const parts = p.split("/")
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const seg = parts.map((s) => new RegExp(`^${s.split(HOLE).map(esc).join(".*")}$`))
  const fits = (path: string) => {
    const want = path.split("/")
    return want.length === parts.length && want.every((w, i) => (w[0] === ":" ? parts[i] !== "" : seg[i].test(w)))
  }
  const methods = n.methods ?? null
  return (methods ?? [null]).every((m) => rows.some((r) => (m === null || r[0] === m) && fits(r[1])))
}
