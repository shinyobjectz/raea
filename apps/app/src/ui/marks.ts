// The icons a mark can be (ui/Mark.tsx, form/MarkField.tsx): a short set for what workspaces and channels are about,
// from the Solar set the app already draws with. Keys are what's stored.
import type { ComponentType, SVGProps } from "react"
import Bag from "~icons/solar/bag-linear"
import Bolt from "~icons/solar/bolt-linear"
import Box from "~icons/solar/box-linear"
import Camera from "~icons/solar/camera-linear"
import Chart from "~icons/solar/chart-linear"
import Clapper from "~icons/solar/clapperboard-play-linear"
import Crown from "~icons/solar/crown-linear"
import Cup from "~icons/solar/cup-hot-linear"
import Doc from "~icons/solar/document-linear"
import Fire from "~icons/solar/fire-linear"
import Flag from "~icons/solar/flag-linear"
import Folder from "~icons/solar/folder-linear"
import Gamepad from "~icons/solar/gamepad-linear"
import Globe from "~icons/solar/globus-linear"
import Heart from "~icons/solar/heart-linear"
import Home from "~icons/solar/home-2-linear"
import Leaf from "~icons/solar/leaf-linear"
import Bulb from "~icons/solar/lightbulb-linear"
import Magic from "~icons/solar/magic-stick-3-linear"
import Mic from "~icons/solar/microphone-linear"
import Music from "~icons/solar/music-note-linear"
import Palette from "~icons/solar/pallete-2-linear"
import Pen from "~icons/solar/pen-linear"
import Rocket from "~icons/solar/rocket-linear"
import Shop from "~icons/solar/shop-linear"
import Star from "~icons/solar/star-linear"
import Team from "~icons/solar/users-group-rounded-linear"
import Video from "~icons/solar/video-frame-linear"

export const MARK_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  folder: Folder,
  video: Video,
  clapper: Clapper,
  camera: Camera,
  gamepad: Gamepad,
  music: Music,
  mic: Mic,
  palette: Palette,
  pen: Pen,
  doc: Doc,
  chart: Chart,
  shop: Shop,
  bag: Bag,
  team: Team,
  home: Home,
  globe: Globe,
  rocket: Rocket,
  bulb: Bulb,
  magic: Magic,
  star: Star,
  heart: Heart,
  crown: Crown,
  flag: Flag,
  fire: Fire,
  bolt: Bolt,
  leaf: Leaf,
  cup: Cup,
  box: Box,
}

/** The eight hues, by index (index.css --a0..--a7), as agents use them. */
export const HUES = [0, 1, 2, 3, 4, 5, 6, 7] as const
