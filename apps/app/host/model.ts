// The raea app's own model calls: a note read as its move and answered (notes.ts), the taste loop (taste.ts) and a
// version revised from its critique (make.ts, revise-play.ts, write.ts). Each is a typed zoo prompt function
// (zoo/fns/<id>/, zoo/README.md "Prompt functions") on a Claude model, asked on OpenRouter with the person's own key
// from Your AI (keys.ts). Without that key the feature is off and says so: no other provider stands in.
import { execFile } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { call, type CallOptions, type Called, type Fn } from "../../../zoo/providers/fns.ts"
import { parseBrief } from "../src/brief/format.ts"
import { briefSpec, specModule } from "../src/brief/spec.ts"
import { keys as aiKeys, type Keys } from "./keys.ts"

/** A model call the person has no key for: a plain answer the page shows, not a fault (409, so no bug report). */
export class NoModelKey extends Error {
  readonly status = 409
}

/** One zoo function asked on the person's OpenRouter key, its cost logged with antsy. `what` names the feature in the
 *  answer when there's no key ("Reading a note"). */
export async function ask<I, O>(fn: Fn<I, O>, input: I, o: CallOptions<O> & { what: string; keys?: Keys }): Promise<Called<O>> {
  const key = await (o.keys ?? aiKeys()).get("openrouter")
  if (!key) throw new NoModelKey(`${o.what} is off: raea asks a Claude model for it on your OpenRouter key, and none is set. Add one in Settings › Your AI.`)
  const out = await call(fn, input, { ...o, key, title: o.title ?? `raea app ${fn.id}` })
  if (out.usd) run("antsy", ["spend", String(out.usd), `app ${fn.id} (${out.model})`]).catch(() => {})
  return out
}

export const run = (cmd: string, args: string[]) =>
  new Promise<string>((ok, fail) => execFile(cmd, args, { maxBuffer: 4 << 20 }, (err, out, errOut) => (err ? fail(new Error(errOut || String(err))) : ok(out))))

/** `raea context` for a brief as it stands: the page's text written to a scratch folder as brief.ts, the module raea
 *  reads (raea docs/projects.feature PJ0; the feed keeps brief.ts itself at PJ3) */
export function context(project: string, brief: string): Promise<string> {
  const dir = mkdtempSync(path.join(tmpdir(), `raea-context-${project.replace(/[^\w-]/g, "")}-`))
  writeFileSync(path.join(dir, "brief.ts"), specModule("brief", briefSpec(parseBrief(brief))))
  return run(process.env.RAEA_BIN ?? "raea", ["context", dir])
}
