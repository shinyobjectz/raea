// The shell's pieces of a project and its chats (shell2/Shell.tsx): what's unseen in its feed, its feed, a chat's row
// (in the chat's list of chats and the found ones), and the project's menu. Until 11-15 a project was a folder in the
// sidebar, as Kimi's desktop app has them; since, it is a mark in the rail (Shane 11-15).
import { useState } from "react"
import ArchiveIcon from "~icons/solar/archive-linear"
import Unarchive from "~icons/solar/archive-up-linear"
import ChatIcon from "~icons/solar/chat-round-line-linear"
import FeedIcon from "~icons/solar/inbox-line-linear"
import Folder from "~icons/solar/folder-linear"
import FolderAdd from "~icons/solar/add-folder-linear"
import FolderMove from "~icons/solar/move-to-folder-linear"
import Star from "~icons/solar/star-linear"
import type { SessionRow } from "@/chat/sessions"
import { cn } from "@/lib/cn"
import { world } from "@/model/data"
import { matchItem, parseQuery } from "@/model/query"
import { curateFeed, rootOf, type FeedRules } from "@/model/curate"
import { sessionState } from "@/model/rules"
import { inView } from "@/model/tags"
import type { Feed, Item, Project } from "@/model/types"
import { useStore } from "@/store"
import { isSeen } from "@/feed/seen"
import { AgentMark, HelpTip } from "@/ui/primitives"
import { NameInput, useChatThread } from "@/chat/ChatName"
import { Marked } from "./FindField"
import { type Acts, copy, copyRef, ObjectMenu } from "@/menus/ObjectMenu"
import { Row } from "./rows"
import type { Place } from "./place"
import { useMoveAct, useSessionDrag } from "@/shell2/sessionDrag"

/** Posted work in a feed not yet seen: what the feed draws (feed/Feed.tsx useFeedView), so every count is a card there
 *  to see. The person's rules apply (what they hid or muted isn't counted), and what an agent posted in a reply or a
 *  session's bubble counts under the reply or bubble that draws it, not as a card of its own. Shane 11-14: "my feed and
 *  inbox count goes up but nothing changed on the feed its counting something else": an outside session's posts were
 *  counted but drawn nowhere, and muted or hidden ones were counted too. */
export function unseenIn(feed: Feed, items: Item[], tags: Map<string, string[]>, rules: FeedRules): string[] {
  const live = { ...world, items }
  const byId = new Map(items.map((i) => [i.id, i]))
  const saved = parseQuery(feed.query ?? "")
  const isPinned = (i: Item) => rules.pinned.includes(rootOf(i, byId))
  const curated = curateFeed(live, feed, rules)
  // a feed is items only since 11-15 (shell2): a chat's message or session isn't a card in it, so it's never unseen
  // there, and what an agent posted in a reply is a card of its own
  const drawn = [...curated.pinned, ...curated.entries]
    .map((e) => (e.kind === "item" ? e.item : e.row.latest))
    .filter((i) => i.type !== "message" && i.type !== "session" && inView(feed, tags.get(i.id) ?? []) && matchItem(i, saved, live, isPinned))
  return drawn.filter((i) => i.status === "posted" && !isSeen(i.id)).map((i) => i.id)
}

/** A project's feed: the first one made with it (a project has one). */
export const channelFeed = (project: string) => world.feeds.find((f) => f.project === project)

/** A chat in the sidebar. Its mark is the chat's own state (rules.ts sessionState): it turns only while this chat's
 *  turn runs, whichever other chats share its provider. Archive (Shane 11-09: "the ability to left click aythign in
 *  the sidebar there to archive chats"): the button under the pointer where its project's name sits, or the row's
 *  right-click menu; an archived chat keeps its session and comes back with Unarchive. */
export function SessionLine({ s, active, onOpen, nested, where, onArchive, marks }: { s: SessionRow; active: boolean; onOpen: () => void; nested?: boolean | "deep"; where?: string; onArchive?: () => void; /** a search's found letters in the title */ marks?: [number, number][] }) {
  const { items } = useStore()
  const state = sessionState(world, items, s.conn.id)
  const { rename } = useChatThread(s.conn)
  const [naming, setNaming] = useState(false)
  const archived = !!s.thread?.archived
  const label = archived ? "Unarchive chat" : "Archive chat"
  // carried onto a project in the rail, it moves there (shell2/sessionDrag.tsx); an archived one stays where it is
  const { drag, handle } = useSessionDrag()
  const carried = { id: s.conn.id, title: s.title, from: s.conn.project }
  const moveAct = useMoveAct(carried)
  const row = (
    <div className={cn("group/chat relative", drag?.id === s.conn.id && "opacity-40")} {...(onArchive && !archived && !naming ? handle(carried) : {})}>
      <Row active={active} onClick={onOpen} testId={`session-${s.conn.id}`} state={state} className={cn(nested === "deep" ? "pl-11 text-xs" : nested && "pl-7", onArchive && "group-hover/chat:pr-8", archived && "opacity-60")}>
        <span className="grid size-4 shrink-0 place-items-center">
          <AgentMark agent={s.agent} size={14} state={state} />
        </span>
        {naming ? (
          <NameInput initial={s.title} onDone={(n) => (n && rename(n), setNaming(false))} className="h-5 flex-1 text-xs" testid={`session-name-input-${s.conn.id}`} />
        ) : (
          <span className={cn("flex-1 truncate text-xs", active ? "text-ink" : "text-ink-3")}>{marks ? <Marked text={s.title} marks={marks} /> : s.title}</span>
        )}
        {where && <span className={cn("max-w-[40%] shrink-0 truncate text-2xs text-ink-4", onArchive && "transition-opacity duration-150 group-hover/chat:opacity-0")}>{where}</span>}
        {state === "working" && <span className={cn("size-1.5 shrink-0 animate-pulse rounded-full bg-accent", onArchive && "group-hover/chat:opacity-0")} aria-label="working" />}
      </Row>
      {onArchive && (
        <button
          type="button"
          aria-label={`${label}: ${s.title}`}
          title={label}
          onClick={onArchive}
          data-testid={`session-archive-${s.conn.id}`}
          className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-4 opacity-0 transition-opacity duration-150 group-hover/chat:opacity-100 hover:bg-selected hover:text-ink focus-visible:opacity-100"
        >
          {archived ? <Unarchive className="size-3.5" /> : <ArchiveIcon className="size-3.5" />}
        </button>
      )}
    </div>
  )
  // the project's feed has no menu (it can't be archived): only chats that can
  const acts: Acts = onArchive
    ? {
        open: { run: onOpen, icon: <ChatIcon /> },
        rename: { run: () => setNaming(true) },
        "copy-ref": copyRef({ kind: "chat", name: s.title, id: s.conn.id, project: s.conn.project }),
        move: !archived && moveAct,
        archive: {
          run: onArchive,
          label,
          icon: archived ? <Unarchive /> : <ArchiveIcon />,
          extra: !archived && <HelpTip label="Leaves the list of chats. Its conversation is kept; is:archived finds it to bring back." testid={`session-archive-help-${s.conn.id}`} />,
        },
      }
    : {}
  return (
    <ObjectMenu surface="chat" acts={acts} asChild>
      {row}
    </ObjectMenu>
  )
}



/** A project's right-click menu (its mark in the rail, its name over the panel): its feed, its Source, a chat in it, a
 *  project inside it, its unseen marked read, Edit (its name, its mark, what it runs on), copy, pin, move, archive. */
export function projectActs({ p, go, unseen, onMarkRead, starred, onStar, onArchive, onEdit, moveTo = [], onMove, onNewSub, feedFirst, onFirst }: {
  p: Project
  go: (p: Place) => void
  unseen: number
  onMarkRead?: () => void
  starred: boolean
  onStar: () => void
  onArchive: () => void
  onEdit: () => void
  /** where it can move to: the projects it can go inside (not itself, nor one inside it) */
  moveTo?: { id: string; name: string }[]
  /** put it inside a project, or on top with null */
  onMove?: (parent: string | null) => void
  onNewSub?: () => void
  /** it opens on its work, the chat beside it; onFirst turns that over */
  feedFirst?: boolean
  onFirst?: () => void
}): Acts {
  const feed = channelFeed(p.id)
  return {
    open: feed && { run: () => go({ view: "feed", feed: feed.id }), icon: <FeedIcon /> },
    source: { run: () => go({ view: "compositions", project: p.id }) },
    "new-chat": { run: () => go({ view: "new", project: p.id }), icon: <ChatIcon /> },
    "new-sub": onNewSub && { run: onNewSub, icon: <FolderAdd /> },
    "mark-read": unseen > 0 && onMarkRead && { run: onMarkRead },
    edit: { run: onEdit },
    first: onFirst && { run: onFirst, label: feedFirst ? "Open chat first" : "Open feed first", icon: feedFirst ? <ChatIcon /> : <FeedIcon /> },
    "copy-name": copy(p.name, "Copied the name"),
    "copy-ref": copyRef({ kind: "project", name: p.name, id: p.id, project: p.id }),
    star: { run: onStar, label: starred ? "Unpin from top" : "Pin to top", icon: <Star /> },
    move:
      onMove && (moveTo.length > 0 || !!p.parent)
        ? {
            icon: <FolderMove />,
            sub: [
              ...(p.parent ? [{ id: "top", label: "The top level", icon: <Folder />, run: () => onMove(null) }] : []),
              ...moveTo.map((t) => ({ id: t.id, label: t.name, icon: <Folder />, run: () => onMove(t.id) })),
            ],
          }
        : null,
    archive: { run: onArchive, extra: <HelpTip label="Leaves the rail and disconnects its agents. Nothing is deleted; restore it from Settings → Projects." testid={`archive-help-${p.id}`} /> },
  }
}
