// The zoo's functions over their eval sets (the raea app's, and raea cloud's) (zoo/fns/<id>/evals.jsonl; zoo/README.md "Prompt functions"): each
// row's input asked of the function (a {"$file": path} value read from the repo), with what it looks at (attach), its
// answer held to the row's expect.
// Offline, on the environment's OpenRouter key (never the app's); each call's cost goes to antsy spend.
//
//   node apps/app/host/evals/fns.ts note.classify [--split val] [--limit 3]
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ALL, gameReviseFn, noteAnswerFn, noteClassifyFn, pieceReviseFn, researchBriefFn, tasteProposeFn } from "../../../../zoo/fns.ts"
import { call, type Fn } from "../../../../zoo/providers/fns.ts"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
export const APP_FNS: readonly Fn<Record<string, unknown>, unknown>[] = [noteClassifyFn, noteAnswerFn, tasteProposeFn, pieceReviseFn, gameReviseFn, researchBriefFn]
export type Row = { id: string; split: "train" | "val" | "test"; input: Record<string, unknown>; expect: Record<string, unknown>; /** what the model looks at beside the text: call's attach, OpenRouter content parts */ attach?: Record<string, unknown>[] }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)

/** A function's eval rows, each input's {"$file": path} read from the repo. */
export function rows(id: string): Row[] {
  const file = (v: unknown) => (isObj(v) && typeof v.$file === "string" ? readFileSync(path.join(ROOT, v.$file), "utf8") : v)
  return readFileSync(path.join(ROOT, "zoo/fns", id, "evals.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row)
    .map((r) => ({ ...r, input: Object.fromEntries(Object.entries(r.input).map(([k, v]) => [k, file(v)])) }))
}

/** Where an answer misses a row's expect: a value is equal; {"$re"} matches; {"$lt"} or {"$gt"} bounds a number;
 *  {"$absent": true} is a field left out; an object's fields each hold; an array holds each expected element somewhere. */
export function misses(want: unknown, got: unknown, at = "$"): string[] {
  if (isObj(want) && "$absent" in want) return got === undefined ? [] : [`${at}: ${JSON.stringify(got)}, not left out`]
  if (Array.isArray(want)) return !Array.isArray(got) ? [`${at}: expected an array`] : want.flatMap((w) => (got.some((g) => !misses(w, g).length) ? [] : [`${at}: nothing like ${JSON.stringify(w)}`]))
  if (!isObj(want)) return want === got ? [] : [`${at}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`]
  if ("$re" in want) return typeof got === "string" && new RegExp(String(want.$re)).test(got) ? [] : [`${at}: doesn't match /${want.$re}/`]
  if ("$lt" in want) return typeof got === "number" && got < Number(want.$lt) ? [] : [`${at}: ${got} isn't under ${want.$lt}`]
  if ("$gt" in want) return typeof got === "number" && got > Number(want.$gt) ? [] : [`${at}: ${got} isn't over ${want.$gt}`]
  return !isObj(got) ? [`${at}: expected an object`] : Object.entries(want).flatMap(([k, w]) => misses(w, got[k], `${at}.${k}`))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [id, ...rest] = process.argv.slice(2)
  const flag = (name: string) => rest[rest.indexOf(`--${name}`) + 1]
  const fn = (ALL as readonly Fn<Record<string, unknown>, unknown>[]).find((f) => f.id === id)
  if (!fn) throw new Error(`evals/fns: ${id} isn't one of ${ALL.map((f) => f.id).join(", ")}`)
  const todo = rows(fn.id).filter((r) => !rest.includes("--split") || r.split === flag("split")).slice(0, rest.includes("--limit") ? Number(flag("limit")) : undefined)
  let held = 0
  for (const r of todo) {
    const got = await call(fn, r.input, { title: "raea app evals", ...(r.attach ? { attach: r.attach } : {}) }).catch((e: Error) => ({ error: e.message, out: undefined, usd: 0 }))
    if (got.usd) execFileSync("antsy", ["spend", String(got.usd), `raea app evals ${fn.id} (${fn.model})`])
    const missed = "error" in got ? [got.error] : misses(r.expect, got.out)
    held += missed.length ? 0 : 1
    console.log(`${missed.length ? "MISS" : "HOLD"} ${fn.id} ${r.split} ${r.id}${missed.length ? `: ${missed.join("; ")}` : ""}`)
  }
  console.log(`${fn.version}: ${held} of ${todo.length} held`)
}
