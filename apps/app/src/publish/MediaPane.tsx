import { useState } from "react"
import { motion } from "motion/react"
import { cn } from "@/lib/cn"
import Danger from "~icons/solar/danger-triangle-linear"
import { timecode } from "@/lib/format"
import { Segmented } from "@/ui/primitives"
import { aspectName } from "./client"
import { Logo } from "./Logo"
import type { Source } from "./sources"
import type { Zone } from "./specs"

// The render being published, with how each network will frame it: a guide for 9:16, 1:1 or 16:9 dims what that
// shape would cut; a network's safe zone shades where its buttons and caption sit over the video (inside the guide's
// box when one is on), and the chosen networks' reminders are listed under it.

export interface SafeZone { network: string; title: string; zone: Zone }

type Guide = "none" | "9:16" | "1:1" | "16:9"
const RATIO: Record<Exclude<Guide, "none">, number> = { "9:16": 9 / 16, "1:1": 1, "16:9": 16 / 9 }

export function MediaPane({ source, warnings, zones = [], onShape }: { source: Source; warnings: string[]; zones?: SafeZone[]; onShape?: (aspect: number, duration: number) => void }) {
  const [safe, setSafe] = useState<string>("none")
  const zone = zones.find((z) => z.network === safe)
  // a library or Drive video says its shape and length once it loads
  const [meta, setMeta] = useState<{ aspect: number; duration: number } | null>(null)
  const aspect = source.aspect ?? meta?.aspect ?? 16 / 9
  const duration = source.duration ?? meta?.duration ?? 0
  const [guide, setGuide] = useState<Guide>("none")
  const g = guide === "none" ? null : RATIO[guide]
  // the guide's box inside the frame: full height when it's narrower than the video, full width when wider
  const box = g === null ? null : g < aspect ? { width: `${(g / aspect) * 100}%`, height: "100%" } : { width: "100%", height: `${(aspect / g) * 100}%` }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-stage" data-testid="publish-media">
      {/* sized as the feed's Frame is (container units, not a percentage height), so the desktop window lays it out too */}
      <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden [container-type:size]">
        {/* the poster picked in the step before grows into this frame (SourcePicker's layoutId) */}
        <motion.div layoutId={`pick-${source.key}`} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }} className="relative overflow-hidden rounded-xl" style={{ width: `min(100cqw - 4rem, (100cqh - 4rem) * ${aspect})`, aspectRatio: String(aspect) }}>
          <video
            src={source.video}
            poster={source.poster}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (!v.videoWidth) return
              const m = { aspect: v.videoWidth / v.videoHeight, duration: v.duration }
              setMeta(m)
              onShape?.(m.aspect, m.duration)
            }}
            controls playsInline loop preload="auto" className="size-full bg-black object-contain" data-testid="publish-player" />
          {(box || zone) && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center" data-testid="publish-guide" data-text={guide}>
              <div className={cn("relative", box && "border border-white/70 shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]")} style={box ?? { width: "100%", height: "100%" }}>
                {zone && <ZoneBands zone={zone} />}
              </div>
            </div>
          )}
        </motion.div>
      </div>
      <div className="flex shrink-0 items-center gap-4 border-t border-line px-6 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-ink-2">{source.title}</div>
          <div className="mt-0.5 font-mono text-2xs text-ink-4">
            {source.where} · {duration ? `${timecode(duration)} · ` : ""}{aspectName(aspect)}
          </div>
        </div>
        {zones.length > 0 && (
          <select
            value={safe}
            onChange={(e) => setSafe(e.target.value)}
            aria-label="Safe zone"
            className="h-7 rounded-md border border-line-strong bg-raised px-2 text-xs text-ink-2 outline-none focus:border-accent"
            data-testid="publish-safe"
          >
            <option value="none">No safe zone</option>
            {zones.map((z) => <option key={z.network} value={z.network}>{z.title} safe zone</option>)}
          </select>
        )}
        <Segmented
          label="Framing guide"
          value={guide}
          onChange={setGuide}
          testid="publish-framing"
          options={[
            { value: "none", label: "Off" },
            { value: "9:16", label: "9:16" },
            { value: "1:1", label: "1:1" },
            { value: "16:9", label: "16:9" },
          ]}
        />
      </div>
      {warnings.length > 0 && (
        <ul className="shrink-0 space-y-1.5 border-t border-line px-6 py-3" data-testid="publish-warnings">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-2xs leading-4 text-ink-3">
              <Danger className="mt-px size-3.5 shrink-0 text-ink-4" />
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}


/** Where a network's own interface sits over the frame: the top row, the caption area, the buttons on the right. */
function ZoneBands({ zone: { network, title, zone: z } }: { zone: SafeZone }) {
  const band = "absolute bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.16)_0_2px,transparent_2px_8px)] bg-black/35"
  return (
    <div className="absolute inset-0" data-testid="publish-safe-zone" data-text={network}>
      <div className={band} style={{ left: 0, right: 0, top: 0, height: `${z.top * 100}%` }} />
      <div className={band} style={{ left: 0, right: 0, bottom: 0, height: `${z.bottom * 100}%` }} />
      <div className={band} style={{ right: 0, top: `${z.top * 100}%`, bottom: `${z.bottom * 100}%`, width: `${z.right * 100}%` }} />
      <div className={band} style={{ left: 0, top: `${z.top * 100}%`, bottom: `${z.bottom * 100}%`, width: `${z.left * 100}%` }} />
      <span className="absolute top-2 left-2 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-2xs text-white">
        <Logo network={network} mono color="#fff" className="size-3" /> {title} covers the shaded parts
      </span>
    </div>
  )
}
