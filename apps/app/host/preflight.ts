import { mkdir, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import os from "node:os"
import path from "node:path"
import { bundledIds } from "./acp/bundled.ts"
import { REGISTRY_URL } from "./acp/registry.ts"
import { osWords } from "../src/lib/machine.ts"
import { errorClass } from "./telemetry.ts"

// What this computer must let raea do before a first turn can work, each tried for real and answered in plain words
// (POST /host/onboard {op: "preflight"}). Until 11-29 these were found one failure at a time, by whoever hit them: a
// home folder raea couldn't write (a crash on a Windows PC: EPERM mkdir ~\.raea), a temp folder a tool couldn't use, a
// network that reaches nothing through an office's proxy or certificate, no free port for the app's own helpers. A
// check that fails says what to do; its class (never its text) goes to usage statistics, so a release shows how many
// computers fail which one.

export interface Check {
  id: "home" | "temp" | "network" | "port" | "agent"
  ok: boolean
  /** what failed, as the computer said it */
  error?: string
  /** telemetry's class of the error (permission, certificate, network...) */
  class?: string
  /** what the person can do, in words the page shows as they are */
  fix?: string
}

type Probe = () => Promise<void>
export interface Probes {
  home: Probe
  temp: Probe
  network: Probe
  port: Probe
  agent: Probe
}

async function writable(dir: string) {
  await mkdir(dir, { recursive: true })
  const f = path.join(dir, `.raea-check-${process.pid}-${Date.now()}`)
  await writeFile(f, "ok")
  await rm(f, { force: true })
}

const FIX = (): Record<Check["id"], string> => ({
  home: "raea can't save into its folder in your home folder (.raea). Check that your user account can write there, and that a security tool isn't blocking raea, then open raea again.",
  temp: osWords("raea can't write to this Mac's temporary folder. Free some disk space, or check that the folder exists and your account can write to it."),
  network: osWords("raea can't reach the internet from this Mac. If you're on an office network, a proxy or its security certificate may be in the way: ask whoever runs the network to allow raea, or try another network."),
  port: osWords("raea can't open a local connection for its own helpers on this Mac. A firewall or security tool is likely blocking it: allow raea, then open it again."),
  agent: "This copy of raea came without its built-in AI helpers, so each AI is downloaded the first time you connect it. That needs a working internet connection.",
})

/** the real probes, on this computer */
export function probes(o: { home?: string; fetch?: typeof fetch; bundled?: () => string[] } = {}): Probes {
  return {
    home: () => writable(path.join(o.home ?? os.homedir(), ".raea")),
    temp: () => writable(os.tmpdir()),
    network: async () => {
      const r = await (o.fetch ?? fetch)(REGISTRY_URL, { method: "HEAD", signal: AbortSignal.timeout(8000) })
      if (r.status >= 500) throw new Error(`HTTP ${r.status}`)
    },
    port: () =>
      new Promise<void>((ok, no) => {
        const s = createServer()
        s.once("error", no)
        s.listen(0, "127.0.0.1", () => s.close(() => ok()))
      }),
    agent: async () => {
      if (!(o.bundled ?? bundledIds)().length) throw new Error("no bundled agents")
    },
  }
}

/** Every check, tried at once. */
export async function preflight(p: Probes = probes()): Promise<Check[]> {
  const ids = ["home", "temp", "network", "port", "agent"] as const
  return Promise.all(
    ids.map(async (id): Promise<Check> => {
      try {
        await p[id]()
        return { id, ok: true }
      } catch (e) {
        // a fetch's reason is in its cause (ENOTFOUND, SELF_SIGNED_CERT_IN_CHAIN), not its "fetch failed"
        const cause = (e as { cause?: { code?: string; message?: string } }).cause
        const error = [(e as Error).message, cause?.code, cause?.message].filter(Boolean).join(": ").slice(0, 300)
        return { id, ok: false, error, class: id === "agent" ? "not_bundled" : errorClass(error), fix: FIX()[id] }
      }
    }),
  )
}

/** What usage statistics hear of a preflight: which checks failed and each one's class, nothing else. */
export const preflightEvent = (checks: Check[]) => ({ ok: checks.every((c) => c.ok || c.id === "agent"), failed: checks.filter((c) => !c.ok).map((c) => c.id), ...Object.fromEntries(checks.filter((c) => !c.ok).map((c) => [c.id, c.class ?? "other"])) })
