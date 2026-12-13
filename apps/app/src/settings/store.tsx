import type { Workspace } from "@/model/types"
import type { Look } from "@/model/looks"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { DEFAULT_RULES, type FeedRules } from "@/model/curate"
import { host } from "./ui"
import { rememberNames } from "@/model/agents"
import { chatMember } from "@/chat/provider"
import { rememberWorkspaces, workspaceNameOf } from "@/model/workspace"

export type LibraryView = "grid" | "list" | "kinds"

/** Where archived projects are backed up. A project is plain Git with LFS pointers, so any of these holds all of it.
 *  "cloud" isn't available yet (raea's storage for backups isn't built): Settings offers folder and git. */
export type BackupTarget = "none" | "cloud" | "folder" | "git"

export interface Backup {
  to: BackupTarget
  /** for "folder": a path on this device or a mounted drive */
  folder: string
  /** for "git": a remote URL; LFS objects go to the remote's LFS store */
  remote: string
  /** back a project up as soon as it is archived */
  onArchive: boolean
  /** per project id: when it was last backed up, and where */
  last: Record<string, { when: string; to: BackupTarget }>
  /** per project id: why its last backup failed, until one works */
  failed?: Record<string, string>
}

/** Everything a person can set. One typed object, kept per viewer in this browser; agents never see it. */
export interface Settings {
  /** per feed id: pins, version consolidation, mutes, hides */
  feeds: Record<string, FeedRules>
  /** the notes rail beside a detail view: collapsed until the person opens it, then as they last left it. (It was
   *  `notesOpen`, open by default; renamed so the saved `true` of the old default doesn't keep it open.) */
  notesRail: boolean
  libraryView: LibraryView
  /** debug: each feed entry says which rules put it there, and what the rules hid shows in place */
  explain: boolean
  /** where every feed and the Inbox put the newest: at the top under the composer (the default), or at the bottom over
   *  it, as a chat reads (Shane 11-12: "switch timeline direction ... top to bottom or bottom to top") */
  feedNewest?: "top" | "bottom"
  /** debug: item ids on cards and in the detail header */
  showIds: boolean
  /** the interface's sounds (src/hardware: keys, switches, knobs, faders, popups), on unless turned off; never a film's,
   *  a sound item's or a game's audio (docs/hardware.feature HW4a) */
  sounds?: boolean
  /** light or dark, or the system's (raea.app v3: v3/scheme.ts) */
  scheme?: "system" | "light" | "dark"
  /** archived projects by id, with when they were archived. Out of the sidebar, agents disconnected, nothing deleted */
  archived: Record<string, string>
  backup: Backup
  /** side panels' widths by panel id (src/ui/resize.tsx); a panel not here has its own */
  widths: Record<string, number>
  /** panels' heights by panel id, as their top edge was dragged (the timeline's tracks area under a film, a sound, a
   *  scene or an item: src/ui/resize.tsx usePanelHeight); a panel not here sizes itself */
  heights?: Record<string, number>
  /** the sidebar's panes folded to their header (Starred, Channels, Agents, Libraries), by pane id */
  collapsed: Record<string, boolean>
  /** channels and feeds starred to the top of the sidebar, by id, in the order starred */
  starred: string[]
  /** the projects' order in the rail as they were dragged, per workspace id: each project's place among the ones beside
   *  it (shell2/railDrag.tsx); a project not here comes after, in the order it was made */
  railOrder?: Record<string, string[]>
  /** what each library is for, in the person's words, per workspace id and library key (library/places.ts: "ix:<root>"
   *  an indexed place, "lib:<id>" a raea library); every agent is told them (Shane 11-15: "tell my agents how they work
   *  or where things go"). Kept on this computer until raea-api keeps a cloud library's (docs/libraries.md) */
  libraryNotes?: Record<string, Record<string, string>>
  /** where agents save finished work, per workspace id: a library's key and a folder in it */
  saveTo?: Record<string, { library: string; folder?: string }>
  /** compositions and components pinned in each project ("composition:<id>", "component:<id>"), in the order pinned:
   *  first in its Compositions table and under its folder in the sidebar */
  pins: Record<string, string[]>
  /** the workspace the sidebar shows */
  workspace: string
  /** workspaces made on this machine, beside the default one */
  workspaces: Workspace[]
  /** workspaces taken out of the switcher (their folders stay on disk; "Show hidden" brings them back) */
  hiddenWorkspaces?: string[]
  /** Chat's threads by connection id: the chats made here and what's known of any session (its name, when it was last
   *  written to, when it was archived). A session with no entry is active and unnamed. */
  threads: Record<string, Thread>
  /** the primary (raea docs/agents.feature A6a, Settings → Agents): what the workspace's own chats run on, at its
   *  root, and every chat, feed message and task where nothing else is picked. A provider's id (kimi, claude-acp, ...)
   *  or one of the person's agents' ids; the default provider when unset or gone. New chat starts on it, and a pick
   *  there is that chat's alone */
  chatOn?: string
  /** the primary's model on each provider, by provider id (a value of its model option); the provider's own default
   *  when unset */
  chatModel?: Record<string, string>
  /** agents' looks that aren't in an agent's own file (model/looks.ts): the primary's under `primary`, so it stays when
   *  the AI under it changes; an AI a chat runs on bare, by its id */
  looks?: Record<string, Look>
  /** what the person calls each AI, by provider id (onboarding's face step, Settings → Agents): its name in the sidebar,
   *  its chats, the feed and @ mentions; the AI's own name ("Claude") when unset */
  names?: Record<string, string>
  /** agents taken out of the sidebar's Agents (its right-click Archive), by member id, with when: kept, and back from
   *  Settings → Agents; the primary always shows */
  archivedAgents?: Record<string, string>
  /** what `chatOn` named before, newest first: an AI that stops being the primary stays in the sidebar's Agents, so
   *  it's there to make the primary again (set keeps it; withPrimary) */
  pastPrimaries?: string[]
  /** the heads look at the pointer; off, they glance about on their own (Settings → Agents) */
  headsFollow?: boolean
  /** what each project's chats start on, by project id (Shane 11-15: "I would assign a project like a default agent or
   *  just even just the provider agent"): one of the person's agents' ids or a provider's, with the provider's model.
   *  The primary when unset. Set in Edit project; a pick in New chat stays that chat's */
  projectOn?: Record<string, { on?: string; model?: string }>
  /** projects that open on their work, the chat in the panel beside it (Shane 11-15: "the ability to make a project
   *  feed first or chat first"), by project id. Chat first when unset. Set in Edit project or the project's menu */
  projectFirst?: Record<string, "feed">
  /** how loud every player plays, 0..1 (ui/Volume.tsx): full when unset */
  volume?: number
  /** every player muted; the level is kept for unmuting. Sound is on when unset */
  muted?: boolean
}

export interface Thread {
  workspace: string
  agent: string
  /** where the session works: the workspace's own folder (`ws-<workspace>`) for a workspace chat, else a project */
  project: string
  created: string
  /** the first thing the person wrote in it */
  title?: string
  last?: string
  /** when it was archived: out of the active list, its session kept */
  archived?: string
  /** started on the New chat page: raea's context and the person's tools, whatever it runs on (src/chat/SessionView) */
  chat?: boolean
  /** the model it runs on (New chat's pick: Launch.model); the agent's own default when unset */
  model?: string
  /** the person named it (chat/ChatName.tsx): no naming from its messages replaces the title */
  renamed?: boolean
  /** its own colour, one of the eight hues; its agent's when unset */
  hue?: number
  /** what it is filed under when it has no project: `global` for an ask made from the Inbox, across the workspace */
  tags?: string[]
  /** the folder its agent runs in, when it isn't the project's own: the one a session started outside raea ran in */
  cwd?: string
  /** onboarding's first project's chat: its AI runs fenced to the project's folder (Launch.allowFolder, raea
   *  docs/onboarding.feature OB-8), so the starter's work goes ahead without asking; only what reaches outward asks */
  fenced?: boolean
  /** it is a session started outside raea, opened here as a chat (src/chat/outside.ts) */
  outside?: { id: string; harness: string; name: string }
  /** what the person set with /goal (src/chat/goal.ts): its agent keeps working until it says the goal is met */
  goal?: Goal
  /** the voice notes sent in it, by file (chat/voiceNote.ts): how long each runs and its waveform, to play it back */
  voices?: Record<string, { duration: number; peaks: number[] }>
}

/** A chat's goal (/goal CONDITION): checked each time its agent stops, until met, paused or cleared. */
export interface Goal {
  text: string
  set: string
  /** how many times raea has asked the agent to check it */
  checks: number
  /** when the agent said it was met, and how it checked */
  met?: string
  how?: string
  /** stopped asking (the person pressed Stop, the session closed, too many checks), and why */
  paused?: string
  why?: string
}

export const DEFAULT_BACKUP: Backup = { to: "none", folder: "", remote: "", onArchive: true, last: {} }

export const DEFAULT_SETTINGS: Settings = { feeds: {}, notesRail: false, libraryView: "grid", explain: false, showIds: false, archived: {}, backup: DEFAULT_BACKUP, widths: {}, collapsed: { chats: true }, starred: [], pins: {}, workspace: "w-default", workspaces: [], threads: {} }

/** Settings with `on` the primary, and what was the primary kept in pastPrimaries (the sidebar's Agents shows it). */
export function withPrimary(s: Settings, on: string | undefined): Settings {
  const was = s.chatOn
  if (!was || was === on) return { ...s, chatOn: on }
  return { ...s, chatOn: on, pastPrimaries: [was, ...(s.pastPrimaries ?? []).filter((x) => x !== was && x !== on)].slice(0, 8) }
}

const KEY = "raea.settings"

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SETTINGS
    const saved = JSON.parse(raw) as Partial<Settings>
    // the Chats pane starts folded (workspace chats are the exception, the projects are the work) until it is opened
    return { ...DEFAULT_SETTINGS, ...saved, backup: { ...DEFAULT_BACKUP, ...saved.backup }, collapsed: { ...DEFAULT_SETTINGS.collapsed, ...saved.collapsed } }
  } catch {
    return DEFAULT_SETTINGS
  }
}

interface Store {
  settings: Settings
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  rules: (feed: string) => FeedRules
  setRules: (feed: string, f: (r: FeedRules) => FeedRules) => void
  /** changes one of Chat's threads from its latest value (undefined: not known yet) */
  setThread: (id: string, f: (t: Thread | undefined) => Thread) => void
  reset: () => void
  archive: (project: string) => void
  restore: (project: string) => void
  /** copies the project's repo to the backup destination (host/desk.ts) and records when; a failure is kept in
   *  backup.failed and thrown */
  backUp: (project: string) => Promise<void>
}

const SettingsContext = createContext<Store | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load)
  rememberWorkspaces(settings.workspaces)
  rememberNames(settings.names)
  const latest = useRef(settings)
  latest.current = settings

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings))
    } catch {
      // storage blocked: settings last for this visit only
    }
    // raea.app v3 (v3/desktop.ts): the agent picked here runs this Mac's own projects
    // (one of the person's agents runs on its AI: the AI is what's told)
    ;(globalThis as { raeaDesktop?: { settingsSaved?: (s: { chatOn?: string; scheme?: Settings["scheme"] }) => void } }).raeaDesktop?.settingsSaved?.({ chatOn: chatMember(settings.workspace, settings.chatOn)?.provider, scheme: settings.scheme })
  }, [settings])

  const set = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((s) => (key === "chatOn" ? withPrimary(s, value as string | undefined) : { ...s, [key]: value })),
    [],
  )
  const rules = useCallback((feed: string) => ({ ...DEFAULT_RULES, ...settings.feeds[feed] }), [settings.feeds])
  const setRules = useCallback(
    (feed: string, f: (r: FeedRules) => FeedRules) => setSettings((s) => ({ ...s, feeds: { ...s.feeds, [feed]: f({ ...DEFAULT_RULES, ...s.feeds[feed] }) } })),
    [],
  )
  const setThread = useCallback((id: string, f: (t: Thread | undefined) => Thread) => setSettings((s) => ({ ...s, threads: { ...s.threads, [id]: f(s.threads?.[id]) } })), [])
  const reset = useCallback(() => setSettings(DEFAULT_SETTINGS), [])
  const backUp = useCallback(async (project: string) => {
    const b = latest.current.backup
    const mark = (f: (x: Backup) => Backup) => setSettings((s) => ({ ...s, backup: f(s.backup) }))
    try {
      if (b.to !== "folder" && b.to !== "git") throw new Error("Pick a folder or a Git remote to back up to first.")
      const r = await host<{ when: string }>("/host/desk", { op: "backup", project, workspace: workspaceNameOf(project), to: b.to, folder: b.folder, remote: b.remote })
      mark((x) => {
        const { [project]: _, ...failed } = x.failed ?? {}
        return { ...x, failed, last: { ...x.last, [project]: { when: r.when, to: b.to } } }
      })
    } catch (e) {
      mark((x) => ({ ...x, failed: { ...x.failed, [project]: (e as Error).message } }))
      throw e
    }
  }, [])
  const archive = useCallback(
    (project: string) => {
      setSettings((s) => ({ ...s, archived: { ...s.archived, [project]: new Date().toISOString() } }))
      if (settings.backup.onArchive && settings.backup.to !== "none") void backUp(project).catch(() => undefined)
    },
    [settings.backup.onArchive, backUp],
  )
  const restore = useCallback(
    (project: string) =>
      setSettings((s) => {
        const { [project]: _, ...rest } = s.archived
        return { ...s, archived: rest }
      }),
    [],
  )

  const value = useMemo(() => ({ settings, set, rules, setRules, setThread, reset, archive, restore, backUp }), [settings, set, rules, setRules, setThread, reset, archive, restore, backUp])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): Store {
  const s = useContext(SettingsContext)
  if (!s) throw new Error("useSettings outside SettingsProvider")
  return s
}
