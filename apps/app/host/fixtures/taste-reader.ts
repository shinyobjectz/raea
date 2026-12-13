// A rules file's default export as `raea spec FILE --as taste` evaluates it, for tests that don't run raea: the
// import line dropped, the app's own `about` export cut off (raea never evaluates it), and the default export returned.
import { readFileSync } from "node:fs"
import type { Reader } from "../rules.ts"
import type { TasteSpec } from "../taste.ts"

export function evalSpec(src: string): TasteSpec {
  const body = src
    .replace(/^import[^\n]*\n/m, "")
    .replace(/\n*(?:\/\/[^\n]*\n)*export const about[\s\S]*$/, "")
    .replace("export default ", "return ")
  return new Function("taste", body)((x: unknown) => x) as TasteSpec
}

export const stubReader: Reader = async (file) => evalSpec(readFileSync(file, "utf8"))
