// A workspace's or channel's mark: its emoji or icon on its hue, or its name's first letter. One drawing everywhere
// (the sidebar, the switcher, the forms' preview), sized by `size`.
import { cn } from "@/lib/cn"
import type { Mark as MarkT } from "@/model/types"
import { Emoji3d, useEmoji3dCode } from "./Emoji3d"
import { MARK_ICONS } from "./marks"
import { hueVar } from "./primitives"
import { SolarSvg } from "./solar"

/** What a mark's 3D emoji is tinted to: its own colour ("#rrggbb", picked freely), its hue (tint: true), or nothing. */
export const tintOf = (mark?: MarkT) => (typeof mark?.tint === "string" ? mark.tint : mark?.tint ? mark.hue : undefined)

/** `bare`: the glyph without its ground, for a place that lays the hue itself (a rail tile's top: shell2/Shell.tsx) */
/** `fill`: how much of its hue its ground takes, in percent (the rail: the project open full, the rest faint) */
export function Mark({ mark, name, size = 20, className, bare, fill = 22 }: { mark?: MarkT; name: string; size?: number; className?: string; bare?: boolean; fill?: number }) {
  const Icon = mark?.icon ? MARK_ICONS[mark.icon] : undefined
  const tint = mark ? hueVar(mark.hue) : "var(--ink-3)"
  // raea's own 3D emoji where there is one (ui/Emoji3d.tsx), turned toward the pointer; the font's glyph otherwise
  const in3d = useEmoji3dCode(mark?.emoji)
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-md font-semibold", className)}
      style={{
        width: size,
        height: size,
        // an emoji fills most of its tile (Shane 11-15: "a bit bigger in their space"); a letter stays quieter
        fontSize: Math.round(size * (mark?.emoji ? 0.76 : 0.5)),
        lineHeight: 1,
        // the hue as a quiet ground with the glyph in full hue; no mark is the plain selected tile
        background: bare ? undefined : mark ? `color-mix(in oklab, ${tint} ${fill}%, transparent)` : "var(--color-selected)",
        color: tint,
      }}
    >
      {in3d ? (
        // the atlas's cells leave the emoji a margin, so the picture is drawn a little past the glyph's size
        <Emoji3d code={in3d} size={Math.round(size * 0.94)} tint={tintOf(mark)} />
      ) : (
        mark?.emoji ??
        (Icon ? (
          <Icon style={{ width: size * 0.6, height: size * 0.6 }} />
        ) : mark?.svg ? (
          <SolarSvg body={mark.svg} size={Math.round(size * 0.6)} />
        ) : (
          name.trim().charAt(0).toUpperCase() || "?"
        ))
      )}
    </span>
  )
}
