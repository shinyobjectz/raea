import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"

// This computer, as raea-api counts computers (11-26, Shane: "i also have too many computers despite only ever using
// it from one"): every sign-in made a new device, so one Mac signed in four times was four computers against the
// plan's two. Each sign-in now says which machine it's from, and raea-api reuses that machine's device
// (apps/site/api src/devices.ts). The id is the system's own (macOS's IOPlatformUUID, Windows' MachineGuid, Linux's
// machine-id), else one raea makes once and keeps, and only a hash of it leaves the computer. RAEA_MACHINE_ID stands
// in for it (release checks, a throwaway account's tests).

const run = promisify(execFile)

async function systemId(): Promise<string | null> {
  try {
    if (process.platform === "darwin") {
      const { stdout } = await run("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], { timeout: 5000 })
      return /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(stdout)?.[1] ?? null
    }
    if (process.platform === "win32") {
      const { stdout } = await run("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"], { timeout: 5000 })
      return /MachineGuid\s+REG_SZ\s+(\S+)/.exec(stdout)?.[1] ?? null
    }
    for (const f of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
      const s = (await readFile(f, "utf8").catch(() => "")).trim()
      if (s) return s
    }
  } catch {
    // no system id: raea's own, below
  }
  return null
}

/** raea's own id for this computer, made the first time and kept (~/.raea/machine-id) */
async function ownId(): Promise<string> {
  const file = path.join(homedir(), ".raea", "machine-id")
  const had = (await readFile(file, "utf8").catch(() => "")).trim()
  if (had) return had
  const id = randomUUID()
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, id + "\n")
  return id
}

/** the hash raea-api is sent: the same on every sign-in from this computer, and nothing of the system's own id */
export const machineHash = (raw: string) => createHash("sha256").update(`raea-machine/1:${raw}`).digest("hex")

let mine: Promise<string> | null = null
/** this computer's machine id, as raea-api is sent it */
export function machineId(): Promise<string> {
  return (mine ??= (async () => machineHash(process.env.RAEA_MACHINE_ID || (await systemId()) || (await ownId())))())
}
