import { useState } from "react"
import ArchiveIcon from "~icons/solar/archive-linear"
import { ago } from "@/lib/format"
import { world } from "@/model/data"
import { Button, Segmented } from "@/ui/primitives"
import { useSettings, type BackupTarget } from "./store"
import { Group, Notice, Row, SectionHead, since, Soon, Switch } from "./ui"
import { channelFeed } from "@/shell/Channels"
import { osWords } from "@/lib/machine"

// Archived projects and where they're backed up. A project is plain Git with its media as LFS objects, so a backup is
// the whole project: a Git bundle plus LFS objects in a folder, or a push to a Git remote with LFS (host/desk.ts).
// raea's own storage as a destination isn't built yet, and says so.

const TO: Record<BackupTarget, string> = { none: "Off", cloud: "raea cloud", folder: "A folder", git: "A Git remote" }

const field = "h-7 w-72 rounded-md border border-line-strong bg-raised px-2 font-mono text-2xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"

export function Projects() {
  const { settings, set, restore, backUp } = useSettings()
  const { backup } = settings
  const setBackup = (b: Partial<typeof backup>) => set("backup", { ...backup, ...b })
  const [running, setRunning] = useState<Record<string, boolean>>({})
  // a saved "cloud" from before it was marked unavailable reads as off
  const to: BackupTarget = backup.to === "cloud" ? "none" : backup.to
  const ready = (to === "folder" && !!backup.folder.trim()) || (to === "git" && !!backup.remote.trim())
  const archived = world.projects.filter((p) => settings.archived[p.id]).sort((a, b) => settings.archived[b.id].localeCompare(settings.archived[a.id]))
  const go = (id: string) => {
    setRunning((r) => ({ ...r, [id]: true }))
    void backUp(id)
      .catch(() => undefined)
      .finally(() => setRunning((r) => ({ ...r, [id]: false })))
  }

  return (
    <>
      <SectionHead title="Projects" hint="Archived projects leave the rail and their agents disconnect; feeds, notes and history are kept. Library files stay where they are, since other projects may link them. Right-click a project to archive it." />

      <Group label="Archived">
        {archived.length === 0 ? (
          <div className="px-4 py-5 text-xs text-ink-4" data-testid="archived-empty">
            No archived projects. Right-click a project in the rail and choose Archive.
          </div>
        ) : (
          archived.map((p) => {
            const last = backup.last[p.id]
            const failed = backup.failed?.[p.id]
            const feeds = world.feeds.filter((f) => f.project === p.id).length
            const items = world.items.filter((i) => i.project === p.id).length
            return (
              <Row
                key={p.id}
                icon={<ArchiveIcon />}
                label={p.name}
                testid={`archived-${p.id}`}
                tone={failed ? "fail" : undefined}
                hint={
                  <>
                    {feeds} feed{feeds === 1 ? "" : "s"} · {items} item{items === 1 ? "" : "s"} · archived {ago(settings.archived[p.id])} ·{" "}
                    {failed ? (
                      <span data-testid={`backup-failed-${p.id}`} data-text={failed}>
                        backup failed: {failed}
                      </span>
                    ) : last ? (
                      <span data-testid={`backed-up-${p.id}`}>
                        backed up to {TO[last.to].toLowerCase()} {since(last.when)}
                      </span>
                    ) : (
                      "not backed up"
                    )}
                  </>
                }
              >
                <Button onClick={() => go(p.id)} disabled={!ready || running[p.id]} title={ready ? undefined : "Set where backups go below"} data-testid={`backup-${p.id}`}>
                  {running[p.id] ? "Backing up…" : "Back up"}
                </Button>
                {/* opened to look through, still archived (Shane 11-12: "i might want to explore an archived one") */}
                <Button onClick={() => (location.hash = `#/feed/${channelFeed(p.id)?.id ?? `f-${p.id}`}`)} data-testid={`open-archived-${p.id}`}>
                  Open
                </Button>
                <Button onClick={() => restore(p.id)} data-testid={`restore-${p.id}`}>
                  Restore
                </Button>
              </Row>
            )
          })
        )}
      </Group>

      <Group label="Backup">
        <Row label="Back archived projects up to" hint="The whole project: its history, notes and every file it uses.">
          <Segmented<BackupTarget>
            label="Backup destination"
            value={to}
            onChange={(v) => setBackup({ to: v })}
            testid="backup-to"
            options={(["none", "folder", "git"] as const).map((v) => ({ value: v, label: TO[v] }))}
          />
        </Row>
        {to === "folder" && (
          <Row label="Folder" hint={osWords("On this Mac or a mounted drive. Each project is written as a Git bundle with its LFS objects.")}>
            <input value={backup.folder} onChange={(e) => setBackup({ folder: e.target.value })} placeholder="/Volumes/Archive/raea" aria-label="Backup folder" className={field} data-testid="backup-folder" />
          </Row>
        )}
        {to === "git" && (
          <Row label="Remote" hint="Any Git host with LFS: GitHub, GitLab or your own server. The project's repository is pushed whole: its workspace's, when the project lives inside it.">
            <input value={backup.remote} onChange={(e) => setBackup({ remote: e.target.value })} placeholder="git@github.com:you/raea-archive.git" aria-label="Backup remote" className={field} data-testid="backup-remote" />
          </Row>
        )}
        {to !== "none" && (
          <Row label="Back up a project when it's archived">
            <Switch checked={backup.onArchive} onChange={(on) => setBackup({ onArchive: on })} label="Back up a project when it's archived" testid="backup-on-archive" />
          </Row>
        )}
        <Row label="raea cloud" hint="Backups to raea's storage, reachable from every device you sign in on." testid="backup-cloud">
          <Soon />
        </Row>
      </Group>
      {backup.to === "cloud" && <Notice title="raea cloud backups aren't available yet, so backups are off. Pick a folder or a Git remote." />}
    </>
  )
}
