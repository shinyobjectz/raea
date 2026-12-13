// The tools' icons by name: the built-in tools' (model.ts BUILT_IN) and the ones a plugin's tool can name
// (plugins/manifest.ts TOOL_ICONS). Solar, linear, as the rest of the app.
import type { ComponentType, SVGProps } from "react"
import Camera from "~icons/solar/camera-linear"
import Comment from "~icons/solar/chat-round-line-linear"
import Crop from "~icons/solar/crop-linear"
import Cursor from "~icons/solar/cursor-linear"
import Eye from "~icons/solar/eye-linear"
import Magic from "~icons/solar/magic-stick-linear"
import Palette from "~icons/solar/palette-linear"
import Pen from "~icons/solar/pen-linear"
import Pin from "~icons/solar/map-point-linear"
import Pipette from "~icons/solar/pipette-linear"
import Orbit from "~icons/solar/refresh-linear"
import Home from "~icons/solar/restart-linear"
import Ruler from "~icons/solar/ruler-linear"
import Scissors from "~icons/solar/scissors-linear"
import Outlines from "~icons/solar/square-dashed-linear"
import Sun from "~icons/solar/sun-linear"
import Target from "~icons/solar/target-linear"
import Text from "~icons/solar/text-field-linear"
import Widget from "~icons/solar/widget-4-linear"

export const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  cursor: Cursor,
  orbit: Orbit,
  comment: Comment,
  outlines: Outlines,
  home: Home,
  ruler: Ruler,
  pen: Pen,
  pipette: Pipette,
  magic: Magic,
  crop: Crop,
  text: Text,
  target: Target,
  camera: Camera,
  palette: Palette,
  scissors: Scissors,
  sun: Sun,
  eye: Eye,
  pin: Pin,
  widget: Widget,
}

export function ToolIcon({ name }: { name: string }) {
  const I = ICONS[name] ?? Widget
  return <I aria-hidden />
}
