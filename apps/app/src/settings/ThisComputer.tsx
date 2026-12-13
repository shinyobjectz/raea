// Settings › This Mac (11-26, one Settings): how much of this computer raea uses against its storage limit, where raea
// keeps its work, and whether raea.io shows this computer. The storage limit's page (Storage.tsx) has the rest.
import { useCallback, useEffect, useState } from "react"
import DriveIcon from "~icons/solar/ssd-round-linear"
import FolderIcon from "~icons/solar/folder-open-linear"
import GlobeIcon from "~icons/solar/global-linear"
import { WEB } from "@/host"
import { Button } from "@/ui/primitives"
import { osWords } from "@/lib/machine"
import { size } from "./size"
import { host, Meter, Row, SetSwitch, toneOf } from "./ui"

export interface MacPicture {
  mac: { disk: { free: number; total: number } | null; raea: number; bytes: number | null; home: boolean }
}
/** under this much free, the disk is said in red */
const LOW = 5 * 1024 ** 3

export function ThisComputer() {
  return (
    <div className="set" data-testid="settings-computer">
      <StorageRow />
      {!WEB && <WorkFolder />}
      {!WEB && <Backup />}
      {!WEB && <Reach />}
    </div>
  )
}

/** Storage on this Mac: what raea keeps here against the limit, and what's free; its page a press away */
export function StorageRow() {
  const [p, setP] = useState<MacPicture>()
  const [error, setError] = useState<string>()
  useEffect(() => void host<MacPicture>("/host/storage", { op: "status" }).then(setP, (e: Error) => setError(e.message)), [])
  const disk = p?.mac.disk
  const limit = p?.mac.home ? null : (p?.mac.bytes ?? null)
  const of = p && limit ? p.mac.raea / limit : 0
  return (
    <Row
      icon={<DriveIcon />}
      label={osWords("Storage on this Mac")}
      hint={
        error ? (
          osWords("Couldn't read this Mac's storage")
        ) : disk ? (
          <>
            <span className={disk.free < LOW ? "tone-fail" : undefined}>{osWords(`${size(disk.free)} free on this Mac`)}</span>
            {limit ? <Meter value={of} label={osWords("raea's share of its storage limit on this Mac")} /> : null}
          </>
        ) : (
          "Measuring…"
        )
      }
      tone={error ? "fail" : toneOf(of)}
      value={p ? (limit ? `${size(p.mac.raea)} of ${size(limit)} limit` : `${size(p.mac.raea)} · No limit`) : undefined}
      go="#/settings/storage"
      q="storage limit disk space free up previews projects old files memory"
      testid="settings-storage"
      text={p ? `${p.mac.raea} ${limit ?? "none"}` : ""}
    />
  )
}

/** the middle of a long path left out, so its start and its folder's name both show */
const middle = (s: string, max = 52) => (s.length <= max ? s : `${s.slice(0, Math.ceil(max / 2) - 1)}…${s.slice(-Math.floor(max / 2))}`)

/** Where this computer's raea cloud keeps its work (host/local-cloud/home.ts, #233): the folder, another chosen in the
 *  system's own chooser (the window's folder.choose), used from the next start once what's there has been copied. */
interface WorkFolderState { folder: string; isDefault: boolean; next?: string; was?: { folder: string; bytes: number }; error?: string }
export function WorkFolder() {
  const [s, setS] = useState<WorkFolderState>()
  const [error, setError] = useState<string>()
  const ask = useCallback((body: Record<string, unknown> = {}) => host<WorkFolderState>("/host/desk", { op: "work-folder", ...body }).then((r) => (setS(r), setError(undefined)), (e: Error) => setError(e.message)), [])
  useEffect(() => void ask(), [ask])
  const engine = (globalThis as { __raea_engine?: { call(name: string, args?: unknown): Promise<unknown> } }).__raea_engine
  const choose = () =>
    void engine
      ?.call("folder.choose", { prompt: "Choose where raea keeps your work", from: s?.folder })
      .then((f) => (typeof f === "string" && f ? ask({ set: f }) : undefined), (e: Error) => setError(String(e.message ?? e)))
  const hint = error ?? s?.error ?? (s?.next ? `From the next start: ${middle(s.next)}` : s ? <span className="set-mono" title={s.folder}>{middle(s.folder)}</span> : "")
  return (
    <>
      <Row icon={<FolderIcon />} label="Where raea keeps your work" hint={hint} tone={error || s?.error ? "fail" : undefined} testid="general-work-folder" q="folder location move work">
        {s?.next ? (
          <Button onClick={() => void ask({ set: "" })} data-testid="general-work-folder-undo">Keep it here</Button>
        ) : (
          <Button disabled={!engine || !s} onClick={choose} data-testid="general-work-folder-choose">Change…</Button>
        )}
      </Row>
      {s?.was && (
        <Row label="The earlier copy" hint={`${size(s.was.bytes)} in ${middle(s.was.folder, 40)}. raea no longer uses it.`} testid="general-work-folder-was">
          <Button onClick={() => void ask({ forget: true })} data-testid="general-work-folder-forget">Delete it</Button>
        </Row>
      )}
    </>
  )
}

/** This computer's local workspaces backed up to the person's storage in raea's cloud, and one brought back
 *  (host/local-cloud/backup.ts). Until 11-29 they were on this computer and nowhere else. */
interface BackupState { running?: "backup" | "restore"; progress?: { phase: string; files: number; ofFiles: number; bytes: number; ofBytes: number }; error?: string; last?: { at: number; files: number; bytes: number; listed: boolean }; restart?: boolean }
interface Kept { device: string; name: string | null; manifest: string; files: number; bytes: number; at: number }
const day = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
export function Backup() {
  const [s, setS] = useState<BackupState>()
  const [kept, setKept] = useState<Kept[]>()
  const [error, setError] = useState<string>()
  const ask = useCallback((op: string, body: Record<string, unknown> = {}) => host<BackupState>("/host/backup", { op, ...body }).then((r) => (setS(r), setError(undefined)), (e: Error) => setError(e.message)), [])
  useEffect(() => void ask("status"), [ask])
  // while one runs, its progress; then once more for what it left
  useEffect(() => {
    if (!s?.running) return
    const t = setInterval(() => void ask("status"), 1500)
    return () => clearInterval(t)
  }, [s?.running, ask])
  const find = () => void host<{ backups: Kept[] }>("/host/backup", { op: "list" }).then((r) => (setKept(r.backups), setError(undefined)), (e: Error) => setError(e.message))
  const p = s?.progress
  const doing =
    s?.running && p
      ? p.phase === "reading" ? `Reading ${p.files} of ${p.ofFiles} files`
      : p.phase === "sending" ? `Sending ${size(p.bytes)} of ${size(p.ofBytes)}`
      : p.phase === "fetching" ? `Bringing back ${size(p.bytes)} of ${size(p.ofBytes)}`
      : "Finishing"
      : s?.running ? "Starting" : undefined
  const hint = error ?? s?.error ?? doing ?? (s?.restart ? "Brought back. Quit raea and open it again to use it; what is here now is kept beside it." : s?.last ? `Backed up ${day(s.last.at)}: ${s.last.files} files, ${size(s.last.bytes)}` : osWords("Local workspaces are on this Mac only until you back them up to your raea storage."))
  return (
    <>
      <Row icon={<DriveIcon />} label="Back up local workspaces" hint={hint} tone={error || s?.error ? "fail" : undefined} testid="general-backup" text={typeof hint === "string" ? hint : undefined} q="backup back up restore local workspace cloud storage copy">
        <Button disabled={!s || !!s.running} onClick={() => void ask("start")} data-testid="general-backup-start">{s?.last ? "Back up now" : "Back up"}</Button>
        <Button disabled={!s || !!s.running} onClick={find} data-testid="general-backup-find">Restore…</Button>
      </Row>
      {kept?.length === 0 && <Row label="No backups yet" hint="Nothing has been backed up to your raea storage from any computer." testid="general-backup-none" />}
      {kept?.map((k) => (
        <Row key={k.device} label={k.name ?? "A computer"} hint={`${day(k.at)}: ${k.files} files, ${size(k.bytes)}`} testid="general-backup-kept">
          <Button disabled={!!s?.running} onClick={() => (setKept(undefined), void ask("restore", { manifest: k.manifest }))} data-testid="general-backup-restore">Bring it back here</Button>
        </Row>
      ))}
    </>
  )
}

/** Show this Mac on raea.io (was "Online in your account"): this computer linked to raea's relay (host/reach.ts), so
 *  raea.io/account's Computers shows it online and opens its projects. Nothing opens a port. */
export function Reach() {
  const [state, setState] = useState<{ on: boolean; linked: boolean } | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const ask = (op: "status" | "on" | "off") => {
    if (op !== "status") setBusy(true)
    return host<{ on: boolean; linked: boolean }>("/host/node", { op })
      .then((s) => (setState(s), setError(undefined)), (e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }
  useEffect(() => void ask("status"), [])
  // the link comes up a moment after it's turned on
  useEffect(() => {
    if (!state?.on || state.linked) return
    const t = setTimeout(() => void ask("status"), 1000)
    return () => clearTimeout(t)
  }, [state])
  const label = osWords("Show this Mac on raea.io")
  const hint = error ?? (state?.on ? (state.linked ? osWords("On: raea.io shows this Mac while it's awake") : "Connecting…") : "See it and open its projects from raea.io while it's awake")
  return (
    <Row icon={<GlobeIcon />} label={label} hint={hint} tone={error ? "fail" : undefined} testid="reach" text={hint} q="online raea.io web reach relay">
      <SetSwitch checked={!!state?.on} disabled={!state || busy} label={label} testid="reach-toggle" onChange={(on) => void ask(on ? "on" : "off")} />
    </Row>
  )
}
