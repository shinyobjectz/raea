// The feed's bug_report tool (src/acp/protocol.ts): an agent in the app tells raea about a bug it found in raea itself,
// as `raea bug` does from a shell (Shane 11-16: "a way for the agent to safely submit bug reports to our server"). The
// host runs `raea bug`, so the report is scrubbed and sent the one way (its words alone, with any path, email or key
// taken out first; five a day from one machine). Answered by the host, page or no page (acp/hub.ts).
import { execFile } from "node:child_process"
import { RAEA } from "./media.ts"

export const BUG_TOOL = "bug_report"

type Run = (args: string[]) => Promise<string>

// a raea from before `raea bug` (0.1.5 and older) answers an unknown verb with its whole usage, `raea render` first
const OLD = /^REFUSED\s+raea render /m
export const TOO_OLD = "This raea has no `raea bug` yet: it comes with raea's next update. Until then github.com/shinyobjectz/raea/issues takes the report."

const runRaea: Run = (args) =>
  new Promise((ok, fail) =>
    execFile(RAEA(), args, { maxBuffer: 1 << 20, timeout: 60_000 }, (err, out, errOut) => (err ? fail(new Error(OLD.test(String(errOut) + String(out)) ? TOO_OLD : String(errOut).trim().split("\n").slice(-3).join(" ") || err.message)) : ok(String(out)))),
  )

const line = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "")

/** One report: `title` a line, `text` what was done, expected and seen; `command` and `error` when there are some. */
export async function bugReport(input: Record<string, unknown>, ctx: { agent: string }, run: Run = runRaea): Promise<{ said: string }> {
  // a title starting with a dash would read as a flag
  const title = line(input.title, 160).replace(/^-+\s*/, "")
  const text = line(input.text, 4000)
  if (!title || !text) throw new Error("a report needs a title (what's wrong, in a line) and text (what was done, what was expected and what happened)")
  const command = line(input.command, 300)
  const error = line(input.error, 4000)
  const args = ["bug", title, "--text", text, ...(command ? ["--command", command] : []), ...(error ? ["--error", error] : []), "--agent", ctx.agent, ...(input.dry_run === true ? ["--dry-run"] : [])]
  return { said: (await run(args)).trim() }
}
