// The view's own toolbar (raea docs/scene-feed.feature SF2e): how a drag moves through the scene, apart from the
// tools that act on it. It stands on the stage's right edge, across from the tools; each control says its shortcut
// in its tooltip, since most of moving around is done without ever pressing one of these (a drag, Shift-drag, the
// wheel, the arrows).
import FrameIcon from "~icons/solar/target-linear"
import HomeIcon from "~icons/solar/videocamera-record-linear"
import OrbitIcon from "~icons/solar/restart-linear"
import PanIcon from "~icons/solar/move-linear"
import ZoomIcon from "~icons/solar/maximize-square-minimalistic-linear"
import { Dock, type DockTool } from "@/tools/Dock"
import type { Nav } from "./Inspector"

export function NavBar({ nav, onNav, live, moved, onFrame, onHome }: { nav: Nav; onNav: (n: Nav) => void; live: boolean; /** the view is off the scene's own camera */ moved: boolean; onFrame: () => void; onHome: () => void }) {
  const why = live ? undefined : "Works once the scene is live in the raea app"
  const mode = (id: Nav, title: string, hint: string, key: string, glyph: DockTool["glyph"]): DockTool => ({ id: `nav-${id}`, title, hint, kind: "mode", group: "point", key, icon: "", glyph, on: nav === id, run: () => onNav(id), ...(why && { disabled: true, why }) })
  const tools: DockTool[] = [
    mode("orbit", "Orbit", "A drag turns the view about what it looks at. The arrow keys walk; Page Up and Page Down rise and sink.", "1", <OrbitIcon />),
    mode("pan", "Pan", "A drag slides the view. Shift-drag (or the middle button) does it from any mode.", "2", <PanIcon />),
    mode("zoom", "Zoom", "A drag up or down moves in and out. Scrolling does it from any mode.", "3", <ZoomIcon />),
    { id: "nav-frame", title: "Frame", hint: "Onto the picked part; with nothing picked, onto the whole scene. A double click does it too.", kind: "action", group: "view", key: "f", icon: "", glyph: <FrameIcon />, on: false, run: onFrame, ...(why && { disabled: true, why }) },
    { id: "nav-home", title: "Scene's camera", hint: "Back to the camera the scene was written with: the shot as its author framed it.", kind: "action", group: "view", key: "0", icon: "", glyph: <HomeIcon />, on: false, run: onHome, ...((why || !moved) && { disabled: true, why: why ?? "It's on the scene's own camera" }) },
  ]
  return <Dock tools={tools} side className="left-auto right-3" />
}
