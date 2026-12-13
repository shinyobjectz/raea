import { describe, expect, it } from "vitest"
import { bugReport, TOO_OLD } from "./bug.ts"
import { hasRaea } from "./has-raea.ts"

describe("bug_report", () => {
  it("runs raea bug with the line, the words, what ran and what it said, and the agent", async () => {
    const ran: string[][] = []
    const r = await bugReport({ title: "render hangs at frame 12", text: "Rendered a teaser; it stopped.", command: "raea render t.tsx", error: "frame 12/240" }, { agent: "claude-code" }, async (a) => (ran.push(a), "Sent to raea as bug_0123456789abcdef. Thank you.\n"))
    expect(ran).toEqual([["bug", "render hangs at frame 12", "--text", "Rendered a teaser; it stopped.", "--command", "raea render t.tsx", "--error", "frame 12/240", "--agent", "claude-code"]])
    expect(r.said).toBe("Sent to raea as bug_0123456789abcdef. Thank you.")
  })

  it("needs a title and text; a title can't pass for a flag; dry_run sends nothing", async () => {
    const ran: string[][] = []
    const run = async (a: string[]) => (ran.push(a), "")
    await expect(bugReport({ title: "x" }, { agent: "a" }, run)).rejects.toThrow(/title.*text/)
    await bugReport({ title: "--text oops", text: "t", dry_run: true }, { agent: "a" }, run)
    expect(ran[0][1]).toBe("text oops")
    expect(ran[0].at(-1)).toBe("--dry-run")
  })

  // the raea on PATH here may predate the verb: then the report says where else it can go
  it.skipIf(!hasRaea)("a raea without the verb says so, and where to report instead", async () => {
    const r = await bugReport({ title: "t", text: "x", dry_run: true }, { agent: "a" }).then(
      (v) => v.said,
      (e: Error) => e.message,
    )
    expect(r === TOO_OLD || /nothing sent/.test(r)).toBe(true)
  })
})
