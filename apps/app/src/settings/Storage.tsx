// Settings › Storage on this Mac (raea docs/platform.feature, "I choose where my files live"): the storage limit on this
// computer (past it, files safely in raea's cloud leave, the least used first, and come back when opened), whether
// this computer keeps everything, freeing up space now, previews, each project's place, what's using the space, and
// old files. What a project's compositions use always stays (host/storage/). Free keeps nothing in raea's cloud, so on
// Free the limit is Pro's and nothing leaves. (11-26, Shane: never "the slider": say what it controls.)
import { useCallback, useEffect, useState } from "react"
import { world } from "@/model/data"
import { channelsIn, workspaceNameOf } from "@/model/workspace"
import { Button, Segmented } from "@/ui/primitives"
import { osWords } from "@/lib/machine"
import { Previews } from "./LightCopies"
import { size } from "./size"
import { StorageOld, type Ask } from "./StorageOld"
import { StorageUsage } from "./StorageUsage"
import { useSettings } from "./store"
import { Group, host, Notice, PlanChip, Row, SetSwitch, since, Skeleton } from "./ui"

/** a project's place; "slider" is the stored name of Automatic, kept so saved choices still read */
type Mode = "here" | "cloud" | "slider"
interface Picture {
  mac: { disk: { free: number; total: number } | null; raea: number; bytes: number | null; home: boolean }
  cloud: { used: number; allowance: number } | null
  projects: { project: string; name: string; saved: boolean; mode: Mode; here: number; away: number; files: number }[]
  last: { at: number; freed: number; files: number; over: number; error?: string } | null
  running: boolean
  asks?: Ask[]
}

const GB = 1024 ** 3
export { size }
/** the storage limit's stops, up to the disk, then no limit */
const stopsFor = (total: number) => [...[10, 25, 50, 100, 250, 500, 1000, 2000, 4000].map((g) => g * GB).filter((b) => b < total), null]

const MODES: { value: Mode; label: string }[] = [
  { value: "here", label: osWords("This Mac") },
  { value: "slider", label: "Automatic" },
  { value: "cloud", label: "Cloud only" },
]

export function Storage(_: { toPlan?: () => void } = {}) {
  const { settings } = useSettings()
  const [p, setP] = useState<Picture>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const ids = channelsIn(settings.workspace, settings.archived ?? {}).map((x) => x.id)
  const key = ids.join(",")
  const ask = useCallback(
    (body: Record<string, unknown>) =>
      host<Picture>("/host/storage", body).then(
        (r) => (setP(r), setError(undefined), r),
        (e: Error) => void setError(e.message),
      ),
    [],
  )
  useEffect(() => {
    const projects = key ? key.split(",").map((project) => ({ project, workspace: workspaceNameOf(project), name: world.projects.find((x) => x.id === project)?.name ?? project })) : []
    void ask({ op: "status", projects })
  }, [key, ask])
  const set = (b: Record<string, unknown>) => void ask({ op: "set", ...b })
  const freeUp = async () => {
    setBusy("run")
    setFailed(false)
    await host("/host/storage", { op: "run" }).catch((e: Error) => (console.error("raea: freeing up space:", e.message), setFailed(true)))
    await ask({ op: "status" })
    setBusy(null)
  }
  // a project's files that left this computer, all brought back now (the host's "back"; opening one brings it alone)
  const [backFailed, setBackFailed] = useState<string | null>(null)
  const bringBack = async (project: string) => {
    setBusy(`back:${project}`)
    setBackFailed(null)
    await host("/host/storage", { op: "back", project }).catch((e: Error) => (console.error("raea: bringing back:", e.message), setBackFailed(project)))
    await ask({ op: "status" })
    setBusy(null)
  }

  if (!p) return error ? <Notice tone="fail" title={osWords("Couldn't read this Mac's storage")}>{error}</Notice> : <Skeleton rows={3} testid="storage-loading" />
  const paid = !!p.cloud && p.cloud.allowance > 0
  const total = p.mac.disk?.total ?? 0
  const stops = stopsFor(total)
  const at = Math.max(0, stops.indexOf(stops.find((s) => s !== null && p.mac.bytes !== null && s >= p.mac.bytes) ?? null))
  // the hourly run's own words stay in the log; the row says what happened in a sentence (11-26: "Invalid string
  // length" was shown to the person)
  if (p.last?.error) console.error("raea: freeing up space:", p.last.error)
  const runFailed = failed || !!p.last?.error
  const pro = !paid && <PlanChip plan="Pro" kind="storage" />

  return (
    <>
      <Group label="Limit" testid="storage-mac-settings">
        <Row
          label={<>{osWords("Storage limit on this Mac")}{pro}</>}
          hint={p.mac.home ? osWords("Off while this Mac keeps everything") : osWords("Past it, files already in raea's cloud leave this Mac, least used first.")}
          testid="storage-slider"
          q="limit space disk"
        >
          <input
            type="range"
            min={0}
            max={stops.length - 1}
            step={1}
            defaultValue={p.mac.bytes === null ? stops.length - 1 : at}
            key={`${p.mac.bytes}`}
            disabled={!paid || p.mac.home}
            aria-label={osWords("Storage limit on this Mac")}
            aria-valuetext={p.mac.bytes === null ? "No limit" : size(p.mac.bytes)}
            onChange={(e) => {
              const out = e.currentTarget.nextElementSibling
              const v = stops[Number(e.currentTarget.value)]
              if (out) out.textContent = v === null ? "No limit" : size(v)
            }}
            onPointerUp={(e) => set({ bytes: stops[Number(e.currentTarget.value)] })}
            onKeyUp={(e) => set({ bytes: stops[Number(e.currentTarget.value)] })}
            data-testid="storage-slider-input"
          />
          <output className="v w-16 text-right" data-testid="storage-slider-value">
            {p.mac.bytes === null ? "No limit" : size(p.mac.bytes)}
          </output>
        </Row>
        <Row label={<>{osWords("Keep everything on this Mac")}{pro}</>} hint={osWords("Nothing leaves this Mac, whatever the limit.")} testid="storage-home" q="home copy">
          <SetSwitch label={osWords("Keep everything on this Mac")} checked={p.mac.home} disabled={!paid} onChange={(on) => set({ home: on })} testid="storage-home-switch" />
        </Row>
        <Row
          label="Free up space now"
          hint={
            p.running || busy === "run"
              ? "Freeing up space…"
              : runFailed
                ? "Couldn't free up space. Try again."
                : p.last
                  ? `${p.last.files ? `Freed ${size(p.last.freed)}` : "Nothing needed to leave"} ${since(new Date(p.last.at).toISOString())}`
                  : "raea also does this by itself every hour."
          }
          tone={runFailed ? "fail" : undefined}
          testid="storage-run"
        >
          <Button disabled={!paid || busy !== null || p.running} onClick={() => void freeUp()} data-testid="storage-run-button">
            Free up space
          </Button>
        </Row>
      </Group>

      <Previews />

      {p.projects.length > 0 && (
        <Group label="Projects" testid="storage-projects" note={paid ? "Automatic: kept here until the storage limit, then the least used move to the cloud." : undefined}>
          {p.projects.map((x) => (
            <Row
              key={x.project}
              label={x.name}
              hint={
                <>
                  {osWords(`${size(x.here)} on this Mac`)}
                  {x.away > 0 && (
                    <>
                      {` · ${size(x.away)} only in the cloud · `}
                      {/* the files that left come back on their own when opened; this brings them all back now */}
                      <button type="button" className="underline" disabled={busy !== null} onClick={() => void bringBack(x.project)} data-testid={`storage-back-${x.project}`}>
                        {busy === `back:${x.project}` ? "Bringing back…" : "Bring back"}
                      </button>
                    </>
                  )}
                  {backFailed === x.project && <span className="tone-fail">{" "}Couldn't bring it back. Try again.</span>}
                </>
              }
              testid={`storage-project-${x.project}`}
              q="project where bring back cloud"
            >
              {paid && x.saved ? (
                <Segmented label={`Where ${x.name} lives`} value={x.mode} onChange={(v) => set({ project: x.project, mode: v })} options={MODES} testid={`storage-mode-${x.project}`} />
              ) : (
                <span className="v">{osWords("Only on this Mac")}</span>
              )}
            </Row>
          ))}
        </Group>
      )}

      <StorageUsage />

      <StorageOld asks={p.asks ?? []} changed={() => void ask({ op: "status" })} />
    </>
  )
}
