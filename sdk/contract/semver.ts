// The contract's version against its routes (the plan: adding a route is a minor version, removing or changing one a
// major): sdk/contract/src/api.ts here and at the base commit, each route by its line, what that line names expanded
// (its builder, json<…>() and the like, and the types it reads), and package.json's version at each.
//   bun sdk/contract/semver.ts [--base REV]   fails when a route was removed or changed and the major version didn't rise
// The base is REV, else where this branch left origin/main (on main itself, its last commit's parent), as the census's.
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"

const API = "sdk/contract/src/api.ts"
const PACKAGE = "sdk/contract/package.json"

/** each route of an api.ts's text: its key ("METHOD /path") and what it says, with every name it reads spelled out */
export function signatures(text: string): Map<string, string> {
  const lines = text.split("\n")
  // what a route's line can name: the file's types and builders, each declared on one line
  const decl = new Map<string, string>()
  for (const l of lines) {
    const m = /^(?:export )?(?:type|const) (\w+)\b/.exec(l)
    if (m && !l.includes("satisfies") && m[1] !== "API") decl.set(m[1], l.trim())
  }
  const expand = (s: string, seen = new Set<string>()): string[] =>
    [...new Set(s.match(/\b[A-Za-z_]\w*\b/g) ?? [])].filter((n) => decl.has(n) && !seen.has(n)).flatMap((n) => (seen.add(n), [decl.get(n)!, ...expand(decl.get(n)!, seen)]))
  const out = new Map<string, string>()
  let group = ""
  for (const l of lines) {
    const g = /^  ([\w-]+): \{$/.exec(l)
    if (g) group = g[1]
    const r = /^    "([A-Z]+ \/[^"]*)": (.*),$/.exec(l)
    // a :name's name is the contract's own word for it, not the route's: /v1/x/:a and /v1/x/:b are one route
    if (r) out.set(r[1].replace(/:\w+/g, ":"), [group, r[2], ...expand(r[2]).sort()].join("\n"))
  }
  return out
}

export type Verdict = { removed: string[]; changed: string[]; added: string[]; problems: string[] }

/** the routes removed, changed and added from one api.ts to another, and what's wrong with the version for them */
export function compare(was: { text: string; version: string }, now: { text: string; version: string }): Verdict {
  const a = signatures(was.text), b = signatures(now.text)
  const removed = [...a.keys()].filter((k) => !b.has(k))
  const changed = [...a.keys()].filter((k) => b.has(k) && a.get(k) !== b.get(k))
  const added = [...b.keys()].filter((k) => !a.has(k))
  const v = (s: string) => s.split(".").map(Number)
  const [w, n] = [v(was.version), v(now.version)]
  const rose = (i: number) => n[i] > w[i] && n.slice(0, i).every((x, j) => x === w[j])
  const problems: string[] = []
  if (n.some(Number.isNaN) || n.length !== 3) problems.push(`${PACKAGE}'s version ${now.version} isn't MAJOR.MINOR.PATCH`)
  else if (removed.length + changed.length && !(n[0] > w[0])) problems.push(`${removed.length} removed and ${changed.length} changed routes need a major version: ${was.version} -> ${w[0] + 1}.0.0 in ${PACKAGE}`)
  else if (n.join(".") !== w.join(".") && !rose(0) && !rose(1) && !rose(2)) problems.push(`${PACKAGE}'s version went from ${was.version} to ${now.version}: it only rises`)
  return { removed, changed, added, problems }
}

if (import.meta.main) {
  const git = (...a: string[]) => { const r = spawnSync("git", a, { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null }
  const rev = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : null
  let base = git("merge-base", rev ?? "origin/main", "HEAD")
  if (base && !rev && base === git("rev-parse", "HEAD")) base = git("rev-parse", "HEAD^")
  if (!base) { console.error(`contract semver: no base to compare with (${rev ?? "origin/main"} isn't here: git fetch origin)`); process.exit(1) }
  const wasText = git("show", `${base}:${API}`)
  if (wasText === null) { console.log(`contract semver: ${base.slice(0, 10)} has no ${API}, nothing to compare`); process.exit(0) }
  const version = (t: string) => (JSON.parse(t) as { version: string }).version
  const v = compare({ text: wasText, version: version(git("show", `${base}:${PACKAGE}`) ?? "{}") }, { text: readFileSync(API, "utf8"), version: version(readFileSync(PACKAGE, "utf8")) })
  console.log(`contract semver: against ${base.slice(0, 10)}, ${v.removed.length} routes removed, ${v.changed.length} changed, ${v.added.length} added`)
  for (const [what, keys] of [["removed", v.removed], ["changed", v.changed]] as const) if (keys.length) { console.log(`${what}:`); for (const k of keys) console.log(`  ${k}`) }
  for (const p of v.problems) console.log(`FAIL contract semver: ${p}`)
  process.exit(v.problems.length ? 1 : 0)
}
