import { useEffect, useState } from "react"
import { DropdownMenu } from "radix-ui"
import Download from "~icons/solar/download-minimalistic-linear"
import Folder from "~icons/solar/folder-open-linear"
import More from "~icons/solar/menu-dots-linear"
import TimelineIcon from "~icons/solar/clapperboard-edit-linear"
import Close from "~icons/solar/close-circle-linear"
import { WEB } from "@/host"
import { exportSpan, setRange, useRange } from "@/timeline/range"
import { ExportDialog } from "./ExportDialog"
import { exportToCapcut } from "@/lib/capcut"
import { menu, menuRow } from "@/shell/rows"
import { Button, IconButton } from "@/ui/primitives"
import { osWords } from "@/lib/machine"

// A finished video's own file, from its item (Shane 11-10: "videos in the feed dont have an export button or open
// file location in finder or explorer"). Export sits in the item's header beside Share (Shane 11-12: "put export at
// the top header not the bottom") and opens the Export window (Shane 11-16), where the file is saved, downloaded,
// shown, posted or made again. The rest of what can be done with the file (a CapCut draft of its composition, its folder in Finder,
// File Explorer or Files with it selected: host/media-file.ts) waits behind one ⋯ on the timeline's row.

const post = (b: object) =>
  fetch("/host/media-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => {
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be done")
    return r.json() as Promise<{ manager?: string; file?: string; cancelled?: boolean }>
  })

let manager: Promise<string> | undefined
const managerName = () => (manager ??= post({ how: "where" }).then((r) => r.manager ?? "Finder", () => "Finder"))


/** m:ss.s, as the Export button says a range's ends */
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0").replace(/\.0$/, "")}`

/** Export: opens the Export window (ExportDialog.tsx: the file, platforms, export again). `item` and `duration`: the
 *  range marked on its timeline (docs/timeline.feature TL2f, CapCut's In and Out) is what Save as and Download take,
 *  and the button says so, with a × to export the whole film again. `source`: the composition it was rendered from. */
export function ExportButton({ path, name, item, duration, source }: { path: string; name: string; item?: string; duration?: number; source?: string }) {
  const [open, setOpen] = useState(false)
  // (with no length known, no range: the whole file; on the web the file downloads whole, cutting a span is the host's)
  const span = exportSpan(useRange(item), duration ?? 0)
  const cut = WEB ? undefined : span
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Button onClick={() => setOpen(true)} title={cut ? `Export ${clock(cut[0])} to ${clock(cut[1])} of this video (the range marked on its timeline), post it, or export it again` : "Save, download, post or export this video again"} data-testid="media-export" data-range={cut?.join("-")}>
        <Download /> {cut ? `Export ${clock(cut[0])}–${clock(cut[1])}` : "Export"}
      </Button>
      {cut && item && (
        <IconButton label={osWords("Export the whole video again (clear the range, ⌥X)")} onClick={() => setRange(item, undefined)} data-testid="media-range-clear" className="-ml-1.5 size-5 [&_svg]:size-3">
          <Close />
        </IconButton>
      )}
      {open && <ExportDialog open onOpenChange={setOpen} item={item ?? ""} path={path} name={name} source={source} range={cut} onClearRange={item ? () => setRange(item, undefined) : undefined} />}
    </span>
  )
}

/** ⋯: the file's other doors. `source`: the composition the video was rendered from, when there is one: CapCut gets
 *  that, as a draft (lib/capcut.ts). Nothing on the web, which has no file manager or CapCut to open. */
export function MoreMenu({ path, name, source }: { path: string; name: string; source?: string }) {
  if (WEB) return null
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton label="More: its folder, a CapCut draft" data-testid="media-more" className="data-[state=open]:bg-selected data-[state=open]:text-ink">
          <More />
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="end" sideOffset={6} collisionPadding={12} className={menu}>
          <MoreItems path={path} name={name} source={source} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** The file's other doors as rows, for a menu that holds them with more (a film's timeline: its one ⋯, 11-16). */
export function MoreItems({ path, name, source }: { path: string; name: string; source?: string }) {
  const [fm, setFm] = useState("Finder")
  useEffect(() => {
    if (!WEB) void managerName().then(setFm)
  }, [])
  if (WEB) return null
  const reveal = () => void post({ path, how: "reveal" }).catch(() => undefined)
  return (
    <>
      {source && (
        <DropdownMenu.Item className={menuRow} onSelect={() => void exportToCapcut(source, name)} data-testid="media-capcut">
          <TimelineIcon /> To CapCut
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Item className={menuRow} onSelect={reveal} data-testid="media-reveal">
        <Folder /> Show in {fm}
      </DropdownMenu.Item>
    </>
  )
}
