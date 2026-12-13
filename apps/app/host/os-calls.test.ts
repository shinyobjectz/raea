// One system's own programs called straight from the host (docs/app-stability.md, "What differs by system"): every
// Windows and Linux sign-in, folder and "open" bug of 0.1.2 to 0.1.9 was a line that ran the Mac's `security`,
// `osascript` or `open` wherever it stood. Until those live in one module, this holds the line: each file's count of
// such calls is written down here and may only go down. A new one fails with where it is; the fix is to put it behind
// a function that answers on all three systems (as secret-store.ts and os-open.ts do), or, when the call is already
// guarded by its system, to raise the file's number here in the same commit, with the guard.
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const HOST = import.meta.dirname
const CALL = /osascript|\/usr\/bin\/[a-z]+|"(open|xdg-open|pbcopy|pbpaste|say|afplay|sw_vers|mdfind|defaults|launchctl|powershell(\.exe)?|cmd(\.exe)?|explorer(\.exe)?)"/

/** how many each file had on 11-25 (comment lines aren't counted) */
const KNOWN: Record<string, number> = {
  "os-open.ts": 8, "media-file.ts": 5, "update.ts": 4, "net-system.ts": 4, "secret-store.ts": 3, "onboard.ts": 3,
  "voice.ts": 2, "vision.ts": 2, "tools.ts": 2, "footage.ts": 2, "engines.ts": 2,
  "acp/win-check.ts": 2, "acp/fence.ts": 2, "storage/trash.ts": 1, "server.ts": 1, "scene/routes.ts": 1,
  "preview/proxies.ts": 1, "parts.ts": 1, "outside.ts": 1, "local-cloud/run.ts": 1, "library/service.ts": 2,
  "library/drive-index.ts": 1, "grokbot.ts": 1, "face.ts": 1, "evals/run-acp.ts": 1, "desk.ts": 1, "avatars.ts": 1,
  "acp/registry.ts": 1, "acp/official.ts": 1, "acp/hub.ts": 1, "acp/command.ts": 1,
}

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "out") continue
    const f = path.join(dir, e.name)
    if (e.isDirectory()) files(f, out)
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")) out.push(f)
  }
  return out
}

describe("the host's calls to one system's own programs", () => {
  it("are no more than they were, file by file", () => {
    const over: string[] = []
    for (const f of files(HOST)) {
      const name = path.relative(HOST, f).split(path.sep).join("/")
      const lines = readFileSync(f, "utf8").split("\n").map((l, i) => [l, i + 1] as const).filter(([l]) => CALL.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l))
      if (lines.length > (KNOWN[name] ?? 0)) over.push(`${name}: ${lines.length} (was ${KNOWN[name] ?? 0}), lines ${lines.map(([, n]) => n).join(", ")}`)
    }
    expect(over, "a new call to one system's own program: put it behind a function that answers on Mac, Windows and Linux").toEqual([])
  })
})
