// A picture clip's Stabilize and Auto cutout in its row (raea docs/timeline.feature TL7k, TL7l; CapCut's Basic and
// Cutout tabs). Picked, the host reads the clip's frames: it finds its shake (host/stabilise.ts) or mattes each frame
// with Apple's Vision (host/matte.ts), and the clip wears what it kept.
import { openBrush } from "./Brush"
import { HostPick } from "./HostPick"
import { MATTE_KINDS } from "./mattes"
import type { Clip } from "./sdk"
import { STEADY_LEVELS } from "./steadyLevels"

export function StabiliseControl({ clip, onStabilise }: { clip: Clip; onStabilise: (clip: Clip, level: string) => Promise<void> }) {
  const zoom = clip.props?.stabiliseZoom
  return (
    <HostPick
      value={typeof clip.props?.stabilise === "string" ? clip.props.stabilise : ""}
      none="not stabilised"
      options={STEADY_LEVELS}
      onPick={(l) => onStabilise(clip, l)}
      working="reading its shake…"
      label="stabilise"
      title="Stabilise: hold the picture steady against the camera's shake"
      testid="stabilise"
      after={typeof zoom === "number" && (
        <span className="tabular text-2xs text-ink-4" title="How much it is zoomed to keep the frame's edges out of sight">
          ×{zoom.toFixed(2)}
        </span>
      )}
    />
  )
}

/** Auto cutout's menu; with `brushes`, Brushed too (TL7m), which opens the clip's brush on the picture instead of
 *  asking the host at once. */
export function MatteControl({ clip, onMatte, brushes }: { clip: Clip; onMatte: (clip: Clip, kind: string) => Promise<void>; brushes?: boolean }) {
  return (
    <HostPick
      value={typeof clip.props?.matte === "string" ? clip.props.matte : ""}
      none="no cutout"
      options={brushes ? MATTE_KINDS : MATTE_KINDS.filter((k) => k.kind !== "brushed")}
      onPick={(k) => (k === "brushed" ? Promise.resolve(openBrush(clip)) : onMatte(clip, k))}
      working="cutting out…"
      label="cutout"
      title="Cutout: keep the person, the picture's subject, or what you brush over, and nothing behind"
      testid="matte"
    />
  )
}
