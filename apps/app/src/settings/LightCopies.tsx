// Settings › Storage on this Mac › Previews (raea docs/preview.feature PV3b; were "Light copies"): the small copies
// raea makes so heavy files play at once (stills, smaller videos, sounds' peaks, the frames drawn to play edits and
// scenes before they're rendered, notes' pictures). Their limit (the least recently used go first) and Clear. The
// store is this computer's host's (host/preview/proxies.ts).
import { useEffect, useState } from "react"
import { Button, Segmented } from "@/ui/primitives"
import { Group, host, Row } from "./ui"

interface Listing {
  dir: string
  bytes: number
  limit: number
  making: number
  free?: number
  low?: boolean
  entries: { variant: "thumb" | "light" | "peaks" | "lod"; bytes: number; stale: boolean }[]
  kept?: { drafts: { bytes: number; count: number }; frames: { bytes: number; count: number }; notes?: { bytes: number; count: number } }
  freed?: { removed: number; bytes: number }
}

const LIMITS = [1, 4, 16, 64]
const size = (n: number) => (n < 1024 ** 2 ? `${Math.max(n ? 1 : 0, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`)

export function Previews() {
  const [l, setL] = useState<Listing>()
  const [error, setError] = useState<string>()
  const [said, setSaid] = useState<string>()
  const ask = (body: Record<string, unknown>) => host<Listing>("/host/proxies", body).then((r) => (setL(r), setError(undefined), r), (e: Error) => void setError(e.message))
  useEffect(() => {
    void ask({ op: "sweep" })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const held = (l?.entries.length ?? 0) + (l?.kept ? l.kept.drafts.count + l.kept.frames.count + (l.kept.notes?.count ?? 0) : 0)
  const gb = l ? Math.round(l.limit / 1024 ** 3) : 4
  return (
    <Group label="Previews" testid="general-proxies">
      <Row
        label="Preview limit"
        hint={error ?? (l ? `Small copies for quick playback · ${size(l.bytes)} used${l.low ? " · kept to 256 MB while the disk is low" : ""}` : "Reading…")}
        tone={error ? "fail" : undefined}
        q="previews light copies proxies"
      >
        {l && (
          <span className="flex items-center gap-2" data-bytes={l.bytes} data-count={l.entries.length} data-kept={held - l.entries.length}>
            <Segmented label="Preview limit" value={String(LIMITS.includes(gb) ? gb : 4)} onChange={(v) => void ask({ op: "limit", bytes: Number(v) * 1024 ** 3 })} options={LIMITS.map((g) => ({ value: String(g), label: `${g} GB` }))} testid="general-proxies-limit" />
          </span>
        )}
      </Row>
      <Row label="Clear previews" hint={said ?? "raea makes them again when needed."} q="previews">
        <Button onClick={() => void ask({ op: "clear" }).then((r) => r?.freed && setSaid(`Cleared ${size(r.freed.bytes)}.`))} disabled={!held} data-testid="general-proxies-clear">
          Clear
        </Button>
      </Row>
    </Group>
  )
}
/** the earlier name */
export const LightCopies = Previews
