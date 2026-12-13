// Workspaces and their channels (docs/organize.md). A workspace is the wall: members, agents, libraries and channels
// stay inside it. Channels are projects; one with no workspace is the default workspace's.
import demo from "virtual:raea-demo"
import { FIXTURES, world } from "./data"
import { HOME } from "./rules"
import type { Feed, Project, Workspace } from "./types"

/** Whether the default workspace is a workspace: only in the fixtures (Internal) and a demo world. A shipped app has no
 *  default anything (Shane 11-14: "no internal no studio, its up to the user to set their workspace if not they are
 *  prompted to set it or an agent can set it up"): its workspaces are the ones on disk and the ones made here. */
export const HAS_DEFAULT = FIXTURES || !!demo

/** The slot a channel with no workspace of its own is in. Nameless in a shipped app, so a request for it reaches no
 *  folder (the host makes none for an empty name: host/workspace.ts workspaceDir). */
export const DEFAULT_WORKSPACE: Workspace = { id: "w-default", name: HAS_DEFAULT ? "Internal" : "", ...demo?.workspace }

/** Every workspace: the default one where there is one, then those made on this machine or found on it. */
export const workspacesOf = (made: Workspace[]): Workspace[] => (HAS_DEFAULT ? [DEFAULT_WORKSPACE, ...made] : made)

export const workspaceOf = (p: Project) => p.workspace ?? DEFAULT_WORKSPACE.id

let made: Workspace[] = []
/** The workspaces made on this machine, as settings has them now (settings/store.tsx keeps this current). */
export const rememberWorkspaces = (list: Workspace[]) => void (made = list)

// The workspace each project was in when the page last had it, kept while the page runs. The page holds the open
// workspace's projects only (store.tsx discover), but an agent at work in another one's project still posts, plans and
// saves there: 11-16, Shane opened another workspace while Swamp Goose's agent worked, its plan tools answered "this
// session has no project", and the card it posted was saved to the open workspace by mistake, and lost.
const seen = new Map<string, string>()
/** Notes each project's workspace (store.tsx, each time the page lists this computer's projects). */
export function rememberProjects(projects: readonly Project[]) {
  for (const p of projects) seen.set(p.id, workspaceOf(p))
}
/** A project as the page has it, or as it was while its workspace was open (just its id and workspace then). */
export function knownProject(id: string): Project | undefined {
  return world.projects.find((p) => p.id === id) ?? (seen.has(id) ? ({ id, workspace: seen.get(id) } as Project) : undefined)
}

/** The name of the workspace a channel (or Chat's session, ws-<id>) is in: the host finds its folder by it, a workspace
 * repo under raea.root named after the workspace (host/projects.ts, raea docs/projects.feature PJ3). */
export function workspaceNameOf(project: string): string {
  const id = project.startsWith("ws-") ? project.slice(3) : (world.projects.find((p) => p.id === project)?.workspace ?? seen.get(project))
  return workspacesOf(made).find((w) => w.id === (id ?? DEFAULT_WORKSPACE.id))?.name ?? DEFAULT_WORKSPACE.name
}

/** The workspace's channels still open (archived ones are out of the sidebar). */
export function channelsIn(workspace: string, archived: Record<string, string>): Project[] {
  return world.projects.filter((p) => workspaceOf(p) === workspace && !archived[p.id])
}

/** The Inbox: every channel's work in the workspace, newest first, with what's waiting on you. */
export const HOME_FEED: Feed = { id: "f-home", project: HOME, name: "Inbox" }

/** A Home "project", for the views that name the channel they show. */
export const HOME_PROJECT: Project = { id: HOME, name: "Home", libraries: [] }
