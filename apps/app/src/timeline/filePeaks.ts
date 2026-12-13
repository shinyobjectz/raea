// How loud the project's own files are (a sound track's clips, a sound or footage added from Media), read on the
// host once a file (host/assets.ts assetPeaks) and kept for the sitting, so each clip of a file draws its own stretch
// of it (docs/timeline.feature TL1c).
import { useEffect, useState } from "react"
import { workspaceNameOf } from "@/model/workspace"
import { type Clip, speedOf } from "./sdk"
import type { Span } from "./Views"

export const PEAKS_PER_SECOND = 10

const kept = new Map<string, Promise<number[] | null>>()

/** The file's loudness, one value 0..1 a tenth of a second; null when the host can't read it (asked again later). */
export function filePeaks(project: string, file: string): Promise<number[] | null> {
  const key = `${project}\0${file}`
  let got = kept.get(key)
  if (!got) {
    got = fetch("/host/asset-peaks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, path: file, fps: PEAKS_PER_SECOND }) })
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
      .then((v) => (Array.isArray(v) ? (v as number[]) : null))
      .catch(() => null)
      .then((v) => (v || kept.delete(key), v))
    kept.set(key, got)
  }
  return got
}

/** Each file's loudness as it arrives, by the path it was asked by. */
export function useFilePeaks(project: string | undefined, files: string[]): Record<string, number[]> {
  const [got, setGot] = useState<Record<string, number[]>>({})
  const key = [...new Set(files)].sort().join("\n")
  useEffect(() => {
    if (!project || !key) return
    let live = true
    for (const f of key.split("\n")) void filePeaks(project, f).then((p) => live && p && setGot((g) => (g[f] === p ? g : { ...g, [f]: p })))
    return () => void (live = false)
  }, [project, key])
  return got
}

/** The stretch of its file a clip plays, as fractions of the file: from how far in it starts, for as long as its
 *  length at its speed. */
export function fileSpan(c: Clip, fps: number, peaks: number[]): Span {
  const seconds = Math.max(1 / PEAKS_PER_SECOND, peaks.length / PEAKS_PER_SECOND)
  const from = (c.in ?? 0) / fps
  return { from: from / seconds, to: (from + (c.length * speedOf(c)) / fps) / seconds }
}
