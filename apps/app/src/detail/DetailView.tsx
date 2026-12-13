import { motion } from "motion/react"
import { declaresTimeline, ItemTimeline } from "@/timeline/ItemTimeline"
import { timelineOn } from "@/timeline/WatchTimeline"
import { useEffect, useMemo, useRef, useState } from "react"
import { EDITS_SENT } from "./blocks/Review"
import { markSeen } from "@/feed/seen"
import Back from "~icons/solar/arrow-left-linear"
import NotesIcon from "~icons/solar/chat-round-line-linear"
import CanvasIcon from "~icons/solar/pallete-2-linear"
import CompareIcon from "~icons/solar/square-transfer-horizontal-linear"
import PlayerIcon from "~icons/solar/play-circle-linear"
import PointIcon from "~icons/solar/cursor-linear"
import StoryboardIcon from "~icons/solar/gallery-wide-linear"
import { cn } from "@/lib/cn"
import { SidePanel } from "@/ui/resize"
import { world } from "@/model/data"
import { authorOf, canPick, versionChain } from "@/model/rules"
import type { About, Item } from "@/model/types"
import { timecode } from "@/lib/format"
import { useNav } from "@/nav"
import { useStore } from "@/store"
import { useSettings } from "@/settings/store"
import { IconButton, Segmented, StatusGlyph, STATUS_LABEL, Tip } from "@/ui/primitives"
import { Detail } from "./context"
import { useDetailState } from "./state"
import { Rail, railTabs } from "./Rail"
import { Versions } from "./Versions"

/** the work an agent makes and the person directs: not the cards they answer in place (asks, critiques, boards) */
import { Ask } from "./views/Ask"
import { Artifact } from "./views/Artifact"
import { Listen } from "./views/Listen"
import { Look } from "./views/Look"
import { Play } from "./views/Play"
import { Playable } from "./views/Playable"
import { Read } from "./views/Read"
import { Scene } from "./views/Scene"
import { Test } from "./views/Test"
import { Watch } from "./views/Watch"
import { Whiteboard } from "./views/Whiteboard"
import { PluginFrame } from "@/plugins/PluginFrame"
import type { DockTool } from "@/tools/Dock"
import { isOn, offer } from "@/tools/model"
import { usePluginRun, usePluginTools } from "@/tools/PluginTool"
import { PluginItemView } from "@/plugins/PluginItemView"
import { ShareButton } from "@/share/ShareButton"
import { ExportButton } from "./blocks/MediaActions"
import { DownloadAll } from "./blocks/DownloadAll"
import { toolName, usage } from "@/lib/usage"

/** where an item is about in its composition: the sequence (else the composition) and the range, as a timecode */
function aboutLabel(a: About): string {
  const parts = [a.sequence ?? a.composition]
  if (a.range) parts.push(a.range[0] === a.range[1] ? timecode(a.range[0]) : `${timecode(a.range[0])}–${timecode(a.range[1])}`)
  return parts.join(" · ")
}

/** The stage's shared-element id (motion's layoutId) */
const stageId = (id: string) => `stage-${id}`

const LABELS: Record<string, string> = {
  review: "Player",
  compare: "Compare",
  point: "Point",
  canvas: "Canvas",
  storyboard: "Storyboard",
}

/** each template's icon, beside its name in the header (Shane 11-09) */
const ICONS: Record<string, typeof PlayerIcon> = { review: PlayerIcon, compare: CompareIcon, point: PointIcon, canvas: CanvasIcon, storyboard: StoryboardIcon }

/** Templates each type offers. The agent picks one when it posts; the person may switch. */
function templatesFor(item: Item, versions: number): string[] {
  switch (item.type) {
    case "watch":
      // Point was a template that only turned the Select tool on: the floating bar has Select, so it went (Shane 11-12)
      return versions > 1 ? ["review", "compare"] : ["review"]
    case "look":
      return [item.media.length > 1 ? "storyboard" : "canvas", ...(versions > 1 ? ["compare"] : [])]
    case "listen":
      return versions > 1 ? ["review", "compare"] : ["review"]
    default:
      return [item.component.template]
  }
}

/** An item opened inside the feed: the work on the left with one line under it for directing its agent, and the rail
 *  on the right (collapsible) for its review. */
/** (embedded: the work alone, with no header and no rail, in a place that has its own: raea cloud's review, v3) */
export function DetailView({ id, onBack, backTo = "the feed", embedded = false }: { id: string; onBack: () => void; backTo?: string; embedded?: boolean }) {
  const { byId } = useStore()
  const { open } = useNav()
  const item = byId.get(id)!
  // an item opened is seen, however it was reached (seen.ts), and counted in usage statistics by its type alone
  useEffect(() => markSeen([id]), [id])
  useEffect(() => usage({ name: "item_opened", type: item.type, template: item.component?.template }), [id])
  const { settings, set } = useSettings()
  // a review sent goes straight back to the feed where it was left (Shane 11-13: "when i send to my agent when
  // reviewing something make sure it takes me immediately back to where i was on my feed"): the feed stays mounted
  // under an open item, so its place is as it was
  const back = useRef(onBack)
  back.current = onBack
  useEffect(() => {
    const sent = (e: Event) => (e as CustomEvent<{ item: string }>).detail.item === id && back.current()
    window.addEventListener(EDITS_SENT, sent)
    return () => window.removeEventListener(EDITS_SENT, sent)
  }, [id])
  const versions = useMemo(() => versionChain(item, byId), [item, byId])
  const options = templatesFor(item, versions.length)
  const [template, setTemplate] = useState(options.includes(item.component.template) ? item.component.template : options[0])
  const base = useDetailState(item, versions)
  // plugins' tools on this kind of item (docs/ecosystem.feature EC7), last in the picture's toolbar: a panel tool
  // opens beside the item, a stage tool works on the picture itself (src/tools/PluginTool.tsx)
  const plugins = usePluginTools(item.type)
  const openTool = [...plugins.byId.entries()].find(([id, c]) => c.runs !== "stage" && base.tools.state.toggles[id])?.[1]
  const stageTool = base.tool?.startsWith("plugin:") ? (plugins.byId.get(base.tool) ?? null) : null
  const projectInfo = { id: item.project, name: world.projects.find((p) => p.id === item.project)?.name ?? item.project }
  const run = usePluginRun(stageTool?.runs === "stage" ? stageTool : null, {
    project: projectInfo,
    item,
    compose: (t) => {
      set("notesRail", true)
      base.compose.current?.(t)
    },
    done: () => base.setTool(null),
  })
  const pluginTools: DockTool[] = offer(plugins.specs, { live: true, three: false, parts: true, notes: true, moved: false, shows: item.type }).map((t) => ({
    ...t,
    on: isOn(base.tools.state, t),
    run: () => {
      // one panel open at a time
      if (t.kind === "toggle") for (const id of plugins.byId.keys()) if (id !== t.id && base.tools.state.toggles[id]) base.tools.setToggle(id, false)
      base.tools.press(t)
    },
  }))
  const ctx = { ...base, pluginTools, ...(stageTool ? { pluginRun: run } : {}) }
  const { tool, setTool, draft, setDraft, selected, setSelected } = ctx
  // a tool chosen, by its fixed name (usage statistics; a plugin's tool as "plugin")
  useEffect(() => void (tool && usage({ name: "action", action: `tool:${toolName(tool)}` })), [tool])
  const tabs = railTabs(item as Parameters<typeof railTabs>[0], canPick(item))
  const notesOpen = settings.notesRail
  const setNotesOpen = (open: boolean) => set("notesRail", open)
  const agent = authorOf(item, world)
  const openComments = (item.comments ?? []).filter((c) => !c.resolved && !c.sent).length
  // later versions: an older version can be opened from its newer one and back
  const later = [...byId.values()]
    .filter((i) => i.id !== item.id && versionChain(i, byId).some((v) => v.id === item.id))
    .sort((a, b) => versionChain(a, byId).length - versionChain(b, byId).length)
  const chain = [...versions, ...later]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      // a whiteboard's keys are Excalidraw's (its Escape deselects or ends a text edit, its letters pick tools)
      if (e.target instanceof Element && e.target.closest('[data-testid="whiteboard"]')) return
      // a popover or menu that closed on this key has had it: Escape closes one thing at a time
      if (e.defaultPrevented) return
      if (e.key === "Escape") {
        if (selected) setSelected(null)
        else if (tool || draft) {
          setTool(null)
          setDraft(undefined)
        } else if (!embedded) onBack()
      }
      // the tools' own keys (C, V, O, H, a plugin's) are the toolbar's (src/tools/Dock.tsx); P, Select's old key, still
      // reaches it where the view offers it and has no Pen (the picture's markup takes P, as in raea cloud's review)
      if (e.key === "p" && !e.metaKey && !e.ctrlKey && !document.querySelector('[data-tool="pen"]') && document.querySelector('[data-tool="pick"]:not([aria-disabled])')) setTool(tool === "pick" ? null : "pick")
      if (e.key === "n" && !e.metaKey && tabs.length) setNotesOpen(!notesOpen)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  // a pin dropped on the stage is written beside it (docs/review.feature R1a): the rail stays as it was

  const view = (() => {
    switch (item.type) {
      case "watch":
        return <Watch item={item} template={template} />
      case "look":
        return <Look item={item} template={template} />
      case "listen":
        return <Listen item={item} template={template} />
      case "play":
        return item.page ? <Playable item={item} page={item.page} /> : <Play item={item} />
      case "scene":
        return <Scene item={item} />
      case "read":
        return <Read item={item} />
      case "test":
        return <Test item={item} />
      case "artifact":
        return <Artifact item={item} />
      case "ask":
        return <Ask item={item} />
      case "whiteboard":
        return <Whiteboard item={item} />
      case "plugin":
        return <PluginItemView item={item} />
    }
  })()

  return (
    <Detail.Provider value={ctx}>
      <div className="flex h-full flex-col" data-testid={`detail-${item.id}`}>
        {/* three groups, read left to right: what this is (back, the title), where it stands (version, status, who made
            it: one quiet cluster in metadata ink, each part no louder than the next), and what to do with it (how to
            see it, the notes, Share). The title takes the room the two other groups leave; the rest never wraps or
            jostles (Shane 11-12: "the header is a total mess") */}
        {/* (11-15, the item full size: no rule under it, no icon for its type, which the work itself says, and no mark for
            who made it, whose feed it was opened from: their name is in the title's tooltip) */}
        {!embedded && <header data-drag-region className="flex h-12 shrink-0 items-center gap-2 pr-3 pl-2">
          <IconButton label={`Back to ${backTo}`} kbd="Esc" onClick={onBack} data-testid="back">
            <Back />
          </IconButton>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {/* a long title stops short and shows whole on hover, so the header's controls keep their room (Shane 11-09) */}
            <Tip label={[item.title, item.about[0] && `${item.about[0].composition} · ${aboutLabel(item.about[0])}`, agent && `by ${agent.name}`].filter(Boolean).join(" · ")} side="bottom">
              <h1 className="max-w-[16rem] min-w-0 truncate text-sm font-medium lg:max-w-[22rem] 2xl:max-w-[32rem]" data-testid="item-title">
                {item.title}
              </h1>
            </Tip>
            {/* where it stands, as glyphs: the words wait in each one's tooltip (feed rule: only what matters now is
                visible; Shane 11-12: "lots of text") */}
            <span className="ml-1 flex shrink-0 items-center gap-2" data-testid="item-meta">
              {chain.length > 1 && (
                <Versions
                  chain={chain}
                  current={item.id}
                  onOpen={open}
                  compare={
                    options.includes("compare")
                      ? {
                          on: template === "compare",
                          toggle: () => {
                            setTemplate(template === "compare" ? options.find((o) => o !== "compare")! : "compare")
                            setTool(null)
                            setDraft(undefined)
                          },
                        }
                      : undefined
                  }
                />
              )}
              <Tip label={STATUS_LABEL[item.status]} side="bottom">
                <span className="grid size-6 place-items-center rounded-md" aria-label={STATUS_LABEL[item.status]} data-testid="item-status">
                  <StatusGlyph status={item.status} />
                </span>
              </Tip>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {/* comparing with the version before is a row in the version menu (11-16; it was a button here, and before
                that two labelled segments, 11-15) */}
            {!options.includes("compare") && options.length > 1 && (
              <Segmented
                label="Template"
                value={template}
                marked={item.component.template}
                options={options.map((o) => ({ value: o, label: LABELS[o] ?? o, icon: ICONS[o] }))}
                onChange={(t) => {
                  setTemplate(t)
                  setTool(null)
                  setDraft(undefined)
                }}
              />
            )}
            {tabs.length > 0 && (
              <span className="ml-1 flex shrink-0 items-center">
                <IconButton label={notesOpen ? "Hide notes" : "Show notes"} kbd="N" active={notesOpen} onClick={() => setNotesOpen(!notesOpen)} data-testid="notes-toggle">
                  <NotesIcon />
                </IconButton>
                {!notesOpen && openComments > 0 && <span className="tabular -ml-0.5 font-mono text-2xs text-ink-3">{openComments}</span>}
              </span>
            )}
            {/* the edits waiting for the agent, and the file itself, go out from here (Shane 11-12: Export at the top) */}
            {item.type === "watch" && item.media[0]?.kind === "video" ? <ExportButton path={item.media[0].path} name={item.title} item={item.id} duration={item.duration} source={item.source} /> : <DownloadAll item={item} />}
            <ShareButton item={item} />
          </div>
        </header>}
        <div className="flex min-h-0 flex-1">
          <motion.div layoutId={stageId(item.id)} className="flex min-w-0 flex-1 flex-col" transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
            {view}
            {/* a timeline the item declares of its own data, edited where the item is read (TL0d) */}
            {timelineOn() && declaresTimeline(item) && <ItemTimeline item={item} />}
          </motion.div>
          {openTool && (
            <SidePanel id="plugin-tool" width={380} min={280} max={720} edge="left" label="Resize plugin tool" className="flex shrink-0 flex-col border-l border-line bg-side" aria-label={openTool.title} data-testid="plugin-tool-pane">
              <PluginFrame key={`${openTool.plugin}#${openTool.id}`} c={openTool} project={projectInfo} item={item} className="flex-1" stage={{ compose: (t) => (set("notesRail", true), ctx.compose.current?.(t)) }} />
            </SidePanel>
          )}
          {/* hidden, not unmounted: a half-written comment survives collapsing the rail */}
          <div className={cn("flex", (embedded || !notesOpen || !tabs.length) && "hidden")}>
            <Rail key={item.id} tabs={tabs} />
          </div>
        </div>
      </div>
    </Detail.Provider>
  )
}
