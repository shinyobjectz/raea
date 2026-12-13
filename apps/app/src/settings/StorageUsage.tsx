// Settings › Storage › On this computer (host/storage/usage.ts): every byte raea keeps here, by place, each with a line on
// what it is and whether raea makes it again by itself. It used to count only saved projects' committed media, so on
// Free it read 0 while the feed's renders alone held 61 GB.
import { useEffect, useState } from "react"
import { Button } from "@/ui/primitives"
import { files, size } from "./size"
import { Group, host, Row, Skeleton } from "./ui"
import { osWords } from "@/lib/machine"

export interface Place {
  id: "projects" | "lfs" | "renders" | "drafts" | "proxies" | "mezz" | "trash" | "local" | "cloud"
  label: string
  about: string
  bytes: number
  files: number
  dirs: string[]
  kinds?: Record<string, { bytes: number; files: number }>
}
export interface Usage {
  at: number
  places: Place[]
  total: number
  disk: { free: number; total: number } | null
}

/** the places raea keeps files, in four plain names: what a person can tell apart */
const SHOWN: { label: string; of: Place["id"][] }[] = [
  { label: "This computer's workspaces", of: ["local"] },
  { label: "Projects' files", of: ["projects", "lfs"] },
  { label: "Renders", of: ["renders"] },
  { label: "Previews", of: ["proxies"] },
  { label: "Other", of: ["drafts", "mezz", "trash", "cloud"] },
]

export function StorageUsage() {
  const [u, setU] = useState<Usage>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const measure = (fresh: boolean) => {
    setBusy(true)
    void host<Usage>("/host/storage", { op: "usage", fresh }).then(
      (r) => (setU(r), setError(undefined), setBusy(false)),
      (e: Error) => (setError(e.message), setBusy(false)),
    )
  }
  useEffect(() => measure(false), [])
  if (error) return <Group label="What's using space"><Row label={osWords("Couldn't measure this Mac's storage")} hint="Try again in a moment" tone="fail" /></Group>
  if (!u) return <div className="set-group"><Skeleton rows={4} testid="storage-usage-loading" /></div>
  return (
    <Group label="What's using space" testid="storage-usage">
      {SHOWN.map((s) => {
        const ps = u.places.filter((p) => s.of.includes(p.id))
        const bytes = ps.reduce((n, p) => n + p.bytes, 0)
        const n = ps.reduce((k, p) => k + p.files, 0)
        return <Row key={s.label} label={s.label} hint={files(n)} value={<span data-bytes={bytes}>{size(bytes)}</span>} testid={`storage-usage-${s.of[0]}`} q="space usage" />
      })}
      <Row label={`${size(u.total)} in all`} hint={u.disk ? osWords(`${size(u.disk.free)} free on this Mac`) : undefined} testid="storage-usage-measured">
        <Button disabled={busy} onClick={() => measure(true)} data-testid="storage-usage-again">
          {busy ? "Measuring…" : "Measure again"}
        </Button>
      </Row>
    </Group>
  )
}
