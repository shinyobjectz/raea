import { useEffect, useState } from "react"
import Download from "~icons/solar/download-minimalistic-linear"
import { WEB } from "@/host"
import type { Item } from "@/model/types"
import { Button } from "@/ui/primitives"

// Download in the header of an item that isn't a film (a film's is in its Export window): its files go straight into
// Downloads, all of them at once when there are several. A tester, 11-16: the previews "don't let you download all at
// once", and "a clear download button for anyone that doesn't know it's in a Finder".

const DOWNLOADS = new Set<Item["type"]>(["look", "listen", "scene", "watch"])

const post = <T,>(route: string, b: object) =>
  fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => {
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be downloaded")
    return r.json() as Promise<T>
  })

export function DownloadAll({ item }: { item: Item }) {
  const files = DOWNLOADS.has(item.type) ? item.media.filter((m) => m.path) : []
  const [said, setSaid] = useState<string>()
  useEffect(() => setSaid(undefined), [item.id])
  if (WEB || !files.length) return null
  const many = files.length > 1
  const go = async () => {
    setSaid(many ? `Downloading ${files.length}…` : "Downloading…")
    let last = ""
    for (const [i, m] of files.entries()) {
      try {
        last = (await post<{ file?: string }>("/host/media-file", { path: m.path, how: "download", name: many ? `${item.title} ${i + 1}` : item.title })).file ?? ""
      } catch (e) {
        return setSaid((e as Error).message)
      }
    }
    setSaid(many ? `${files.length} files in Downloads` : `In Downloads: ${last.split(/[\\/]/).pop()}`)
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      {said && (
        <span className="truncate text-2xs text-ink-3" data-testid="download-said">
          {said}
        </span>
      )}
      <Button onClick={() => void go()} title={many ? `Save all ${files.length} files in Downloads` : "Save a copy in Downloads"} data-testid="download-all">
        <Download /> {many ? `Download all ${files.length}` : "Download"}
      </Button>
    </span>
  )
}
