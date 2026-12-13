import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { posterOpen } from "@/feed/outside"
import { primaryOf } from "@/chat/provider"
import { startTask } from "@/feed/tasks"
import { critiqueItem, polish, polishPlay } from "@/agent/critique"
import { handEdit, recordPlay, type HandEdit } from "@/agent/edit"
import { answerTaste, correct as recordCorrection, type TasteDeps } from "@/agent/taste"
import { routeNote, toInbox, toPoster, notePrompt } from "@/agent/notes"
import { forgetFrames } from "@/agent/noteFrames"
import { myName, signedInName } from "@/lib/me"
import { promptSession } from "@/acp/session"
import { resultPrompt } from "@/artifacts/result"
import { trackTurns } from "@/agent/activity"
import { addAgentLine, parseBrief, starterBrief } from "@/brief/format"
import { agentNamed, agentsIn, channelWorkspace, openSession, raeaAgent, sessionIn } from "@/model/agents"
import { DEFAULT_WORKSPACE, HAS_DEFAULT, knownProject, rememberProjects, rememberWorkspaces, workspaceNameOf, workspaceOf } from "@/model/workspace"
import { keepFingerprint } from "@/fingerprint/FingerprintField"
import { agentId, hydrateAgents, saveAgent } from "@/model/saved-agents"
import { cantNest } from "@/model/tree"
import { applyMarks, applyParents, applyTitles, fromDisk, goneFrom, leftDisk, outsideWorkspace, slug, type Listed } from "@/model/disk"
import { useSettings } from "@/settings/store"
import demo from "virtual:raea-demo"
import { FIXTURES, world } from "@/model/data"
import { byHandLines, pinLabel, spaceLines } from "@/model/pin"
import { reopened } from "@/model/tasks"
import { signedTask } from "@/model/taskChange"
import { noteId } from "@/model/ids"
import { migrateBrief, stripTasks } from "@/plan/migrate"
import { keepPlansInPage } from "@/plan/plans"
import { ITEM_TYPES, type Agent, type Attachment, type Author, type Comment, type CommentKind, type CommentTask, type Connection, type Feed, type FeedMode, type Item, type Launch, type ListenItem, type Mark, type Note, type Pin, type Project, type Status, type WatchItem } from "@/model/types"
import { closeApproved } from "@/plan/approve"

// each project's brief, as the .brief file it is in the project's repo
// the demo folder's briefs under RAEA_DEMO (vite.config.ts demo()), else the fixtures' in a build that has them
const BRIEFS: Record<string, string> = demo?.briefs ?? (FIXTURES ? Object.fromEntries(
  Object.entries(import.meta.glob("./brief/briefs/*.brief", { query: "?raw", import: "default", eager: true }) as Record<string, string>).map(([path, src]) => [
    path.split("/").pop()!.replace(/\.brief$/, ""),
    src,
  ]),
) : {})

/** What's still being read from this computer: its first listing of workspaces and projects, and the projects whose kept
 *  items haven't come back yet. A feed shows its cards' shapes while its project is here, never its empty page. */
export interface Reading {
  first: boolean
  projects: ReadonlySet<string>
}

interface Store {
  items: Item[]
  byId: Map<string, Item>
  reading: Reading
  addNote: (itemId: string, text: string, pin?: Pin, route?: boolean, comments?: string[]) => string
  /** a review comment: a new thread, or a reply when `on` names one */
  addComment: (itemId: string, text: string, pin?: Pin, on?: string, kind?: CommentKind, files?: Attachment[]) => string
  resolveComment: (itemId: string, commentId: string, resolved: boolean) => void
  /** a review comment sent on to the item's agent as a note */
  sendComment: (itemId: string, commentId: string) => void
  /** marks a comment as an edit for the agent or a note kept in the review */
  setCommentKind: (itemId: string, commentId: string, kind: CommentKind) => void
  /** a comment's words changed, while it hasn't gone to the agent */
  editComment: (itemId: string, commentId: string, text: string) => void
  /** sends the queued edits to the item's agent as one note */
  sendComments: (itemId: string, commentIds: string[]) => void
  /** the project's review agent (the critique posts its findings as its comments) */
  reviewer: (project: string) => Agent
  setStatus: (itemId: string, status: Status) => void
  /** an artifact's result hook: the person's answer goes back to the agent that asked */
  sendResult: (itemId: string, result: string) => void
  /** one project's items read again from its folder (an outside session's `raea show`) */
  pullItems: (project: string) => Promise<Item[]>
  /** the items as they are now, read when called: what an agent's tools answer from, whether or not its chat is on
   *  screen (a chat's own render held the items of when it was last drawn, 11-16) */
  itemsNow: () => Item[]
  /** the person's answers to a question an outside session asked (`raea show --question`): kept on it, and sent to its inbox */
  answerPoster: (itemId: string, answers: Record<string, string>) => Promise<void>
  /** the person corrects how an outside session read a sent edit (DR5): ask N (1-based), or the note as a whole when
   *  `ask` is unset. One line to its inbox, kept on the comment until the session restates it */
  correctAsk: (itemId: string, commentId: string, ask: number | undefined, text: string) => Promise<void>
  /** the person signs ask N's clip (docs/direction.feature DR6): one line to the poster's inbox with the render's hash
   *  and their name when signed in; shown signed at once, the session's next post confirms or resets it */
  signClip: (itemId: string, commentId: string, ask: number) => Promise<void>
  /** authoring: a new agent is an ACP connection the feed will launch; a new feed is a saved query */
  /** a new agent in the workspace; no channel has called it yet */
  addAgent: (a: { name: string; role: string; launch: Launch; hue?: number; workspace: string; instructions?: string }) => Agent
  /** changes an agent in place (the agent editor): its name, role, colour, launch, instructions; a running session
   *  picks up the new launch the next time it opens (host/acp/hub.ts reopens on a changed launch) */
  updateAgent: (id: string, patch: Partial<Omit<Agent, "id" | "workspace">>) => void
  /** a channel calls an agent: its session there (opened on the first call), and its line in the About's ## Agents */
  call: (agent: string, project: string) => Connection
  addFeed: (f: { name: string; project: string; query: string; by: Author; mode?: FeedMode; tags?: string[] }) => Feed
  /** a project (a channel) starts as its brief: a name, a line on what it is, and the .brief they make */
  addProject: (p: { name: string; logline: string; workspace?: string; mark?: Mark; /** one of the person's fingerprints, kept with its folder once that's made */ fingerprint?: string }) => { project: Project; feed: Feed }
  /** a channel renamed or re-marked; its About's title follows the name while it still said the old one */
  updateProject: (id: string, change: { name?: string; mark?: Mark | null }) => void
  /** a project put inside another (model/tree.ts), or back on top with null: kept in the workspace's file (host
   *  projects.ts setParent), shown at once, put back if the host refuses (its reason is the error) */
  nestProject: (id: string, parent: string | null) => Promise<void>
  /** each project's .brief source; the brief page compiles it and writes its edits back here */
  briefs: Record<string, string>
  setBrief: (project: string, src: string) => void
  /** bumps whenever agents or feeds change, for views that read the world directly */
  worldRev: number
  /** an agent posts an item, or changes one it posted */
  addItem: (item: Item) => void
  updateItem: (id: string, f: (i: Item) => Item) => void
  /** every project has a Director, built in: the project's own, made on first need */
  director: (project: string) => Agent
  /** what an agent's connection is running, shown as its working state; undefined when it stops */
  setWorking: (agent: string, on?: string) => void
  /** an agent's render critiqued (a test item ranked P0-P3), or polished from its latest critique */
  critique: (itemId: string) => void
  polish: (itemId: string) => void
  /** the person's own edit on the timeline and the picture, rendered and posted as the next version */
  /** an edit by hand, by the item's id, or an item only the composition editor holds (a render not in the feed) */
  handEdit: (item: string | WatchItem, edit: HandEdit) => Promise<WatchItem | ListenItem>
  /** a play of a game recorded offscreen and posted as a watch item, to scrub, pause and retune */
  recordPlay: (itemId: string) => Promise<WatchItem>
  /** a correction the person made outside a note on an agent's item (a storyboard's note), for the taste loop */
  correct: (itemId: string, said: string) => void
  /** the person's answer to the Director's proposed taste rule */
  answerTaste: (askId: string, answer: string) => Promise<unknown>
}

const StoreContext = createContext<Store | null>(null)
/** when a note or comment is written: the clock now (a fixed fixture date made every new comment read "17d") */
const now = () => new Date().toISOString()
let seq = 0
const KNOWN_TYPES: ReadonlySet<unknown> = new Set(ITEM_TYPES)

/** A new item with the workspace that will keep it: its project's, as the page has it when it's posted (the page holds
 *  one workspace's projects at a time, so the name is that workspace's own) */
const homed = (i: Item): Item => (i.workspace || !i.project ? i : { ...i, workspace: workspaceNameOf(i.project) })

/** A comment's words for its agent: the paths of its files after them, so the agent can open them. */
const forAgent = (c: Note) => (c.files?.length ? `${c.text}${c.text ? "\n" : ""}Attached: ${c.files.map((f) => f.path).join(", ")}` : c.text)

/** The world's live state: notes people add, statuses the feed sets, results sent back to agents. Posted items are
 *  kept in their project's folder through the host; the rest lives in the page. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>(world.items)

  const update = useCallback((id: string, f: (i: Item) => Item) => {
    setItems((all) => all.map((i) => (i.id === id ? f(i) : i)))
  }, [])

  // What's posted while the page runs is kept in its project's folder (host/feed-items.ts), and kept again each time
  // it changes, so the feed has it after a reload; the built-in items aren't. `kept` holds each as last saved.
  const kept = useRef(new Map<string, Item>())
  const keep = useCallback((item: Item) => {
    if (!item.project) return
    kept.current.set(item.id, item)
    // back to the workspace it came from (stamped when read or posted), never to one looked up by the project's name
    const body = JSON.stringify({ op: "save", workspace: item.workspace ?? workspaceNameOf(item.project), project: item.project, item })
    void fetch("/host/feed-items", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => {})
  }, [])
  useEffect(() => {
    for (const i of items) if (kept.current.has(i.id) && kept.current.get(i.id) !== i) keep(i)
  }, [items, keep])
  // an item the person approves while the page has it closes the plan's tasks on it (raea docs/plan.feature PL8c);
  // one that arrives done (a reload, another workspace) closed its tasks when it was approved
  const statusSeen = useRef(new Map<string, Status>())
  useEffect(() => {
    for (const i of items) {
      const was = statusSeen.current.get(i.id)
      statusSeen.current.set(i.id, i.status)
      if (i.status === "done" && was !== undefined && was !== "done") closeApproved(i, items)
    }
  }, [items])
  // a settled comment's picture (sent with it to its agent, agent/noteFrames.ts) is removed from this computer: done, or
  // resolved by the person
  useEffect(() => {
    const settled = items.flatMap((i) => (i.comments ?? []).filter((c) => c.frame && (c.resolved || c.task?.state === "done")).map((c) => ({ item: i.id, comment: c.id })))
    if (!settled.length) return
    forgetFrames(settled)
    const gone = new Set(settled.map((s) => `${s.item} ${s.comment}`))
    for (const id of new Set(settled.map((s) => s.item))) update(id, (i) => ({ ...i, comments: (i.comments ?? []).map((c) => (gone.has(`${i.id} ${c.id}`) ? (({ frame: _f, ...rest }) => rest)(c) : c)) }))
  }, [items, update])
  // comment tasks a session outside raea marks (`raea show --on ITEM --working ID`, host/tasks.ts): asked for every two
  // seconds while one of its sent edits isn't done, so the person sees who's on each (docs/review.feature R3)
  const outsideOpen = items.some((i) => i.by && (i.comments ?? []).some((c) => c.sent && c.task?.state !== "done"))
  const marksSeen = useRef(0)
  useEffect(() => {
    if (!outsideOpen) return
    const ask = () =>
      fetch("/host/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ after: marksSeen.current }) })
        .then((r) => (r.ok ? (r.json() as Promise<{ seq: number; marks: { item: string; tasks: Record<string, CommentTask> }[] }>) : undefined))
        .then((r) => {
          if (!r) return
          marksSeen.current = r.seq
          for (const m of r.marks) update(m.item, (i) => ({ ...i, comments: (i.comments ?? []).map((c) => (m.tasks[c.id] ? { ...c, task: m.tasks[c.id] } : c)) }))
        })
        .catch(() => {})
    const t = setInterval(() => void ask(), 2000)
    return () => clearInterval(t)
  }, [outsideOpen, update])
  // the workspaces made on this computer, as settings has them when the disk's list comes back
  const { settings, set: setSetting, setThread } = useSettings()
  const latestSettings = useRef(settings)
  latestSettings.current = settings
  // the kept items, read once when the page opens, merged over the built-in ones (a kept copy wins); and the workspaces
  // and projects on this computer (model/disk.ts: every workspace under raea.root), each new channel's kept items read once
  // it's in. The demo world (RAEA_DEMO, raea.io's stage) is all a demo shows.
  // a project's kept items merged over what the page has (a kept copy wins)
  const mergeKept = useCallback((saved: Item[]) => {
    if (!saved.length) return
    for (const i of saved) kept.current.set(i.id, i)
    const ids = new Set(saved.map((i) => i.id))
    setItems((all) => [...saved, ...all.filter((i) => !ids.has(i.id))].sort((a, b) => (b.when ?? "").localeCompare(a.when ?? "")))
  }, [])
  const readKept = useCallback(
    (projects: Project[]) =>
      Promise.all(
        projects.map((p) =>
          fetch("/host/feed-items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "list", workspace: workspaceNameOf(p.id), project: p.id }) })
            .then((r) => (r.ok ? (r.json() as Promise<{ items?: Item[] }>) : { items: [] }))
            // each made whole here too (host/feed-items.ts whole): an item without its lists must not stop the page, and
            // one of a type this raea has no card for (a later raea's, pulled through git) is left out, not drawn
            .then(({ items: saved = [] }) => saved.filter((i) => i && typeof i.id === "string" && KNOWN_TYPES.has(i.type)).map((i) => ({ ...i, project: p.id, workspace: workspaceNameOf(p.id), about: Array.isArray(i.about) ? i.about : [], notes: Array.isArray(i.notes) ? i.notes : [], media: Array.isArray(i.media) ? i.media : [] }) as Item)),
        ),
      ).then((all) => all.flat()),
    [],
  )
  // the workspaces and projects on this computer the page hasn't got yet (model/disk.ts): answers with the new projects
  // the projects a listing of this computer has had: the ones that can be gone from it
  const onDisk = useRef(new Set<string>())
  // each project renamed here, by its new name, until a listing of this computer reads it back (model/disk.ts applyTitles)
  const renaming = useRef(new Map<string, string>())
  // the projects (and workspaces' own folders, ws-<id>) whose kept items are in the page (the read effect below)
  const done = useRef(new Set<string>())
  const discover = useCallback(async (): Promise<Project[]> => {
    // each project's workspace noted before any leaves the page: a session at work in it goes on saving there
    rememberProjects(world.projects)
    const r = await fetch("/host/workspaces", { method: "POST" })
    const { workspaces: listed = [] } = r.ok ? ((await r.json()) as { workspaces?: Listed[] }) : {}
    let made = latestSettings.current.workspaces
    // a workspace whose folder left raea.root (moved out, Shane 11-12: "remove these workspaces and just keep one")
    // leaves the switcher, its channels with it; one made here that has no channel yet has no folder yet, and stays
    const left = r.ok ? leftDisk(listed, made, world.projects) : []
    if (left.length) {
      const ids = new Set(left.map((w) => w.id))
      made = made.filter((w) => !ids.has(w.id))
      rememberWorkspaces(made)
      setSetting("workspaces", made)
      if (ids.has(latestSettings.current.workspace)) setSetting("workspace", made.find((w) => listed.some((l) => slug(l.name) === slug(w.name)))?.id ?? DEFAULT_WORKSPACE.id)
      const gone = new Set(world.projects.filter((p) => p.workspace && ids.has(p.workspace)).map((p) => p.id))
      world.projects.splice(0, world.projects.length, ...world.projects.filter((p) => !gone.has(p.id)))
      world.feeds.splice(0, world.feeds.length, ...world.feeds.filter((f) => !gone.has(f.project)))
      setItems((all) => all.filter((i) => !gone.has(i.project)))
      setWorldRev((n) => n + 1)
    }
    // the page holds the open workspace's projects only (model/disk.ts): another workspace's leave with their feeds and
    // cards, and are read again from their own folders when it's opened
    const active = latestSettings.current.workspace
    const away = new Set(outsideWorkspace(world.projects, onDisk.current, active))
    if (away.size) {
      for (const id of away) done.current.delete(id)
      world.projects.splice(0, world.projects.length, ...world.projects.filter((p) => !away.has(p.id)))
      world.feeds.splice(0, world.feeds.length, ...world.feeds.filter((f) => !away.has(f.project)))
      setItems((all) => all.filter((i) => !away.has(i.project)))
    }
    const found = fromDisk(listed, { projects: world.projects, feeds: world.feeds, workspaces: made, libraries: world.libraries.map((l) => l.id) }, active)
    if (found.workspaces.length) {
      // known at once, so the channels' folders resolve by workspace name before settings re-renders
      rememberWorkspaces([...made, ...found.workspaces])
      setSetting("workspaces", [...made, ...found.workspaces])
    }
    // a shipped app has no default workspace (model/workspace.ts HAS_DEFAULT): the open one is one of these, the first
    // not hidden when the one it had is gone, and none until the person or an agent sets one up (shell/SetUp.tsx); the
    // switch runs this again for the new one's projects
    const all = [...made, ...found.workspaces]
    if (!HAS_DEFAULT && all.length && !all.some((w) => w.id === active)) {
      const hidden = new Set(latestSettings.current.hiddenWorkspaces ?? [])
      setSetting("workspace", (all.find((w) => !hidden.has(w.id)) ?? all[0]).id)
    }
    // which project is inside which (model/tree.ts), as the workspace files say, for the ones the page had too
    // (both applied: `||` would skip the marks whenever a parent changed)
    const parented = applyParents(world.projects, found.parents)
    const titled = applyTitles(world.projects, found.titles, renaming.current)
    const nested = applyMarks(world.projects, found.marks) || parented || titled
    // a project once listed here that its workspace's listing no longer has (its folder deleted or moved out) leaves
    // the panel, its feeds and its cards with it; found again, it comes back as a new one
    for (const l of listed) for (const p of l.projects) onDisk.current.add(p.id)
    const gone = new Set(goneFrom(listed, onDisk.current, world.projects, [...made, ...found.workspaces]))
    if (gone.size) {
      for (const id of gone) onDisk.current.delete(id), done.current.delete(id)
      world.projects.splice(0, world.projects.length, ...world.projects.filter((p) => !gone.has(p.id)))
      world.feeds.splice(0, world.feeds.length, ...world.feeds.filter((f) => !gone.has(f.project)))
      setItems((all) => all.filter((i) => !gone.has(i.project)))
    }
    if (!found.projects.length) {
      if (nested || gone.size || away.size) setWorldRev((r) => r + 1)
      return []
    }
    world.projects.push(...found.projects)
    world.feeds.push(...found.feeds)
    rememberProjects(found.projects)
    setWorldRev((r) => r + 1)
    return found.projects
  }, [setSetting])
  // the kept items, read once when the page opens, merged over the built-in ones; and the workspaces and projects on
  // this computer, each new channel's kept items read once it's in. The demo world (RAEA_DEMO, raea.io's stage) is all a demo
  // shows.
  // what's still being read: every project the page starts with, and the first listing of this computer (none in a demo)
  const [reading, setReading] = useState<Reading>(() => ({ first: !demo, projects: new Set(world.projects.map((p) => p.id)) }))
  useEffect(() => {
    let live = true
    const mark = (ids: string[], on: boolean) =>
      setReading((r) => {
        const projects = new Set(r.projects)
        for (const id of ids) {
          if (on) projects.add(id)
          else projects.delete(id)
        }
        return { ...r, projects }
      })
    // A project's items are read once they've merged into this run (`done`): a read a closed run started is dropped
    // (live), and discover() hands a project over once, to whichever run asked first. React mounts the store twice in
    // development, so the first run's discover found the projects and dropped their reads, and the second's found
    // nothing new: every feed opened empty (Shane 11-12: "how come the workspace loads with no items in feed").
    // So each discover is followed by a read of whatever the page has that no run has read yet.
    const read = (projects: Project[]) => {
      projects = projects.filter((p) => !done.current.has(p.id))
      if (!projects.length) return
      const ids = projects.map((p) => p.id)
      mark(ids, true)
      void readKept(projects)
        .then((saved) => {
          if (!live) return
          for (const id of ids) done.current.add(id)
          mergeKept(saved)
        }, () => {})
        .finally(() => live && mark(ids, false))
    }
    // what the Inbox's composer sent, kept in each workspace's own folder (project ws-<workspace>, feed/Composer.tsx)
    // (a shipped app's nameless default slot has no folder: the open workspace's instead, model/workspace.ts HAS_DEFAULT)
    const homes = () =>
      [...new Set([HAS_DEFAULT ? DEFAULT_WORKSPACE.id : latestSettings.current.workspace, ...world.projects.map((p) => p.workspace ?? DEFAULT_WORKSPACE.id)])]
        .filter((w) => HAS_DEFAULT || w !== DEFAULT_WORKSPACE.id)
        .map((w) => ({ id: `ws-${w}`, workspace: w }) as Project)
    const unread = () => [...world.projects, ...homes()]
    read(unread())
    if (!demo)
      discover()
        .then(() => live && read(unread()), () => {})
        .finally(() => live && setReading((r) => (r.first ? { ...r, first: false } : r)))
    // and again every few seconds while the page is open, and when the window is come back to: a project an agent
    // made, or one moved inside another, is in the panel without a restart (it was read once, as the page opened)
    const again = () => void (!demo && discover().then(() => live && read(unread()), () => {}))
    const every = setInterval(again, 6000)
    window.addEventListener("focus", again)
    return () => {
      live = false
      clearInterval(every)
      window.removeEventListener("focus", again)
    }
    // and from the start when another workspace opens: its projects in, the last one's out
  }, [discover, mergeKept, readKept, settings.workspace])
  /** One project's items read again from its folder, the project found first if the page hasn't got it: an item a
   *  session outside raea just showed (`raea show`, host/show.ts) is in the feed once this resolves. */
  // (or, for a project of a workspace not open, the one it was in: an agent at work there reads its own cards; they stay
  // out of this workspace's views, which list its projects only). Answers with what it read.
  const pullItems = useCallback(
    async (project: string) => {
      if (!world.projects.some((p) => p.id === project) && !knownProject(project)) await discover()
      const p = knownProject(project)
      if (!p) return []
      const read = await readKept([p])
      mergeKept(read)
      return read
    },
    [discover, mergeKept, readKept],
  )

  // what a note's routing reads after it's sent: the newest items and briefs, not the ones of that render
  const latestItems = useRef(items)
  latestItems.current = items
  const latestBriefs = useRef<Record<string, string>>({})
  const addNote = useCallback(
    (itemId: string, text: string, pin?: Pin, route = true, comments?: string[]) => {
      // a note that sends edit comments names them: they're the tasks it hands the agent (model/tasks.ts)
      const note: Note = { id: noteId("n-new"), text, author: { kind: "person", name: myName() }, when: now(), pin, ...(comments?.length ? { comments } : {}) }
      update(itemId, (i) => ({ ...i, notes: [...i.notes, note] }))
      // the note goes on to the agent that posted the item, as the verb it asks for
      const item = latestItems.current.find((i) => i.id === itemId)
      if (!item || !route) return note.id
      routeNote({ ...agentDeps(item.project), item: () => latestItems.current.find((i) => i.id === itemId) }, note).catch((e: Error) =>
        console.warn("the note didn't reach its agent:", e.message),
      )
      return note.id
    },
    [update],
  )

  const addComment = useCallback(
    (itemId: string, text: string, pin?: Pin, on?: string, kind?: CommentKind, files?: Attachment[]) => {
      const c: Comment = { id: noteId("cm"), text, author: { kind: "person", name: myName() }, when: now(), ...(on ? {} : { pin, kind }), ...(files?.length ? { files } : {}) }
      update(itemId, (i) => ({
        ...i,
        comments: on ? (i.comments ?? []).map((t) => (t.id === on ? { ...t, replies: [...(t.replies ?? []), c] } : t)) : [...(i.comments ?? []), c],
      }))
      return c.id
    },
    [update],
  )
  const resolveComment = useCallback(
    // reopening a task an agent marked done makes it an edit to send again (model/tasks.ts reopened)
    (itemId: string, commentId: string, resolved: boolean) =>
      update(itemId, (i) => ({ ...i, comments: (i.comments ?? []).map((t) => (t.id !== commentId ? t : resolved ? { ...t, resolved } : reopened(t))) })),
    [update],
  )
  const sendComment = useCallback(
    (itemId: string, commentId: string) => {
      const c = latestItems.current.find((i) => i.id === itemId)?.comments?.find((t) => t.id === commentId)
      if (!c || c.sent) return
      const sentAs = addNote(itemId, forAgent(c), c.pin, true, [c.id])
      update(itemId, (i) => ({ ...i, comments: (i.comments ?? []).map((t) => (t.id === commentId ? { ...t, sent: sentAs } : t)) }))
    },
    [addNote, update],
  )
  const setCommentKind = useCallback(
    (itemId: string, commentId: string, kind: CommentKind) => update(itemId, (i) => ({ ...i, comments: (i.comments ?? []).map((t) => (t.id === commentId ? { ...t, kind } : t)) })),
    [update],
  )
  const editComment = useCallback(
    (itemId: string, commentId: string, text: string) =>
      update(itemId, (i) => ({ ...i, comments: (i.comments ?? []).map((t) => (t.id === commentId && !t.sent ? { ...t, text } : t)) })),
    [update],
  )
  /** the queued edits go to the item's agent together: one note, one line each (with where it's pinned), so the agent
   *  answers them in one next version instead of one version a comment */
  const sendComments = useCallback(
    (itemId: string, commentIds: string[]) => {
      const item = latestItems.current.find((i) => i.id === itemId)
      const cs = (item?.comments ?? []).filter((t) => commentIds.includes(t.id) && !t.sent)
      if (!item || !cs.length) return
      // a comment in a scene's space says where that is (several: under each; one alone carries its pin, which says it)
      const where = (c: Comment) => (cs.length > 1 ? spaceLines(c.pin).map((l) => `\n   ${l}`).join("") : "")
      const said = cs.length === 1 ? forAgent(cs[0]) : cs.map((c, n) => `${n + 1}. ${c.pin ? `[${pinLabel(c.pin, item)}] ` : ""}${forAgent(c)}${where(c)}`).join("\n")
      // what the person changed by hand in a scene goes with the round, uncounted, and is then forgotten
      const hand = byHandLines(item)
      const text = hand ? `${said}\n\n${hand}` : said
      const ids = new Set(cs.map((c) => c.id))
      const sent = (route: boolean) => {
        const sentAs = addNote(itemId, text, cs.length === 1 ? cs[0].pin : undefined, route, cs.map((c) => c.id))
        update(itemId, (i) => ({ ...i, ...(i.type === "scene" && i.byHand ? { byHand: [] } : {}), comments: (i.comments ?? []).map((t) => (ids.has(t.id) ? { ...t, sent: sentAs } : t)) }))
      }
      // posted from outside raea: the edits go to its poster's inbox as one line, each with its place, and are marked
      // sent once it has them (docs/agents.feature A3b). A poster whose session is no longer open reads no inbox: the
      // round then goes to the workspace's own agent in a session the feed shows at work, and the item is that
      // session's from then on. An author named over a connection (A4b: no inbox) is that connection's, as any item:
      // it was sent to an inbox it doesn't have, and its edits waited for good (Shane 11-13: "reestablish connection to the agent
      // if not already established in case the window was closed or something happened to the session and thus we
      // should see the agent running in the raea ui")
      if (item.by?.inbox && !item.by.gone) {
        const by = item.by
        return void toPoster(item, text, cs, undefined, (pics) => update(itemId, (i) => ({ ...i, comments: (i.comments ?? []).map((c) => (pics[c.id] ? { ...c, frame: pics[c.id].path } : c)) })))
          .then(() => posterOpen(by.inbox))
          .then(
            (open) => {
              sent(false)
              if (open) return
              const project = world.projects.find((p) => p.id === item.project)
              if (!project) return
              const ws = workspaceOf(project)
              const { member, model } = primaryOf(ws, latestSettings.current)
              // no AI picked (there is no default, chat/provider.ts): the edits stay on the item, as they were sent
              if (!member) return console.warn(`${by.name}'s session is closed, and no AI is picked to take its edits`)
              const source = "source" in item && typeof item.source === "string" ? item.source : undefined
              const prompt = `${notePrompt(item, { text })}\n\n(${by.name} posted this item from a session outside raea that is no longer open, so this round is yours.${source ? ` Its source is ${source}.` : ""})`
              const conn = startTask(ws, member, item.project, text, setThread, prompt, undefined, model)
              update(itemId, (i) => ({ ...i, connection: conn, by: i.by && { ...i.by, gone: true } }))
            },
            (e: Error) => console.warn(`the edits didn't reach ${by.name}:`, e.message),
          )
      }
      sent(true)
    },
    [addNote, update, setThread],
  )
  /** what an agent's work reads and writes as it goes: the newest items and brief, never the ones of one render */
  function agentDeps(project: string): TasteDeps {
    return {
      director: (p) => director(p),
      reviewer: (p) => reviewer(p),
      items: () => latestItems.current,
      brief: () => latestBriefs.current[project] ?? "",
      setBrief: (src) => {
        latestBriefs.current = { ...latestBriefs.current, [project]: src }
        setBriefs((b) => ({ ...b, [project]: src }))
      },
      updateItem: update,
      addItem: (posted) => {
        const x = homed(posted)
        latestItems.current = [x, ...latestItems.current]
        setItems((all) => [x, ...all])
        keep(x)
      },
      setWorking: (agent, on) => {
        // a session's id names that session; an agent's id, its first (one agent can have a session in many projects)
        const c = world.connections.find((x) => x.id === agent) ?? world.connections.find((x) => x.agent === agent)
        if (!c) return
        c.working = on ? { since: new Date().toISOString(), on } : undefined
        setWorldRev((r) => r + 1)
      },
    }
  }
  const critique = useCallback((itemId: string) => {
    const item = latestItems.current.find((i) => i.id === itemId)
    if (item?.type === "watch" || item?.type === "play") critiqueItem(agentDeps(item.project), item).catch((e: Error) => console.warn("the critique didn't run:", e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const polishItem = useCallback((itemId: string) => {
    const item = latestItems.current.find((i) => i.id === itemId)
    if (item?.type === "watch") polish(agentDeps(item.project), item).catch((e: Error) => console.warn("polish didn't run:", e.message))
    if (item?.type === "play") polishPlay(agentDeps(item.project), item).catch((e: Error) => console.warn("polish didn't run:", e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handEditItem = useCallback((of: string | WatchItem, edit: HandEdit) => {
    const item = typeof of === "string" ? latestItems.current.find((i) => i.id === of) : of
    if (item?.type !== "watch" && item?.type !== "listen") return Promise.reject(new Error("only a watch or listen item can be edited by hand"))
    return handEdit(agentDeps(item.project), item, edit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const recordPlayItem = useCallback((itemId: string) => {
    const item = latestItems.current.find((i) => i.id === itemId)
    if (item?.type !== "play") return Promise.reject(new Error("only a game can be played"))
    return recordPlay(agentDeps(item.project), item)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const correctItem = useCallback((itemId: string, said: string) => {
    const item = latestItems.current.find((i) => i.id === itemId)
    if (item) recordCorrection(agentDeps(item.project), item, { by: "note", said }).catch((e: Error) => console.warn("the taste loop didn't run:", e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const answerTasteItem = useCallback((askId: string, answer: string) => {
    const ask = latestItems.current.find((i) => i.id === askId)
    if (ask?.type !== "ask" || !ask.taste) return Promise.reject(new Error("not a taste proposal"))
    return answerTaste(agentDeps(ask.project), ask, answer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setStatus = useCallback((itemId: string, status: Status) => update(itemId, (i) => ({ ...i, status })), [update])

  const sendResult = useCallback(
    (itemId: string, result: string) => {
      const item = items.find((i) => i.id === itemId)
      const agent = world.connections.find((c) => c.id === item?.connection)?.agent
      update(itemId, (i) => ({
        ...i,
        status: "done",
        notes: [...i.notes, { id: noteId("n-new"), text: result, author: { kind: "person", name: myName() }, when: now() }],
      }))
      // shown from outside raea (`raea show`): the result goes to its poster's inbox (docs/agents.feature A3b)
      if (item?.by) {
        if (item.by.inbox) void toInbox(item, { kind: "result", text: result }).catch((e: Error) => console.warn("the result didn't reach its poster:", e.message))
        return
      }
      // the result goes to the agent that made the artifact as its next message, over its ACP session
      const relayed = !!item && promptSession(item.connection, resultPrompt(item, result))
      // the sample world's agents have no session: a stand-in answers as the connection would carry it back
      if (agent && !relayed)
        window.setTimeout(
          () =>
            update(itemId, (i) => ({
              ...i,
              notes: [
                ...i.notes,
                { id: noteId("n-new"), text: `Got it: ${result.replace(/^Picked \d+, /, "")}. Building the cut around it.`, author: { kind: "agent", agent }, when: now() },
              ],
            })),
          700,
        )
    },
    [items, update],
  )
  const answerPoster = useCallback(
    async (itemId: string, answers: Record<string, string>) => {
      const item = items.find((i) => i.id === itemId)
      if (!item || item.type !== "ask" || !item.by?.inbox) throw new Error(`${item?.by?.name ?? "its poster"} has no inbox to send to`)
      const text = item.questions.map((q) => `${q.ask} ${answers[q.key] ?? q.guess}`).join("\n")
      await toInbox(item, { kind: "answer", text, answers })
      update(itemId, (i) => ({ ...i, status: "done", answers }) as Item)
    },
    [items, update],
  )
  const correctAsk = useCallback(
    async (itemId: string, commentId: string, ask: number | undefined, text: string) => {
      const item = latestItems.current.find((i) => i.id === itemId)
      const words = text.trim()
      if (!item?.by?.inbox || !words) throw new Error(`${item?.by?.name ?? "its poster"} has no inbox to send to`)
      await toInbox(item, { kind: "correction", comment: commentId, ...(ask ? { ask } : {}), text: words })
      const at = new Date().toISOString()
      update(itemId, (i) => ({
        ...i,
        comments: (i.comments ?? []).map((c) => (c.id === commentId && c.task ? { ...c, task: { ...c.task, corrections: [...(c.task.corrections ?? []), { ...(ask ? { ask } : {}), text: words, at }] } } : c)),
      }))
    },
    [update],
  )

  const signClip = useCallback(
    async (itemId: string, commentId: string, ask: number) => {
      const item = latestItems.current.find((i) => i.id === itemId)
      const clip = item?.comments?.find((c) => c.id === commentId)?.task?.clips?.find((x) => x.ask === ask)
      if (!clip) throw new Error(`no clip to sign under ask ${ask}`)
      if (!item?.by?.inbox) throw new Error(`${item?.by?.name ?? "its poster"} has no inbox to send to`)
      const name = await signedInName()
      const when = new Date().toISOString()
      await toInbox(item, { kind: "sign", comment: commentId, ask, render: clip.render, ...(name ? { name } : {}), when })
      const signed = { ...(name ? { name } : {}), at: when }
      update(itemId, (i) => ({
        ...i,
        comments: (i.comments ?? []).map((c) => (c.id === commentId && c.task ? { ...c, task: signedTask(c.task, ask, clip.render, signed) } : c)),
      }))
    },
    [update],
  )

  // agents and feeds live on the mock world itself (every view reads it); a revision makes the views re-read
  const [worldRev, setWorldRev] = useState(0)
  // the workspace's agents from its folder (host/agents.ts), once a page load for each workspace opened (A6b)
  useEffect(() => {
    let live = true
    void hydrateAgents(settings.workspace).then((added) => live && added && setWorldRev((r) => r + 1))
    return () => void (live = false)
  }, [settings.workspace])
  const addAgent = useCallback((a: { name: string; role: string; launch: Launch; hue?: number; workspace: string; instructions?: string }) => {
    const id = agentId(a.name)
    const used = new Set(agentsIn(a.workspace).map((x) => x.hue))
    const agent: Agent = {
      id,
      name: a.name,
      role: a.role,
      workspace: a.workspace === DEFAULT_WORKSPACE.id ? undefined : a.workspace,
      launch: a.launch,
      hue: a.hue ?? [0, 1, 2, 3, 4, 5, 6, 7].find((h) => !used.has(h)) ?? seq % 8,
      ...(a.instructions?.trim() ? { instructions: a.instructions.trim() } : {}),
    }
    world.agents.push(agent)
    void saveAgent(agent)
    setWorldRev((r) => r + 1)
    return agent
  }, [])
  const updateAgent = useCallback((id: string, patch: Partial<Omit<Agent, "id" | "workspace">>) => {
    const agent = world.agents.find((a) => a.id === id)
    if (!agent) throw new Error(`no agent ${id}`)
    Object.assign(agent, patch)
    // a field cleared in the editor (instructions, launch) goes, not saved as undefined
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (agent as unknown as Record<string, unknown>)[k]
    void saveAgent(agent)
    setWorldRev((r) => r + 1)
  }, [])
  const call = useCallback((agentId: string, project: string) => {
    const known = sessionIn(agentId, project)
    const c = openSession(agentId, project)
    const agent = world.agents.find((a) => a.id === agentId)
    const src = latestBriefs.current[project]
    if (agent && src !== undefined) {
      const next = addAgentLine(src, agent.name, agent.role)
      if (next !== src) {
        latestBriefs.current = { ...latestBriefs.current, [project]: next }
        setBriefs((b) => ({ ...b, [project]: next }))
      }
    }
    if (!known) setWorldRev((r) => r + 1)
    return c
  }, [])
  const addFeed = useCallback((f: { name: string; project: string; query: string; by: Author; mode?: FeedMode; tags?: string[] }) => {
    const feed: Feed = {
      id: `f-new-${Date.now().toString(36)}${++seq}`,
      project: f.project,
      name: f.name,
      query: f.query || undefined,
      by: f.by,
      mode: f.mode,
      tags: f.tags?.length ? f.tags : undefined,
    }
    world.feeds.push(feed)
    setWorldRev((r) => r + 1)
    return feed
  }, [])
  const addItem = useCallback(
    (posted: Item) => {
      const item = homed(posted)
      latestItems.current = [item, ...latestItems.current]
      setItems((all) => [item, ...all])
      keep(item)
    },
    [keep],
  )
  /** raea itself in the project (raea docs/agents.feature A2b): the critique's findings are posted as raea, never by an
   *  agent named Critic, and comments on the work are all it posts */
  const reviewer = useCallback((project: string) => {
    const agent = raeaAgent(channelWorkspace(project))
    if (!sessionIn(agent.id, project)) {
      openSession(agent.id, project)
      setWorldRev((r) => r + 1)
    }
    return agent
  }, [])
  /** raea itself in the project: the brief's planner (src/director), which plans and asks, and takes what people
   *  write in the composer; no Director is made in the workspace (A2a) */
  const director = reviewer
  // an ACP session's turn is its agent working, for as long as it runs (src/agent/activity.ts)
  useEffect(() => trackTurns(() => world.connections, () => setWorldRev((r) => r + 1)), [])
  const setWorking = useCallback((agent: string, on?: string) => {
    // a session's id names that session; an agent's id, its first (one agent can have a session in many projects)
    const c = world.connections.find((x) => x.id === agent) ?? world.connections.find((x) => x.agent === agent)
    if (!c) return
    c.working = on ? { since: new Date().toISOString(), on } : undefined
    setWorldRev((r) => r + 1)
  }, [])

  const [briefs, setBriefs] = useState<Record<string, string>>(BRIEFS)
  latestBriefs.current = briefs
  // each project's brief as kept in its folder (host/feed-items.ts brief.md, Shane 11-09: "make sure it saves"): read
  // once a project is in, a kept one over the built-in unless the page has changed it since; and each change kept a
  // moment later, so the board's tasks are there after a reload or a restart. The demo world keeps nothing.
  const keptBriefs = useRef<Record<string, string>>({ ...BRIEFS })
  const briefsRead = useRef(new Set<string>())
  // the projects whose kept brief has come back (or there was none): only then are its ## Tasks moved into the brief's plan
  const briefsSettled = useRef(new Set<string>())
  const [settledRev, setSettledRev] = useState(0)
  useEffect(() => {
    if (demo) keepPlansInPage()
    for (const p of world.projects) {
      if (briefsRead.current.has(p.id)) continue
      briefsRead.current.add(p.id)
      const settle = () => (briefsSettled.current.add(p.id), setSettledRev((n) => n + 1))
      if (demo) {
        settle()
        continue
      }
      const before = latestBriefs.current[p.id]
      fetch("/host/feed-items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "brief-read", workspace: workspaceNameOf(p.id), project: p.id }) })
        .then((r) => (r.ok ? (r.json() as Promise<{ text?: string | null }>) : { text: null }))
        .then(({ text }) => {
          if (typeof text !== "string" || latestBriefs.current[p.id] !== before) return
          keptBriefs.current[p.id] = text
          latestBriefs.current = { ...latestBriefs.current, [p.id]: text }
          setBriefs((b) => ({ ...b, [p.id]: text }))
        })
        .catch(() => {})
        .finally(settle)
    }
  }, [worldRev])
  // a brief's ## Tasks moved into the project's plan, once a page load (raea docs/plan.feature PL4c): the plan is
  // where tasks live; the brief keeps the rest
  const migrated = useRef(new Set<string>())
  useEffect(() => {
    for (const id of briefsSettled.current) {
      const src = latestBriefs.current[id]
      if (migrated.current.has(id) || !src || !/^##\s+tasks\s*$/im.test(src)) continue
      migrated.current.add(id)
      void migrateBrief(id, src).then(
        (next) => {
          const now = latestBriefs.current[id]
          if (next === undefined || now === undefined) return
          const kept = now === src ? next : stripTasks(now)
          latestBriefs.current = { ...latestBriefs.current, [id]: kept }
          setBriefs((b) => ({ ...b, [id]: kept }))
        },
        (e: Error) => console.warn(`the brief's tasks stay in the brief of ${id}: ${e.message}`),
      )
    }
  }, [briefs, settledRev])
  useEffect(() => {
    if (demo) return
    const t = window.setTimeout(() => {
      for (const [id, text] of Object.entries(briefs)) {
        if (keptBriefs.current[id] === text || !world.projects.some((p) => p.id === id)) continue
        keptBriefs.current[id] = text
        void fetch("/host/feed-items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "brief-save", workspace: workspaceNameOf(id), project: id, text }) }).catch(() => {})
      }
    }, 400)
    return () => window.clearTimeout(t)
  }, [briefs])
  // the newest brief at once, so an agent's work started in the same tick (a critique after the Director's write)
  // edits it rather than the one before
  // an @mention of one of the workspace's agents, in a task or the composer's card, calls it into the channel: its
  // session opens there and it joins the About's ## Agents (docs/organize.md)
  const setBrief = useCallback((project: string, written: string) => {
    let src = written
    let opened = false
    const b = parseBrief(written)
    const named = new Set([...b.tasks.flatMap((t) => t.agents), ...b.agents.map((a) => a.name.toLowerCase())])
    for (const name of named) {
      const agent = agentNamed(channelWorkspace(project), name)
      if (!agent) continue
      if (!sessionIn(agent.id, project)) {
        openSession(agent.id, project)
        opened = true
      }
      src = addAgentLine(src, agent.name, agent.role)
    }
    latestBriefs.current = { ...latestBriefs.current, [project]: src }
    setBriefs((all) => ({ ...all, [project]: src }))
    if (opened) setWorldRev((r) => r + 1)
  }, [])
  const updateProject = useCallback((id: string, change: { name?: string; mark?: Mark | null }) => {
    const p = world.projects.find((x) => x.id === id)
    if (!p) return
    if (change.name && change.name !== p.name) {
      const src = latestBriefs.current[id]
      const title = `# ${p.name}`
      if (src !== undefined && src.split("\n")[0] === title) {
        const next = `# ${change.name}${src.slice(title.length)}`
        latestBriefs.current = { ...latestBriefs.current, [id]: next }
        setBriefs((b) => ({ ...b, [id]: next }))
      }
      p.name = change.name
      renaming.current.set(id, change.name)
      // a write that failed leaves the name to disk's (the listing after it says what's kept)
      keepTitle(id, change.name).then((kept) => kept || renaming.current.delete(id))
    }
    if (change.mark !== undefined) {
      p.mark = change.mark ?? undefined
      keepMark(id, change.mark)
    }
    setWorldRev((r) => r + 1)
  }, [])
  const nestProject = useCallback(async (id: string, parent: string | null) => {
    const p = world.projects.find((x) => x.id === id)
    if (!p) throw new Error(`no project ${id}`)
    const why = cantNest(id, parent, world.projects)
    if (why) throw new Error(why)
    const was = p.parent
    if ((was ?? null) === parent) return
    const put = (to: string | null | undefined) => {
      if (to) p.parent = to
      else delete p.parent
      setWorldRev((r) => r + 1)
    }
    put(parent)
    try {
      const r = await fetch("/host/project-parent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(id), project: id, parent }) })
      if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
    } catch (e) {
      put(was)
      throw e
    }
  }, [])
  const addProject = useCallback((p: { name: string; logline: string; workspace?: string; mark?: Mark; fingerprint?: string }) => {
    // unique across runs, not only this page's: a project's folder (<workspace>/projects/ID) outlives the page, and a
    // second "p-new-1" after a restart found the first one's folder there
    const tag = `${Date.now().toString(36)}${++seq}`
    const id = `p-new-${tag}`
    const project: Project = { id, name: p.name, libraries: world.libraries.map((l) => l.id), workspace: p.workspace, mark: p.mark }
    // its feed's id is the one the listing of this computer gives it after a reload (model/disk.ts fromDisk: f-<project>), so
    // the address the person is at still names it then
    const feed: Feed = { id: `f-${id}`, project: id, name: "All" }
    world.projects.push(project)
    world.feeds.push(feed)
    const brief = starterBrief(p.name, p.logline)
    setBriefs((b) => ({ ...b, [id]: brief }))
    // its folder: a project in its workspace's repo under raea.root (host/projects.ts), that repo a private one on the
    // person's GitHub with media in raea's storage (host/repo.ts); signed out, it stays local
    void fetch("/host/repo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create", workspace: workspaceNameOf(id), project: id, name: p.name }) })
      .then(async (r) => r.ok || console.warn(`no repo for ${p.name}: ${await r.text()}`), () => undefined)
      // its mark kept with it once its folder is made
      .then(() => p.mark && keepMark(id, p.mark))
      // and the fingerprint picked for it (fingerprint/FingerprintField.tsx)
      .then(() => void (p.fingerprint && keepFingerprint(id, p.fingerprint).catch((e: Error) => console.warn(`couldn't keep ${p.fingerprint} with ${p.name}: ${e.message}`))))
    director(id)
    setWorldRev((r) => r + 1)
    return { project, feed }
  }, [director])

  const value = useMemo(
    () => ({ items, itemsNow: () => latestItems.current, byId: new Map(items.map((i) => [i.id, i])), reading, addNote, addComment, resolveComment, sendComment, setCommentKind, editComment, sendComments, reviewer, setStatus, sendResult, pullItems, answerPoster, correctAsk, signClip, addAgent, updateAgent, call, addFeed, addProject, updateProject, nestProject, briefs, setBrief, worldRev, addItem, updateItem: update, director, setWorking, critique, polish: polishItem, handEdit: handEditItem, recordPlay: recordPlayItem, correct: correctItem, answerTaste: answerTasteItem }),
    [items, reading, addNote, addComment, resolveComment, sendComment, setCommentKind, editComment, sendComments, reviewer, setStatus, sendResult, pullItems, answerPoster, correctAsk, signClip, addAgent, updateAgent, call, addFeed, addProject, updateProject, nestProject, briefs, setBrief, worldRev, addItem, update, director, setWorking, critique, polishItem, handEditItem, recordPlayItem, correctItem, answerTasteItem],
  )
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

/** A project's mark into its workspace's file (host/projects.ts setMark), so a reload, or the workspace opened on
 *  another computer, draws it too; null clears it. */
function keepMark(project: string, mark: Mark | null) {
  void fetch("/host/project-mark", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, mark }) })
    .then(async (r) => r.ok || console.warn(`${project}'s mark wasn't kept: ${await r.text()}`), () => undefined)
}

/** A project's new name into its brief.ts title (host/projects.ts setTitle), what the sidebar reads back on a reload */
function keepTitle(project: string, name: string): Promise<boolean> {
  return fetch("/host/project-title", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, name }) }).then(
    async (r) => {
      const kept = r.ok && ((await r.json()) as { kept?: boolean }).kept === true
      if (!kept) console.warn(`${project}'s new name wasn't kept${r.ok ? ": it has no brief.ts" : `: ${await r.text()}`}`)
      return kept
    },
    () => false,
  )
}

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}
