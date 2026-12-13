// Settings › This computer's backup of its local workspaces (backup.ts): POST /host/backup {op}
//   status              -> {running?: "backup" | "restore", progress?, error?, last?, restart?}   last: the newest
//                          backup made here; restart: a restore is in place for the next start
//   start               -> status; the backup runs behind it (one at a time)
//   list                -> {backups: [{device, name, manifest, files, bytes, at}]}   what raea's cloud holds, any computer's
//   restore {manifest}  -> status; the backup is fetched behind it into a folder of its own beside the work folder,
//                          and made the work folder the next time raea starts (what is there now is kept beside it)
import os from "node:os"
import { writePref } from "../app-prefs.ts"
import { API } from "../auth.ts"
import { track, errorClass } from "../telemetry.ts"
import { backup, backups, lastBackup, restore, type Last, type Progress } from "./backup.ts"
import { workHome } from "./home.ts"

export interface BackupStatus {
  running?: "backup" | "restore"
  progress?: Progress
  error?: string
  last?: Last
  restart?: boolean
}

export function backupService(token: () => Promise<string | null>, o: { api?: () => string; home?: () => string; now?: () => number } = {}) {
  let running: BackupStatus["running"]
  let progress: Progress | undefined
  let error: string | undefined
  let restart = false
  const api = o.api ?? API
  const status = (): BackupStatus => ({ running, progress, error, last: lastBackup(), restart })
  const signedIn = async () => {
    const t = await token()
    if (!t) throw new Error("Sign in to raea to back up: a backup goes to your own storage in raea's cloud.")
    return t
  }
  const begin = (kind: NonNullable<BackupStatus["running"]>, work: (t: string) => Promise<void>) => {
    if (running) return
    running = kind
    progress = undefined
    error = undefined
    const t0 = Date.now()
    void signedIn()
      .then(work)
      .then(
        () => track("local_backup", { kind, ok: true, ms: Date.now() - t0 }),
        (e: Error) => {
          error = e.message
          track("local_backup", { kind, ok: false, ms: Date.now() - t0, error: errorClass(e) })
        },
      )
      .finally(() => (running = undefined))
  }
  return {
    status,
    async ask(b: Record<string, unknown>): Promise<unknown> {
      switch (b.op) {
        case "status":
          return status()
        case "start":
          begin("backup", async (t) => void (await backup({ api: api(), token: t, home: o.home?.(), name: os.hostname(), progress: (p) => (progress = p) })))
          return status()
        case "list":
          return { backups: await backups({ api: api(), token: await signedIn() }) }
        case "restore": {
          if (typeof b.manifest !== "string" || !/^[0-9a-f]{64}$/.test(b.manifest)) throw new Error("restore needs {manifest}")
          const manifest = b.manifest
          const into = `${o.home?.() ?? workHome()}.restoring-${(o.now ?? Date.now)()}`
          begin("restore", async (t) => {
            await restore({ api: api(), token: t, manifest, into, progress: (p) => (progress = p) })
            // put in place the next time raea starts, before anything opens the work folder (restoreIfAsked)
            writePref("workRestoreNext", into)
            restart = true
          })
          return status()
        }
        default:
          throw new Error(`backup: no op ${String(b.op)}`)
      }
    },
  }
}
