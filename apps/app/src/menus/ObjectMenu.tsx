// The one context menu (menus/catalog.ts says what has one, where and when): a right-click on a thing, and the "…"
// button beside it, show the same actions from its surface's entry, in the catalog's order and groups. A caller says
// which actions apply here and now by giving each its handler (`acts`); the rest aren't shown. A row can be disabled
// with the reason, open a submenu, or be a custom row (a colour picker).
import { ContextMenu, DropdownMenu } from "radix-ui"
import { type ReactElement, type ReactNode, useEffect, useState } from "react"
import Archive from "~icons/solar/archive-linear"
import Chevron from "~icons/solar/alt-arrow-right-linear"
import Code from "~icons/solar/code-square-linear"
import Comment from "~icons/solar/chat-round-line-linear"
import Copy from "~icons/solar/copy-linear"
import Cursor from "~icons/solar/cursor-linear"
import Layers from "~icons/solar/layers-minimalistic-linear"
import Palette from "~icons/solar/palette-linear"
import Restart from "~icons/solar/restart-linear"
import Dots from "~icons/solar/menu-dots-bold"
import Eye from "~icons/solar/eye-closed-linear"
import Finder from "~icons/solar/folder-open-linear"
import Info from "~icons/solar/info-circle-linear"
import Muted from "~icons/solar/volume-cross-linear"
import Open from "~icons/solar/arrow-right-up-linear"
import Pen from "~icons/solar/pen-linear"
import Pin from "~icons/solar/pin-linear"
import Plus from "~icons/solar/add-circle-linear"
import Reply from "~icons/solar/undo-left-round-linear"
import Send from "~icons/solar/plain-linear"
import Check from "~icons/solar/check-circle-linear"
import Trash from "~icons/solar/trash-bin-minimalistic-linear"
import Time from "~icons/solar/clock-circle-linear"
import Stop from "~icons/solar/stop-circle-linear"
import Shown from "~icons/solar/eye-linear"
import History from "~icons/solar/history-linear"
import Before from "~icons/solar/alt-arrow-left-linear"
import After from "~icons/solar/alt-arrow-right-linear"
import Plug from "~icons/solar/plug-circle-linear"
import Move from "~icons/solar/sort-vertical-linear"
import Picked from "~icons/solar/check-square-linear"
import Scene from "~icons/solar/clapperboard-linear"
import Quote from "~icons/solar/text-square-linear"
import Read from "~icons/solar/check-read-linear"
import { cn } from "@/lib/cn"
import { copyText } from "@/lib/native"
import type { RefAsk } from "@/model/ref"
import { workspaceNameOf } from "@/model/workspace"
import { menu, menuRow } from "@/shell/rows"
import { type ActionSpec, GROUPS, surfaceOf } from "./catalog"
import { type MediaHit, mediaActs, mediaUnder } from "./media"

/** What one action does here: run it; or a submenu of choices; or a row of the caller's own. `disabled` says why
 *  it can't be done now, shown on the row. */
export type Act =
  | { run: () => void; label?: string; icon?: ReactNode; kbd?: string; disabled?: string; danger?: boolean; /** after the label: a help tip */ extra?: ReactNode }
  | { sub: { id: string; label: string; icon?: ReactNode; run: () => void }[]; label?: string; icon?: ReactNode }
  | { row: ReactNode }
/** the actions that apply, by the catalog's action id; false or nothing leaves one out */
export type Acts = Partial<Record<string, Act | false | null | undefined>>

const ICONS: Record<string, ReactNode> = {
  open: <Open />,
  "mark-read": <Read />,
  select: <Cursor />,
  versions: <Layers />,
  colour: <Palette />,
  "reset-view": <Restart />,
  go: <Time />,
  seek: <Time />,
  source: <Code />,
  code: <Code />,
  "open-app": <Open />,
  reveal: <Finder />,
  "new-chat": <Plus />,
  "new-sub": <Plus />,
  reply: <Reply />,
  comment: <Comment />,
  "comment-scene": <Scene />,
  "comment-words": <Quote />,
  send: <Send />,
  publish: <Send />,
  edit: <Pen />,
  rename: <Pen />,
  change: <Pen />,
  "edit-words": <Pen />,
  pin: <Pin />,
  star: <Pin />,
  resolve: <Check />,
  "not-done": <Reply />,
  hide: <Eye />,
  "mute-agent": <Muted />,
  "mute-about": <Muted />,
  explain: <Info />,
  archive: <Archive />,
  remove: <Trash />,
  new: <Plus />,
  "hide-others": <Eye />,
  "show-hidden": <Shown />,
  newest: <History />,
  previous: <Before />,
  next: <After />,
  pick: <Picked />,
  stop: <Stop />,
  connect: <Plug />,
  move: <Move />,
  quote: <Reply />,
  "hide-alert": <Muted />,
  "copy-address": <Copy />,
}

/** A surface's rows as the catalog orders them: each group the actions given, the groups in order. Throws in tests
 *  (and warns in the app) on an action the catalog doesn't list for the surface, so the inventory stays the truth. */
export function rowsOf(surface: string, acts: Acts): { spec: ActionSpec; act: Act }[][] {
  const s = surfaceOf(surface)
  if (!s) throw new Error(`no surface ${surface} in menus/catalog.ts`)
  const unknown = Object.keys(acts).filter((k) => !s.actions.some((x) => x.id === k))
  if (unknown.length) {
    const msg = `menus: ${surface} has no action ${unknown.join(", ")} in menus/catalog.ts`
    if (import.meta.env?.MODE === "test") throw new Error(msg)
    console.warn(msg)
  }
  return GROUPS.map((g) => s.actions.filter((x) => x.group === g && acts[x.id]).map((spec) => ({ spec, act: acts[spec.id] as Act }))).filter((g) => g.length > 0)
}

/** A menu's copy rows folded into one Copy submenu when there's more than one (Shane 11-15: "the context menu should be
 *  consolidated"): the reference first, as it's what an agent needs, then the rest named without their "Copy". The
 *  media rows (a picture's or a video's file) stay rows of their own. Null: draw them as rows. */
export function copyFold(surface: string, group: { spec: ActionSpec; act: Act }[]): { spec: ActionSpec; act: Act & { run: () => void }; label: string }[] | null {
  if (surface === "media" || group.length < 2 || group[0].spec.group !== "copy" || !group.every((g) => "run" in g.act && !g.act.disabled)) return null
  const named = (l: string) => (l.replace(/^Copy /, "").replace(/^./, (c) => c.toUpperCase()))
  return [...group]
    .sort((a, b) => Number(b.spec.id === "copy-ref") - Number(a.spec.id === "copy-ref"))
    .map(({ spec, act }) => ({ spec, act: act as Act & { run: () => void }, label: named((act as { label?: string }).label ?? spec.label) }))
}

// ContextMenu and DropdownMenu have the same parts; the rows are drawn with either
type Parts = typeof ContextMenu

function Rows({ M, surface, acts }: { M: Parts; surface: string; acts: Acts }) {
  const groups = rowsOf(surface, acts)
  return groups.map((g, i) => {
    const fold = copyFold(surface, g)
    return (
    <div key={g[0].spec.id} role="group">
      {i > 0 && <M.Separator className="my-1 h-px bg-line" />}
      {fold ? (
        <M.Sub>
          <M.SubTrigger className={menuRow} data-testid={`menu-${surface}-copy`}>
            <Copy />
            Copy
            <Chevron className="ml-auto !size-3 text-ink-4" />
          </M.SubTrigger>
          <M.Portal>
            <M.SubContent className={menu} data-testid={`menu-${surface}-copy-list`}>
              {fold.map(({ spec, act, label }) => (
                <M.Item key={spec.id} className={menuRow} onSelect={() => void setTimeout(act.run, 0)} title={spec.does} data-testid={`menu-${surface}-${spec.id}`}>
                  <span className="truncate">{label}</span>
                </M.Item>
              ))}
            </M.SubContent>
          </M.Portal>
        </M.Sub>
      ) : g.map(({ spec, act }) => {
        const id = `menu-${surface}-${spec.id}`
        if ("row" in act)
          return (
            <div key={spec.id} className="flex h-8 items-center gap-2 px-2 text-xs text-ink-3" data-testid={id}>
              {act.row}
            </div>
          )
        const icon = act.icon ?? ICONS[spec.id] ?? (spec.group === "copy" ? <Copy /> : null)
        const label = act.label ?? spec.label
        if ("sub" in act)
          return (
            <M.Sub key={spec.id}>
              <M.SubTrigger className={menuRow} data-testid={id}>
                {icon}
                {label}
                <Chevron className="ml-auto !size-3 text-ink-4" />
              </M.SubTrigger>
              <M.Portal>
                <M.SubContent className={cn(menu, "max-h-80 overflow-y-auto")}>
                  {act.sub.map((c) => (
                    <M.Item key={c.id} className={menuRow} onSelect={c.run} data-testid={`${id}-${c.id}`}>
                      {c.icon}
                      <span className="truncate">{c.label}</span>
                    </M.Item>
                  ))}
                </M.SubContent>
              </M.Portal>
            </M.Sub>
          )
        return (
          <M.Item
            key={spec.id}
            className={cn(menuRow, act.danger && "data-[highlighted]:text-fail", act.disabled && "opacity-50")}
            disabled={!!act.disabled}
            // a row that opens something to type in waits for the menu to close, so the focus lands there
            onSelect={() => void setTimeout(act.run, 0)}
            title={act.disabled ?? spec.does}
            data-testid={id}
            data-disabled-why={act.disabled}
          >
            {icon}
            <span className="truncate">{label}</span>
            {act.extra}
            {act.disabled ? <span className="ml-auto truncate pl-3 text-2xs text-ink-4">{act.disabled}</span> : act.kbd && <kbd className="ml-auto pl-3 font-mono text-2xs text-ink-4">{act.kbd}</kbd>}
          </M.Item>
        )
      })}
    </div>
    )
  })
}

const hasAny = (acts: Acts) => Object.values(acts).some(Boolean)

/** A right-click on `children` opens the surface's menu with the actions given. Nothing given: no menu. The child is
 *  wrapped in a block (a component's own root doesn't take the menu's props); `asChild` puts them on the child itself,
 *  for an element that can't sit in a div (a table's row) or that already is one. A right-click on a picture or a video
 *  in it puts that media's rows first (menus/media.tsx). */
export function ObjectMenu({ surface, acts, children, asChild, className, onOpenChange }: { surface: string; acts: Acts; children: ReactElement; asChild?: boolean; className?: string; onOpenChange?: (open: boolean) => void }) {
  const [media, setMedia] = useState<{ hit: MediaHit | null; at: { x: number; y: number } }>({ hit: null, at: { x: 0, y: 0 } })
  if (!hasAny(acts)) return children
  const own = mediaActs(media.hit, media.at, (s) => tell(s))
  return (
    <ContextMenu.Root modal={false} onOpenChange={onOpenChange}>
      {/* (no preventDefault here: Radix opens the menu after this unless it's prevented) */}
      <ContextMenu.Trigger asChild onContextMenu={(e) => setMedia({ hit: mediaUnder(e.target, e.clientX, e.clientY), at: { x: e.clientX, y: e.clientY } })}>
        {asChild ? children : <div className={className} data-menu={surface}>{children}</div>}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menu} data-testid={`menu-${surface}`} data-media={media.hit?.kind} onClick={(e) => e.stopPropagation()}>
          {hasAny(own) && (
            <>
              <Rows M={ContextMenu} surface="media" acts={own} />
              <ContextMenu.Separator className="my-1 h-px bg-line" />
            </>
          )}
          <Rows M={ContextMenu} surface={surface} acts={acts} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

/** A surface's menu opened at a point in the window, not on a thing that holds it: what a right-click on something no
 *  ObjectMenu holds shows (ui/MediaMenu.tsx). Null `at`: closed. */
export function PointMenu({ surface, acts, at, onClose }: { surface: string; acts: Acts; at: { x: number; y: number } | null; onClose: () => void }) {
  if (!at || !hasAny(acts)) return null
  return (
    <DropdownMenu.Root key={`${at.x},${at.y}`} open modal={false} onOpenChange={(o) => !o && onClose()}>
      <DropdownMenu.Trigger asChild>
        <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: at.x, top: at.y }} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={2} collisionPadding={8} className={menu} data-testid={`menu-${surface}`} onCloseAutoFocus={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
          <Rows M={DropdownMenu as unknown as Parts} surface={surface} acts={acts} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** The "…" button beside a thing: its surface's menu as a dropdown, the same rows a right-click shows. */
export function MenuButton({ surface, acts, label, testid, className, align = "end" }: { surface: string; acts: Acts; label: string; testid?: string; className?: string; align?: "start" | "end" }) {
  if (!hasAny(acts)) return null
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={label}
        data-testid={testid}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className={cn("grid size-6 place-items-center rounded-md text-ink-4 transition-colors duration-150 hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink", className)}
      >
        <Dots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={4} className={menu} data-testid={`menu-${surface}`} onClick={(e) => e.stopPropagation()}>
          <Rows M={DropdownMenu as unknown as Parts} surface={surface} acts={acts} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

// ── what many things share ──

let told: ((text: string, ms?: number) => void) | null = null

/** Says something at the bottom of the window, for `ms` (0: until the next thing said), as a copy does. */
export const tell = (text: string, ms = 1800) => told?.(text, ms)

/** Copies text, and says so at the bottom of the window. */
export function copy(text: string, what = "Copied"): Act {
  return {
    run: () =>
      void copyText(text).then((ok) => told?.(ok ? `${what}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}` : "Couldn't copy here")),
  }
}

/** Copy reference (catalog copy-ref): the host's one line naming the thing, its project and workspace and where it
 *  lives (host/ref.ts), so any agent knows exactly which it is; without the host, the same line without its place.
 *  The workspace is the project's unless given. */
export function copyRef(ask: RefAsk): Act {
  const full: RefAsk = { ...ask, workspace: ask.workspace ?? (ask.project ? workspaceNameOf(ask.project) : undefined) }
  const bare = () => `raea ${full.kind}${full.name ? ` "${full.name}"` : ""}${full.id && full.id !== full.name ? ` (${full.id})` : ""}${full.project && full.kind !== "project" ? ` in project ${full.projectName ?? full.project}` : ""}${full.workspace && full.kind !== "workspace" ? `, workspace "${full.workspace}"` : ""}`
  return {
    run: () =>
      void fetch("/host/ref", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(full) })
        .then((r) => (r.ok ? (r.json() as Promise<{ text?: string }>) : null))
        .catch(() => null)
        .then((r) => copyText(r?.text || bare()))
        .then((ok) => told?.(ok ? "Copied the reference" : "Couldn't copy here")),
  }
}

/** A project file's own actions: open it in its Mac app, show it in the Finder, copy its path. No path: none. */
export function fileActs(project: string, path: string | undefined): Acts {
  if (!path) return {}
  const where = { workspace: workspaceNameOf(project), project, path }
  const open = (how: "open" | "reveal") =>
    void fetch("/host/open-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...where, how }) })
      .then(async (r) => (r.ok ? undefined : told?.((await r.text()) || "It couldn't be opened")))
      .catch(() => told?.("It couldn't be opened"))
  return { "open-app": { run: () => open("open") }, reveal: { run: () => open("reveal") }, "copy-path": copy(path, "Copied the path") }
}

/** Where the menus say what they did (a copy): once, at the app's root. */
export function MenuNotice() {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    told = (s, ms = 1800) => {
      setText(s)
      clearTimeout(t)
      t = ms > 0 ? setTimeout(() => setText(null), ms) : undefined
    }
    return () => {
      told = null
      clearTimeout(t)
    }
  }, [])
  if (!text) return null
  return (
    <div role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-[60] max-w-[480px] -translate-x-1/2 break-words rounded-md border border-line-strong bg-overlay px-3 py-1.5 text-xs text-ink shadow-lg" data-testid="menu-notice">
      {text}
    </div>
  )
}
