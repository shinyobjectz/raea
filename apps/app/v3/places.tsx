// raea.app's own pages in v3's rail (docs/app-v3.md phase 2): Publishing, Connections and the app's Settings, today's
// React views mounted into the dashboard's #view by @raea/ui's adapter, on the same DOM the dashboard draws on. Their
// stylesheet (src/index.css) is confined to the .dk-place box by the build (scope.ts) and drawn in the dashboard's light
// palette (places.css). Each page gets the providers main.tsx gives the whole v2 app.
import "../blitz/globals"
import "../src/index.css"
import "./places.css"
import { StrictMode, useEffect, useState, type ReactNode } from "react"
import { mount } from "@raea/ui/react"
import { Hardware } from "../src/hardware/Hardware"
import { PluginsView } from "../src/plugins/PluginsView"
import { InDesk } from "../src/plugins/data"
import { SettingsView } from "../src/settings/SettingsView"
import { AllSections, DETAILS, SECTIONS, SettingsPart, type PartId } from "../src/settings/parts"
import { SettingsProvider } from "../src/settings/store"
import { StoreProvider } from "../src/store"
import { CompositionEditor } from "@/compositions/CompositionEditor"
import { DetailView } from "../src/detail/DetailView"
import { ReviewPins, reviewHandoff } from "../src/detail/blocks/handoff"
import { world } from "../src/model/data"
import type { Item, MediaKind } from "../src/model/types"
import { UpdatePrompt } from "./UpdatePrompt"
import { Onboarding } from "../src/onboarding/Onboarding"
import { Community } from "../src/onboarding/Community"
import { Tour } from "../src/onboarding/Tour"

function Providers({ children }: { children: ReactNode }) {
  return (
    <StrictMode>
      <SettingsProvider>
        <Hardware>
          <StoreProvider>{children}</StoreProvider>
        </Hardware>
      </SettingsProvider>
    </StrictMode>
  )
}

// (Publishing isn't a page of its own any more, 11-25: a post is its project's delivery, made at the project's Publish
// stop and shown on its card in Done, by raea cloud's dashboard itself: board-simple/publishcard.js. Connections,
// where its accounts are connected, stays.)
/** the app's own settings in v2's layout (a list of sections beside one), for an old #/app link */
const APP_SECTIONS = ["account", "plan", "sharing", "general", "storage", "debugging"] as const satisfies readonly import("../src/settings/SettingsView").SectionId[]
/** the app's parts of the one Settings (11-26): raea cloud's Settings page (settings.js) mounts each into its own
 *  section or detail page as "settings:<id>" */
const SETTINGS_PARTS = Object.fromEntries(
  [...SECTIONS.filter((s) => s !== "workspace"), ...DETAILS].map((id) => [`settings:${id}`, () => <SettingsPart id={id as PartId} />]),
) as Record<string, () => ReactNode>

const PAGES: Record<string, () => ReactNode> = {
  // everything raea connects to (11-26, Shane: "its vanilla and not showcasing the full library of desktop
  // connections"): v2's Plugins page, the AIs, storage, networks, generation and compute, and plugins of your own
  connections: () => (
    <div className="h-full" data-testid="dk-connections">
      <InDesk.Provider value={true}>
        <PluginsView />
      </InDesk.Provider>
    </div>
  ),
  // the app's settings; the workspace's are raea cloud's own #/settings. Agents, Feeds and Projects are raea cloud's pages
  // in v3, and Connections has its own
  settings: () => <SettingsView inPage base="#/app" only={[...APP_SECTIONS]} />,
  // every part one after another, for a dashboard from before the parts (one release)
  "settings-flat": () => <AllSections />,
  ...SETTINGS_PARTS,
}

// what the pages put straight in <body> (Radix's menus, popovers and dialogs, tooltips) is outside their box, so it's
// marked as one of them while a page is open, and gets their styles: a top-level element that is Radix's (a popper's
// wrapper, a focus guard, a dialog's layer: data-state) or a tooltip. The dashboard's own (its menus, sheets, toasts)
// carry none of those, but for Ideate's own <dialog>, which keeps its state in data-state: Radix never draws a native
// <dialog>, so one is never taken (marked, Ideate's header and sidebar lost their layout to the pages' reset, 11-25).
let open = 0
const portal = (n: Node): n is Element =>
  n.nodeType === 1 && (n as Element).matches("[data-radix-popper-content-wrapper], [data-radix-focus-guard], [data-state]:not(dialog), [role=tooltip], [data-dk-portal]")
new MutationObserver((recs) => {
  if (!open) return
  for (const r of recs) for (const n of r.addedNodes) if (portal(n) && !n.classList.contains("dk-place")) n.classList.add("dk-place")
}).observe(document.body, { childList: true })

/** a page drawn into el (the dashboard's #view); its unmount, or undefined for a page there isn't */
export function mountPlace(name: string, el: Element): (() => void) | undefined {
  const page = PAGES[name]
  if (!page) return undefined
  const box = document.createElement("div")
  box.className = "dk-place"
  box.setAttribute("data-testid", `dk-place-${name}`)
  el.replaceChildren(box)
  // the box's id on the wire: mount() with none would mount over the whole page (its default is the root)
  const wid = (box as Element & { __wid?: number }).__wid
  if (wid === undefined) throw new Error(`raea.app's ${name} page has nowhere to draw (its box isn't on the page)`)
  open++
  const off = mount(<Providers>{page()}</Providers>, wid, { dom: true })
  return () => {
    off()
    box.remove()
    open--
  }
}

/** a review's file in raea.app's editors (docs/app-v3.md phase 2): today's item view (its timeline for a video, its
 *  picture and sound views), over the whole window until Back. `path` is the file's under the feed's media folder (the
 *  host linked it there: host/cloud.ts editable), so the editors read it as they read a feed item's */
export function openItem(o: { path: string; name: string; kind: string }): () => void {
  const kind: MediaKind = o.kind === "video" ? "video" : o.kind === "audio" ? "audio" : "image"
  const id = `v3-${o.path}`
  const base = { id, title: o.name, project: "", status: "seen", about: [], when: new Date().toISOString(), notes: [], connection: "", component: { template: "review" }, media: [{ library: "l-renders", path: o.path, kind, storage: "local", raeaMade: false }] }
  const item = (kind === "video" ? { ...base, type: "watch", duration: 0 } : kind === "audio" ? { ...base, type: "listen", duration: 0 } : { ...base, type: "look" }) as Item
  return openLayer(item)
}

/** what `raea show` posted (the host's item: host/local-cloud/shown.ts viewOf), as v2's feed opened it: its player, game,
 *  scene, page, questions or board, with its notes rail, over the whole window until Back */
export const openShown = (item: Shown): (() => void) => openLayer(item)

/** what a session showed: a feed item, or a composition of its project's (its editor; host/local-cloud/shown.ts viewOf) */
type ShownComposition = { type: "composition"; id: string; title: string; project: string; root: string }
export type Shown = Item | ShownComposition
const isComposition = (s: Shown): s is ShownComposition => (s as { type: string }).type === "composition"

// the view in the review's stage: put away while a layer covers it, and back when the layer closes. The window has one
// engine stage (a composition, a game, a scene): the layer's view over it played with no picture (11-24)
let staged: { away(): void; back(): void } | null = null

/** the same, in a place that has its own header and notes: the review's stage */
export function mountShown(item: Shown, el: Element): () => void {
  if (!isComposition(item)) have(item)
  const box = document.createElement("div")
  box.className = "dk-place"
  box.setAttribute("data-testid", "dk-place-item")
  el.replaceChildren(box)
  const wid = (box as Element & { __wid?: number }).__wid
  if (wid === undefined) throw new Error("the item has nowhere to draw")
  open++
  const handoff = reviewHandoff(item.id)
  const draw = () =>
    mount(
      <Providers>
        {isComposition(item) ? (
          <CompositionEditor project={item.project} id={item.id} root={item.root} embedded />
        ) : (
          // a pin dropped on it is written in the review's own composer, beside the stage (detail/blocks/handoff.tsx)
          <ReviewPins.Provider value={handoff}>
            <DetailView id={item.id} onBack={() => {}} embedded />
          </ReviewPins.Provider>
        )}
      </Providers>,
      wid,
      { dom: true },
    )
  let off: (() => void) | null = draw()
  const mine = {
    away: () => {
      off?.()
      off = null
    },
    back: () => void (off ??= draw()),
  }
  staged = mine
  return () => {
    if (staged === mine) staged = null
    mine.away()
    box.remove()
    open--
  }
}

// the store starts from the world's items (store.tsx): it's there when the view mounts
function have(item: Item) {
  const at = world.items.findIndex((i) => i.id === item.id)
  if (at < 0) world.items.unshift(item)
  else world.items[at] = item
}

function openLayer(item: Shown): () => void {
  if (!isComposition(item)) have(item)
  const layer = document.createElement("div")
  layer.className = "dk-place dk-editor"
  layer.setAttribute("data-testid", "dk-editor")
  document.body.appendChild(layer)
  const wid = (layer as Element & { __wid?: number }).__wid
  if (wid === undefined) throw new Error("raea.app's editor has nowhere to draw")
  open++
  const under = staged
  under?.away()
  let off = () => {}
  const close = () => {
    off()
    layer.remove()
    open--
    if (under && under === staged) under.back()
  }
  off = mount(
    <Providers>
      {isComposition(item) ? <CompositionEditor project={item.project} id={item.id} root={item.root} onBack={close} /> : <DetailView id={item.id} onBack={close} backTo="the review" />}
    </Providers>,
    wid,
    { dom: true },
  )
  return close
}

/** onboarding as v2 had it (src/onboarding: the way in, a signed-in raea account, then this computer's AI and its
 *  look; About you, Connect and the plan on raea.io), over the dashboard until it reaches the app; then what it keeps
 *  over the app (the Pro card, raea's tour and Discord once, the tour again from Settings). Its layer covers the window only while a step shows. */
export function onboarding(): void {
  const layer = document.createElement("div")
  layer.className = "dk-place dk-onboarding"
  layer.setAttribute("data-testid", "dk-onboarding")
  document.body.appendChild(layer)
  const wid = (layer as Element & { __wid?: number }).__wid
  if (wid === undefined) return void layer.remove()
  open++
  mount(
    <Providers>
      <Onboarding v3>
        <InApp on={(yes) => layer.classList.toggle("dk-onboarding", !yes)} />
      </Onboarding>
      <Tour />
      <Community />
    </Providers>,
    wid,
    { dom: true },
  )
}

/** drawn by onboarding once it's the app's turn (its children): the layer stops covering the dashboard */
function InApp({ on }: { on: (inApp: boolean) => void }) {
  useEffect(() => (on(true), () => on(false)), [on])
  return null
}

/** a newer raea waiting to be installed (UpdatePrompt.tsx), over the dashboard from here on */
export function updates(): void {
  const layer = document.createElement("div")
  layer.className = "dk-place dk-updates"
  layer.setAttribute("data-testid", "dk-updates")
  document.body.appendChild(layer)
  const wid = (layer as Element & { __wid?: number }).__wid
  if (wid === undefined) return void layer.remove()
  open++
  mount(
    <Providers>
      <UpdatePrompt />
    </Providers>,
    wid,
    { dom: true },
  )
}
