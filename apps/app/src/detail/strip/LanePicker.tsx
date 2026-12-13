// The one control in each track's gutter: its icon, which opens what the track can show (Shane 11-12: fewer buttons;
// "we can only make it tall or short, a simple icon toggle in the window; the point is mostly to change what
// information is shown, or, if options exist that we can run, to say I do want to see it if we don't have it yet").
// The menu lists the kinds this render has, then those it's eligible for with what working one out is called, then the
// plugins' lanes; its head names the track and holds the tall/short toggle.
import { DropdownMenu } from "radix-ui"
import BeatsIcon from "~icons/solar/music-note-2-linear"
import CaptionsIcon from "~icons/solar/text-square-linear"
import Check from "~icons/solar/check-read-linear"
import ChecksIcon from "~icons/solar/test-tube-linear"
import Maximize from "~icons/solar/maximize-square-minimalistic-linear"
import Minimize from "~icons/solar/minimize-square-minimalistic-linear"
import MotionIcon from "~icons/solar/pulse-2-linear"
import PictureIcon from "~icons/solar/video-frame-linear"
import ScenesIcon from "~icons/solar/clapperboard-linear"
import SoundIcon from "~icons/solar/soundwave-linear"
import SpectrumIcon from "~icons/solar/soundwave-square-linear"
import WordsIcon from "~icons/solar/subtitles-linear"
import { cn } from "@/lib/cn"
import { menu, menuRow } from "@/shell/rows"
import { ToolIcon } from "@/tools/icons"
import { Tip } from "@/ui/primitives"
import { isPluginKind, KIND_HINT, KIND_LABEL, MAKE, TRACK_KINDS, TRACK_LABEL, type Kind, type LaneKind, type PluginKind, type Track } from "./lanes"

export const KIND_ICON: Record<Kind, typeof PictureIcon> = {
  frames: PictureIcon,
  motion: MotionIcon,
  scenes: ScenesIcon,
  captions: CaptionsIcon,
  checks: ChecksIcon,
  sound: SoundIcon,
  spectrum: SpectrumIcon,
  beats: BeatsIcon,
  words: WordsIcon,
}

/** a plugin's lane, as the picker lists it (plugins/manifest.ts, point "lane") */
export interface PluginLaneInfo {
  kind: PluginKind
  title: string
  hint?: string
  icon?: string
  track: Track
  /** the plugin's own title */
  by: string
}

export const pluginKind = (plugin: string, id: string): PluginKind => `plugin:${plugin}#${id}`

/** a kind the track could show once it's worked out: running now, or failed with why */
export interface Makeable {
  kind: Kind
  running: boolean
  failed?: string
}

const Spinner = () => <span aria-hidden className="size-3 animate-spin rounded-full border-[1.5px] border-ink-4 border-t-ink-2" />

export function LanePicker({
  track,
  kind,
  have,
  makeable = [],
  plugins = [],
  tall,
  onPick,
  onMake,
  onTall,
}: {
  track: Track
  kind: LaneKind
  have: LaneKind[]
  makeable?: Makeable[]
  plugins?: PluginLaneInfo[]
  tall: boolean
  onPick: (k: LaneKind) => void
  onMake: (k: Kind) => void
  onTall: (tall: boolean) => void
}) {
  const mine = isPluginKind(kind) ? plugins.find((p) => p.kind === kind) : undefined
  const Built = isPluginKind(kind) ? undefined : KIND_ICON[kind]
  const icon = Built ? <Built /> : <ToolIcon name={mine?.icon ?? "widget"} />
  const label = mine ? mine.title : KIND_LABEL[kind as Kind]
  const hint = mine ? (mine.hint ?? `from ${mine.by}`) : KIND_HINT[kind as Kind]
  const name = TRACK_LABEL[track]
  const offered = plugins.filter((p) => p.track === track && have.includes(p.kind))
  const busy = makeable.some((m) => m.running)
  const Size = tall ? Minimize : Maximize
  return (
    <DropdownMenu.Root modal={false}>
      <Tip
        side="right"
        label={
          <span className="flex max-w-56 flex-col gap-0.5">
            <span>
              {label}: {hint}
            </span>
            <span className="text-ink-4">{name} · click for another</span>
          </span>
        }
      >
        <DropdownMenu.Trigger
          aria-label={`${name}: ${label}. Pick what it shows`}
          className="relative grid h-6 w-7 place-items-center rounded-md text-ink-3 outline-none transition-colors duration-150 hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent data-[state=open]:bg-selected data-[state=open]:text-ink [&_svg]:size-4"
          data-testid={`lane-pick-${track}`}
          data-kind={kind}
        >
          {icon}
          {/* something is being worked out for this track: it lands here when it's done */}
          {busy && <span className="absolute top-0.5 right-0.5 size-1.5 animate-pulse rounded-full bg-ink-2" data-testid={`lane-busy-${track}`} />}
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="start" sideOffset={4} collisionPadding={12} className={`${menu} min-w-44`}>
          <div className="flex h-7 items-center pr-0.5 pl-2">
            <DropdownMenu.Label className="flex-1 text-2xs text-ink-4">{name}</DropdownMenu.Label>
            {/* tall or short: kept open, so the lane is seen changing */}
            <DropdownMenu.Item
              aria-label={tall ? `Make the ${name.toLowerCase()} lane short` : `Make the ${name.toLowerCase()} lane tall`}
              title={tall ? "Short" : "Tall"}
              onSelect={(e) => {
                e.preventDefault()
                onTall(!tall)
              }}
              className="grid size-6 place-items-center rounded-md text-ink-3 outline-none data-[highlighted]:bg-hover data-[highlighted]:text-ink [&_svg]:size-3.5"
              data-testid={`lane-tall-${track}`}
              data-tall={tall || undefined}
            >
              <Size />
            </DropdownMenu.Item>
          </div>
          {TRACK_KINDS[track]
            .filter((k) => have.includes(k))
            .map((k) => {
              const I = KIND_ICON[k]
              return (
                <DropdownMenu.Item key={k} className={menuRow} onSelect={() => onPick(k)} data-testid={`lane-kind-${track}-${k}`} data-current={k === kind || undefined}>
                  <I />
                  <span className="flex-1">{KIND_LABEL[k]}</span>
                  {k === kind && <Check />}
                </DropdownMenu.Item>
              )
            })}
          {/* what this render doesn't have yet but can: a press works it out, and the lane shows it when it's done */}
          {makeable.map(({ kind: k, running, failed }) => {
            const I = KIND_ICON[k]
            const m = MAKE[k]!
            return (
              <DropdownMenu.Item
                key={k}
                className={cn(menuRow, "text-ink-3")}
                disabled={running}
                onSelect={(e) => {
                  e.preventDefault()
                  onMake(k)
                }}
                title={failed ? `It didn't work: ${failed}` : `${m.verb}: ${KIND_HINT[k]}`}
                data-testid={`lane-make-${track}-${k}`}
                data-running={running || undefined}
              >
                <I />
                <span className="flex-1">{KIND_LABEL[k]}</span>
                {running ? (
                  <span className="flex items-center gap-1.5 text-2xs text-ink-4">
                    {m.doing} <Spinner />
                  </span>
                ) : (
                  <span className="rounded-sm px-1 text-2xs text-ink-4 ring-1 ring-line-strong ring-inset">{failed ? "Try again" : m.verb}</span>
                )}
              </DropdownMenu.Item>
            )
          })}
          {/* the plugins' lanes, after the ones raea draws */}
          {offered.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-line" />}
          {offered.map((p) => (
            <DropdownMenu.Item key={p.kind} className={menuRow} onSelect={() => onPick(p.kind)} data-testid={`lane-kind-${track}-${p.kind}`} data-current={p.kind === kind || undefined} title={p.hint ? `${p.hint} (${p.by})` : p.by}>
              <ToolIcon name={p.icon ?? "widget"} />
              <span className="flex-1">{p.title}</span>
              {p.kind === kind && <Check />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
