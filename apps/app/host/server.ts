import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"
import { board, context, shape } from "./director.ts"
import { dealt, derive, type Direction } from "./directions.ts"
import { answer, classify } from "./notes.ts"
import { critique } from "./critique.ts"
import { critiquePlay } from "./playcheck.ts"
import { discardSitting, editAndRender, peaks, scenes, tunables, writeSitting } from "./edit.ts"
import { spectrogram } from "./spectrum.ts"
import { beatFor, wordsFor } from "./analyse.ts"
import { posterAt, posterOf, scrubOf, thumbs } from "./frames.ts"
import { forgetNoteFrames, noteFrame, type NoteFrameAsk } from "./note-frames.ts"
import { toCapcut, type CapcutDraft } from "./capcut.ts"
import { openIn, type Opened } from "./engines.ts"
import { draft, draftsClear, draftsForget, draftsKept } from "./draft.ts"
import { proxy } from "./proxy.ts"
import { partsFor, type PartEdit } from "./parts.ts"
import type { SeqOp } from "./sequences.ts"
import type { NoteEdit } from "./music.ts"
import type { ClipEdit } from "./clips.ts"
import type { LineEdit } from "./lines.ts"
import { midiOut, midiTrack, type MidiImport } from "./midi.ts"
import { soundsFor } from "./sounds.ts"
import { render, resolve, revise } from "./make.ts"
import { exportsOf, reexport, type Quality, type Shape } from "./reexport.ts"
import { record } from "./play.ts"
import { record as correction, settle } from "./taste.ts"
import { compose, revisePlay } from "./compose.ts"
import { act, closeAll, events, workdir } from "./acp/hub.ts"
import { rendersIn } from "./renderProgress.ts"
import { attach, attachment } from "./attach.ts"
import { cancelRecording, hear, recordingLevels, startRecording, stopRecording } from "./voice.ts"
import { setupVoice, voiceSetupState } from "./voice-setup.ts"
import { asset, assetLength, assetPeaks, assets } from "./assets.ts"
import { footage } from "./footage.ts"
import { fileNotes } from "./preview/notes.ts"
import { editScript } from "./script-edit.ts"
import { ask as askProxies, ensure as ensureProxy } from "./preview/proxies.ts"
import { askJsx, describeFile, lookFile, openFile, proxyFile, viewFile } from "./preview/routes.ts"
import { emoji3dFile } from "./emoji3d.ts"
import { askScene, scenePoster } from "./scene/routes.ts"
import { framesForget } from "./scene/frames.ts"
import { fileOfAsk, mediaAct } from "./media-file.ts"
import { servePlayable } from "./playable.ts"
import { storage } from "./storage/service.ts"
import { backupService } from "./local-cloud/backup-service.ts"
import { ask as askArtifact, closeArtifacts } from "./artifact.ts"
import { ask as askPackages } from "./packages.ts"
import { compositionsIn, projectRoot } from "./compositions.ts"
import { appendSession, readSession } from "./sessions.ts"
import { scanProject } from "./registry.ts"
import { layers } from "./layers.ts"
import { componentProps, preview, setDefault, setUse, type Literal } from "./props.ts"
import { existingProjectDir, listWorkspaces, nameProject, projectDir, repoOf, setMark, setParent, setTitle, show } from "./projects.ts"
import { listItems, readBrief, saveBrief, saveItem } from "./feed-items.ts"
import { API, signIn } from "./auth.ts"
import { keepPosted, reach } from "./reach.ts"
import { billing } from "./billing.ts"
import { computers } from "./computers.ts"
import { sharing } from "./share.ts"
import { publishing } from "./publish.ts"
import { serveMedia } from "./publish-source.ts"
import { desk, LOG } from "./desk.ts"
import { suggestChannel } from "./suggest.ts"
import { updater } from "./update.ts"
import { onboarding } from "./onboard.ts"
import { commit as commitRepo, create as createRepo } from "./repo.ts"
import { graph as flowGraph, open as openFlow, run as runFlow, set as setFlow, type Changes } from "./flows.ts"
import { read as readBoard, write as writeBoard, type Scene } from "./whiteboards.ts"
import { libraries } from "./library/service.ts"
import { client as apiClient } from "./library/api.ts"
import { askIndex, fastIndex, indexEvents, indexHome, indexThumb } from "./library/fast.ts"
import { IndexCloud } from "./library/index-cloud.ts"
import { workspaceIndexer } from "./library/workspace-index.ts"
import { plugins } from "./plugins.ts"
import { grokBot } from "./grokbot.ts"
import { fingerprint, type Ask } from "./fingerprint.ts"
import { rulesHost, type RulesAsk } from "./rules-host.ts"
import * as telemetry from "./telemetry.ts"
import { bugs as bugReports, noteCall, noteError } from "./bugs.ts"
import { failed, jsonBody, keepUp, statusOf } from "./requests.ts"
import { cloud as cloudWorkspaces } from "./cloud.ts"
import { cloudMedia } from "./cloud-media.ts"
import { localCloudRoutes } from "./local-cloud/serve.ts"

// The feed's host: what the page can't do itself, as one request handler that the dev server mounts (vite.config.ts)
// and a node serves on its own (host/node.ts). The page reaches it only by these paths, so wherever the host runs (this
// computer, an org's machine, a raea cloud node behind the relay) the page is the same (docs/nodes.feature).
//
// POST /host/context {project, brief} answers with `raea context` (RAEA_BIN names the binary); POST /host/director {op:
// "shape" | "board", …} asks the Director (director.ts); POST /host/note {op: "classify" | "answer", …} maps a note to
// its verb and has the item's agent answer it (notes.ts). POST /host/critique {project, brief, title, media} measures,
// judges and writes up a render (critique.ts), or with {game, controls} plays a game live and measures it
// (playcheck.ts); POST /host/make {op: "render" | "revise" | "edit" | "draft" | "write" | "discard" | "proxy", …} renders a composition into
// public/media/renders, revises it from a critique (make.ts) or writes a hand edit back into it (edit.ts); POST
// /host/peaks {media, fps} gives the sound's loudness a frame for the timeline; POST /host/play {op: "record" |
// "tunables", tsx} records a play of a game and renders it, or lists the numbers it can be retuned by (play.ts); POST
// /host/midi {op: "out", media, source?} answers with the notes a listen item's render played as a .mid, {op: "read",
// file, part} with the track of a .mid that would go into a part (midi.ts); POST /host/sounds {media, source?} gives
// what a listen item's render played, as tracks (sounds.ts). GET /host/acp/events?agent=ID follows an agent's ACP
// connection and POST /host/acp {op: "open" | "prompt" | "cancel" | "permission" | "tool", agent, …} drives it
// (acp/hub.ts). POST /host/auth {op: "start" | "status" | "signout"} signs in to raea with GitHub, keeping the tokens
// in the Keychain (auth.ts); POST /host/repo {op: "create", project, name, logline?, brief?} makes the project's folder
// a repo with a private GitHub repo of the person's and its media in raea's storage, and {op: "commit", project,
// message} commits and pushes it (repo.ts). GET or POST /host/workspaces lists every workspace under raea.root with its
// projects and their titles (projects.ts listWorkspaces), and raea.root itself; POST /host/workspace {workspace} makes one there. POST /host/whiteboard {op: "read" | "write" | "commit", project, file,
// scene?} reads a whiteboard from the project's folder or saves one there, merged by element (whiteboards.ts), and
// commits it as a version of the project. POST /host/node {op: "status" | "on" | "off"} links this machine to raea's
// relay so the web app can reach it, or stops (reach.ts). POST /host/billing {op, …} asks raea-api's billing (billing.ts);
// POST /host/update {op: "status" | "check" | "restart"} is raea.app's own updates (update.ts). POST /host/share {op, …}
// is review links and a project's collaborators (share.ts); /host/share/agent is the same for an agent's share_* tool,
// refused unless the person has let agents share (Settings → Sharing).
// Media paths are under public/media.

type Res = ServerResponse
type Route = (req: IncomingMessage, res: Res) => unknown

/** Where the page's media lives: renders are written here and served beside the page. */
import { MEDIA } from "./paths.ts"
import { sendToInbox } from "./inbox.ts"
import { outsideOpen, outsideSessions } from "./outside.ts"
import { adopt, follow, look, sessionByInbox } from "./outside-chat.ts"
import { tell, told } from "./outside-tell.ts"
import { show as showItem, shownSince } from "./show.ts"
import { makeStudio } from "./get-started.ts"
import { deleteWorkspace, renameWorkspace } from "./workspace-edit.ts"
import { markTask, marksAfter } from "./tasks.ts"
import { planRoute } from "./plan.ts"
import { keepHostFile, removeHostFile, writeHostFile } from "./host-file.ts"
import { gitOnPath } from "./tools.ts"
import { skillText } from "./acp/members.ts"
import { skillsHere } from "./acp/localSkills.ts"
import { root } from "./workspace.ts"
import { type RefAsk, refOf } from "./ref.ts"
import { agents, type AgentsOp } from "./agents.ts"
import { curves, type CurvesOp } from "./curves.ts"
import { type ColourAsk, colourAt, fileOfUrl } from "./colour.ts"
import { readAloud } from "./speech.ts"
import { changeVoice, type VoiceAsk } from "./voiceChanger.ts"
import { stabilise, type StabiliseAsk } from "./stabilise.ts"
import { matte, type MatteAsk } from "./matte.ts"
import { retouch, type RetouchAsk } from "./retouch.ts"
import { avatars } from "./avatars.ts"
import { osWords } from "../src/lib/machine.ts"

// raea render exits 1 on an error it finds (the 3D clipping; docs/direction.feature DR3). The host renders for the person
// and goes on: what it found is in each render's manifest, and the feed doesn't show it yet.
process.env.RAEA_DESPITE ??= "all: raea feed renders for the person; the findings are in the manifest"
export { MEDIA }

// a body that isn't a JSON object answers 400 (requests.ts): one bad request never takes the host down
const body = jsonBody

const reply = (res: Res, job: Promise<unknown>) =>
  job.then(
    (out) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(out))),
    (e: Error) => ((res.statusCode = statusOf(e, 502)), res.end(e.message)),
  )

const media = (p: string) => path.join(MEDIA, path.normalize(p).replace(/^(\.\.[/\\])+/, ""))

/** The host's routes by path; listening(url) once the server has an address (the relay's link answers from it), and
 * close() for the agents' connections and the link when the server stops. */
export function host(): { handle: (req: IncomingMessage, res: Res) => boolean; listening: (url: string) => Promise<void>; reach: (op: string) => Promise<unknown>; close: () => void } {
  const account = signIn()
  let local: string | undefined
  let stopKeeping = () => {}
  // the device token: the Keychain's, or RAEA_API_TOKEN for a node with no Keychain (a server, a test)
  const web = reach(async () => process.env.RAEA_API_TOKEN ?? (await account.token()), () => local)
  // a raea cloud node (raea-api's container, RAEA_NODE_ID set) keeps every posted file: its disk goes when it sleeps
  const cloud = process.env.RAEA_NODE_ID && process.env.RAEA_API_TOKEN ? keepPosted(API(), process.env.RAEA_API_TOKEN, process.env.RAEA_NODE_ID) : undefined
  const plan = billing(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  // the computers in the account (Settings › Computers)
  const machines = computers(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  // Settings › Storage: the slider, the home copy, each project's choice, and making room (storage/service.ts)
  // (and Sync now: repo.ts commit, signed in as the person, then each file's state)
  const saved = backupService(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  const room = storage(async () => process.env.RAEA_API_TOKEN ?? (await account.token()), { commit: (dir, message) => commitRepo(account, dir, message) })
  // publishing and connections (publish.ts): a post is made only when a person presses Publish on the page
  const publish = publishing(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  // review links and project collaborators (share.ts); agents reach them only when the person allows it. A project's
  // folder only when this computer has it: asking who's on a project never makes one
  // a cloud library's file goes out through the library service, which finds it (library/service.ts shareable)
  const shares = sharing(async () => process.env.RAEA_API_TOKEN ?? (await account.token()), () => account.github(), (project, workspace) => existingProjectDir(workspace, project), (b) => library.shareable(b))
  // libraries: this machine's folders and drives scanned, watched and indexed on the device (library/service.ts)
  const library = libraries(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  if (process.env.RAEA_LIBRARY_AUTO !== "0") library.start()
  // the Index asks raea-api for Google Drive picks (library/fast.ts askDrive) and, on Pro and Team, keeps a copy of its
  // rows and thumbnails there for the account's other Macs (library/index-cloud.ts, IX10); its pictures never go there.
  // Each run that ends is copied
  const indexCloud = apiClient(async () => process.env.RAEA_API_TOKEN ?? (await account.token()))
  const indexCopy = new IndexCloud(indexCloud, fastIndex, () => fastIndex.home ?? indexHome())
  fastIndex.listen((ev) => void (ev.ev === "progress" && ev.stage === "done" && indexCopy.sync().catch(() => {})))
  // raea.app's own updates (update.ts); nothing outside the app
  const update = updater()
  update.start()
  const settings = desk({ dir: (project, workspace) => existingProjectDir(workspace, project).then((d) => (d ? repoOf(d) : "")), started: Date.now(), port: () => local, reach: () => web.ask("status"), update: () => update.ask({ op: "status" }), auth: () => account.status() })
  // a first open: Move to Applications, the first run's downloads, onboarding saved on this computer (onboard.ts)
  const onboard = onboarding({ token: async () => process.env.RAEA_API_TOKEN ?? (await account.token()) })
  // the Plugins page's keyed accounts: fal, Replicate, Modal, ... (plugins.ts)
  const keyed = plugins()
  // Grok Bot, an app raea gives its skill to and opens, not an AI it runs (grokbot.ts)
  const grok = grokBot()
  // usage statistics and crash reports, as the person chose (telemetry.ts)
  telemetry.start({ token: async () => process.env.RAEA_API_TOKEN ?? (await account.token()) })
  // Report a bug: the session's trail, kept in memory and sent only with a report the person sends (bugs.ts)
  const reports = bugReports({ token: async () => process.env.RAEA_API_TOKEN ?? (await account.token()), diag: () => settings.ask({}) as Promise<Record<string, unknown>>, log: LOG })
  process.on("uncaughtExceptionMonitor", (e) => noteError(e))
  // and whatever slips past the routes is logged, never the end of the host (requests.ts)
  keepUp()
  // raea cloud's workspaces in v3's window (cloud.ts, docs/app-v3.md); their sessions are this computer's, so another
  // web page (an Origin that isn't this host's) is refused
  const ownPage = (req: IncomingMessage) => { const o = req.headers.origin; return !o || (!!local && o === new URL(local).origin) }
  // the Mac's own raea cloud workspace: raea cloud's Worker run here on SQLite (local-cloud/, docs/app-v3.md phase 3)
  const deviceToken = async () => process.env.RAEA_API_TOKEN ?? (await account.token())
  // (RAEA_REVIEW_STANDIN=plan_required: a check's answer for a local file's review link, so a check on a signed-in
  // computer never puts a file in that person's storage; never set in a person's app)
  const localClouds = localCloudRoutes({ origin: () => local, ownPage, publishToken: deviceToken, token: deviceToken, review: (file, title, item) => (process.env.RAEA_REVIEW_STANDIN === "plan_required" ? Promise.resolve({ plan_required: true, message: "Review links are part of Pro and Team." }) : shares.file(file, title, item)) })
  // the session that showed a project, open or not (the Inbox's connected sessions; "Move this into raea?"): its inbox,
  // and its id and folder when this Mac keeps its transcript
  const outsideOf = (project: string) => {
    const inbox = localClouds.shown.inboxOf(project)
    const s = inbox ? sessionByInbox(inbox) : null
    return { inbox: inbox ?? null, ...(s ?? {}), open: s ? outsideOpen(s.id) : false }
  }
  // a video's file for the window's player: a local workspace's is already on disk (its bucket), a cloud one's is
  // downloaded once (cloud-media.ts). The player is handed a video's light copy (preview/proxies.ts, 540 lines, made
  // once), as v2's feed was: a review's grid of multi-GB originals held 10 GB in the window (11-23)
  const download = cloudMedia()
  const LIGHT_OVER = Number(process.env.RAEA_LIGHT_OVER) || 64 * 1024 * 1024
  const lightCopy = async (file: string) => (await ensureProxy(file, "light").catch((e: Error) => (console.error("raea: a light copy of a video:", e.message), null)))?.path ?? file
  const clouds = cloudWorkspaces({
    port: () => (local ? Number(new URL(local).port) || undefined : undefined),
    media: async (url) => {
      const here = localClouds.fileOf(url)
      const file = here?.file ?? (await download(url))
      // a small video as it is, at once: a light copy (made once, a minute for 100 MB) only pays for a big one, and the
      // tile is black until it's made
      const video = here ? here.video : /\.(mp4|mov|m4v|webm|mkv)$/i.test(file)
      return video && statSync(file).size > LIGHT_OVER ? lightCopy(file) : file
    },
    // a review's file opened in the editors, which read /media/<path>: one already under the media folder (a file
    // moved from v2) as it is, another linked in (media/v3/, a symlink: no copy) under a name with its extension
    editable: async (url, name) => {
      const file = localClouds.fileOf(url)?.file ?? (await download(url))
      const rel = path.relative(MEDIA, file)
      if (!rel.startsWith("..") && !path.isAbsolute(rel)) return rel
      const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "") || path.extname(file)
      const link = path.join(MEDIA, "v3", `${createHash("sha1").update(file).digest("hex").slice(0, 20)}${ext}`)
      mkdirSync(path.dirname(link), { recursive: true })
      if (!existsSync(link)) symlinkSync(file, link)
      return path.relative(MEDIA, link)
    },
  })
  // a Pro or Studio cloud workspace's library files indexed on this computer and sent back to raea cloud
  // (library/workspace-index.ts); Enterprise's are indexed on raea's GPU, so the API hands this computer none of theirs
  const cloudIndex = workspaceIndexer({ ask: (b) => clouds.ask(b) })
  if (process.env.RAEA_CLOUD_INDEX !== "0") cloudIndex.start()
  const routes: Record<string, Route> = {
    "/host/cloud": async (req, res) => (ownPage(req) ? reply(res, body(req).then((b) => clouds.ask(b))) : void ((res.statusCode = 403), res.end("not from raea.app's page"))),
    "/host/cloud-signin": (req, res) => clouds.receive(req, res),
    "/host/bug": async (req, res) => reply(res, body(req).then((b) => reports.ask(b))),
    "/host/telemetry": async (req, res) => reply(res, body(req).then((b) => telemetry.ask(b))),
    "/host/onboard": async (req, res) => reply(res, body(req).then((b) => onboard.ask(b))),
    "/host/desk": async (req, res) => reply(res, body(req).then((b) => settings.ask(b))),
    "/host/billing": async (req, res) => reply(res, body(req).then((b) => plan.ask(b))),
    "/host/computers": async (req, res) => reply(res, body(req).then((b) => machines.ask(b as Parameters<typeof machines.ask>[0]))),
    "/host/storage": async (req, res) => reply(res, body(req).then((b) => room.ask(b))),
    // this computer's local workspaces backed up to the person's storage, and brought back (local-cloud/backup.ts)
    "/host/backup": async (req, res) => reply(res, body(req).then((b) => saved.ask(b))),
    "/host/publish": async (req, res) => reply(res, body(req).then((b) => publish.ask(b))),
    "/host/share": async (req, res) => reply(res, body(req).then((b) => shares.ask(b))),
    "/host/share/agent": async (req, res) => reply(res, body(req).then((b) => shares.agent(b))),
    "/host/plugins": async (req, res) => reply(res, body(req).then((b) => keyed.ask(b))),
    "/host/grokbot": async (req, res) => reply(res, body(req).then((b) => grok.ask(b))),
    "/host/publish/media": async (req, res) => serveMedia(req, res, async () => process.env.RAEA_API_TOKEN ?? (await account.token())),
    "/host/update": async (req, res) => reply(res, body(req).then((b) => update.ask(b))),
    "/host/node": async (req, res) => {
      const { op } = (await body(req)) as { op?: string }
      reply(res, web.ask(op ?? "status"))
    },
    "/host/acp/events": (req, res) => void events(req, res),
    "/host/acp": (req, res) => reply(res, body(req).then((b) => act(b as Parameters<typeof act>[0]))),
    "/host/auth": async (req, res) => {
      const { op } = (await body(req)) as { op?: string }
      reply(res, op === "start" ? account.start() : op === "signout" ? account.signOut() : op === "cancel" ? account.cancel() : account.status())
    },
    "/host/repo": async (req, res) => {
      const b = (await body(req)) as { op?: string; workspace?: string; project?: string; name?: string; message?: string }
      if (!b.project || !/^[\w-]+$/.test(b.project)) return void ((res.statusCode = 400), res.end("project is needed"))
      // the project's folder in its workspace's repo, made by raea the first time (projects.ts)
      const project = b.project
      // a new channel's name goes into its brief.ts title, so the sidebar has it after a reload (listWorkspaces)
      // a project made is a milestone once an install (telemetry.ts, docs/telemetry.feature TM4)
      if (b.op === "create") telemetry.milestone("first_project")
      reply(res, workdir(project, b.workspace).then((dir): Promise<unknown> => (b.op === "create" ? (b.name && nameProject(dir, project, b.name), createRepo(account, dir, { name: b.name ?? project })) : commitRepo(account, dir, b.message ?? "Save"))))
    },
    // every workspace under raea.root and its projects, which the page merges into its sidebar when it opens (projects.ts)
    "/host/workspaces": (_req, res) =>
      // and where a new one goes, as the set-up prompt says it (shell/SetUp.tsx), from the home folder
      reply(res, Promise.all([listWorkspaces(), root()]).then(([workspaces, at]) => ({ workspaces, root: at.startsWith(os.homedir() + "/") ? `~/${at.slice(os.homedir().length + 1)}` : at }))),
    // a project put inside another, or back on top (projects.ts setParent; src/model/tree.ts)
    "/host/project-parent": async (req, res) => reply(res, body(req).then((b) => setParent(b as { workspace?: unknown; project?: unknown; parent?: unknown }))),
    // a project's emoji or icon and hue, kept in its workspace's file (projects.ts setMark)
    "/host/project-mark": async (req, res) => reply(res, body(req).then((b) => setMark(b as { workspace?: unknown; project?: unknown; mark?: unknown }))),
    // a project renamed, into its brief.ts title (projects.ts setTitle)
    "/host/project-title": async (req, res) => reply(res, body(req).then((b) => setTitle(b as { workspace?: unknown; project?: unknown; name?: unknown }))),
    // what Copy reference copies: one line naming a thing, its project and workspace, and where it lives (ref.ts)
    "/host/ref": async (req, res) => reply(res, body(req).then(async (b) => ({ text: await refOf(b as unknown as RefAsk) }))),
    "/host/whiteboard": async (req, res) => {
      const b = (await body(req)) as { op?: string; workspace?: string; project?: string; file?: string; scene?: Scene }
      if (!b.project || !/^[\w-]+$/.test(b.project) || typeof b.file !== "string") return void ((res.statusCode = 400), res.end("project and file are needed"))
      const file = b.file
      reply(res, workdir(b.project, b.workspace).then((dir): Promise<unknown> => b.op === "write" && b.scene
        ? writeBoard(dir, file, b.scene)
        : b.op === "commit"
          ? commitRepo(account, dir, `Whiteboard ${file.replace(/^whiteboards\//, "")}`)
          : readBoard(dir, file).then((scene) => ({ scene }))))
    },
    // a ComfyUI flow's workflow beside its board (host/flows.ts): open one from this machine, view it, write a
    // board's edits into it, run it through raea gen
    "/host/flow": async (req, res) => {
      const b = (await body(req)) as { op?: string; workspace?: string; project?: string; file?: string; source?: string; changes?: Changes }
      if (!b.project || !/^[\w-]+$/.test(b.project) || typeof b.file !== "string") return void ((res.statusCode = 400), res.end("project and file are needed"))
      const file = b.file
      reply(res, workdir(b.project, b.workspace).then((dir): Promise<unknown> => (b.op === "open" ? openFlow(dir, file, b.source ?? "") : b.op === "set" ? setFlow(dir, file, b.changes ?? {}).then((said) => ({ said })) : b.op === "run" ? runFlow(dir, file) : flowGraph(dir, file))))
    },
    // one of an agent's skills (the agent editor), its SKILL.md fetched for its context (src/agent/sources/skills.ts)
    "/host/skill": async (req, res) => {
      const { source } = (await body(req)) as { source?: string }
      if (!source) return void ((res.statusCode = 400), res.end("source is needed"))
      skillText(source).then(
        (out) => (res.setHeader("content-type", "text/markdown; charset=utf-8"), res.end(out)),
        (e: Error) => ((res.statusCode = 404), res.end(e.message)),
      )
    },
    // the skills on this computer a skills field can pick (acp/localSkills.ts): raea's own, then each local folder's
    "/host/skills": async (_req, res) => reply(res, Promise.resolve(skillsHere())),
    "/host/context": async (req, res) => {
      const { project, brief } = (await body(req)) as { project?: string; brief?: string }
      if (!project || typeof brief !== "string") return void ((res.statusCode = 400), res.end("project and brief are needed"))
      context(project, brief).then(
        (out) => (res.setHeader("content-type", "text/markdown; charset=utf-8"), res.end(out)),
        (e: Error) => ((res.statusCode = 500), res.end(e.message)),
      )
    },
    "/host/director": async (req, res) => {
      const b = (await body(req)) as { op?: string; project?: string; brief?: string; round?: number; answers?: []; deliverable?: string; note?: string; previous?: string; directions?: Direction[]; seed?: string; seen?: number[] }
      if (!b.project || typeof b.brief !== "string") return void ((res.statusCode = 400), res.end("project and brief are needed"))
      const project = b.project
      reply(
        res,
        b.op === "board"
          ? board(project, b.brief, b.deliverable ?? "", b.note, b.previous)
          : b.op === "directions"
            ? derive(project, b.brief, b.deliverable ?? "").then(async (directions) => ({ directions, seed: b.seed ?? "1", ...(await dealt(directions, b.seed ?? "1")) }))
            : b.op === "deal"
              ? dealt(b.directions ?? [], b.seed ?? "1", b.seen ?? [])
              : shape(project, b.brief, b.round ?? 1, b.answers ?? []),
      )
    },
    "/host/critique": async (req, res) => {
      const b = (await body(req)) as { project: string; brief: string; title: string; media: string; board?: string; game?: string; controls?: { keys: string; does: string }[]; previous?: { tsx: string; causes: string[] }; gamed?: string[] }
      // a game is played live and measured, never a video in its place (playcheck.ts)
      if (b.game) return reply(res, critiquePlay({ project: b.project, brief: b.brief, title: b.title, tsx: b.game, controls: b.controls ?? [], previous: b.previous, gamed: b.gamed }))
      const file = media(b.media)
      const side = (ext: string) => [file.replace(/\.mp4$/, ext)].find((f) => existsSync(f))
      reply(res, critique({ project: b.project, brief: b.brief, title: b.title, video: file, manifest: side(".render.json"), words: side(".words.json"), board: b.board }))
    },
    "/host/make": async (req, res) => {
      const b = (await body(req)) as { op: string; project: string; brief: string; tsx: string; deliverable?: string; board?: string; issues?: []; strongest?: string; x264?: boolean; segments?: [number, number][]; nudges?: []; tune?: Record<string, number>; from?: number; parts?: PartEdit[]; sequences?: SeqOp[]; notes?: NoteEdit[]; clips?: ClipEdit[]; buses?: Record<string, number>; lines?: LineEdit[]; midi?: MidiImport[]; input?: string; into?: string; media?: string; window?: [number, number]; quality?: Quality; shape?: Shape; short?: number }
      if (b.op === "compose") return reply(res, compose({ project: b.project, brief: b.brief, deliverable: b.deliverable ?? "", board: b.board ?? "" }))
      // a sitting finished (docs/editing.feature E1): its version rendered, so the drafts of its edits go at once (TL10e)
      if (b.op === "edit") return reply(res, editAndRender(b.tsx, { segments: b.segments, nudges: b.nudges, tune: b.tune, from: b.from, parts: b.parts, sequences: b.sequences, notes: b.notes, clips: b.clips, buses: b.buses, lines: b.lines, midi: b.midi, input: b.input, into: b.into }).then((r) => (b.into && draftsForget(b.tsx), r)))
      // a sitting (docs/editing.feature E1): the edit so far written into its version as it's made, or taken back
      if (b.op === "write") return reply(res, Promise.resolve().then(() => ({ tsx: writeSitting(b.tsx, { segments: b.segments, nudges: b.nudges, tune: b.tune, from: b.from, parts: b.parts, sequences: b.sequences, notes: b.notes, clips: b.clips, buses: b.buses, lines: b.lines, midi: b.midi, into: b.into }) })))
      // discarded, the frames drawn for it go at once: its edits' drafts, and any ranges drawn of the version itself (TL10e)
      if (b.op === "discard") return reply(res, Promise.resolve().then(() => discardSitting(b.tsx, String(b.into ?? ""))).then((r) => ({ ...r, drafts: draftsForget(b.tsx).forgot, frames: framesForget(r.removed).forgot })))
      // a render's light copy, for the editor to play first (proxy.ts)
      if (b.op === "proxy") return reply(res, proxy(String(b.media ?? "")))
      // a render's poster: a frame with something in it (edit.ts posterOf)
      // the picture a note was written on, with what was drawn on it, for the agent it goes to (note-frames.ts); and
      // settled notes' pictures removed
      if (b.op === "note-frame") return reply(res, noteFrame(media(String(b.media ?? "")), b as unknown as NoteFrameAsk))
      if (b.op === "note-frames-forget") return reply(res, Promise.resolve(forgetNoteFrames((b as { frames?: unknown }).frames)))
      if (b.op === "poster") {
        // with `at` (seconds): the frame the person picked on the timeline becomes the poster
        const at = (b as { at?: unknown }).at
        return reply(res, typeof at === "number" ? posterAt(media(String(b.media ?? "")), at) : posterOf(media(String(b.media ?? ""))))
      }
      // what the kept drafts take, and clearing them (draft.ts)
      if (b.op === "drafts") return reply(res, Promise.resolve(draftsKept()))
      if (b.op === "drafts-clear") return reply(res, Promise.resolve(draftsClear()))
      if (b.op === "draft") return reply(res, draft(b.tsx, { segments: b.segments, nudges: b.nudges, tune: b.tune, from: b.from, parts: b.parts, sequences: b.sequences, notes: b.notes, clips: b.clips, buses: b.buses, lines: b.lines, midi: b.midi }, b.window))
      // a game is revised from its play critique's P1s and checked by a live play, never rendered (compose.ts)
      if (b.op === "revise-play") return reply(res, revisePlay({ project: b.project, brief: b.brief, tsx: b.tsx, issues: b.issues ?? [] }))
      if (b.op === "revise")
        return reply(
          res,
          revise({ project: b.project, brief: b.brief, tsx: b.tsx, issues: b.issues ?? [], strongest: b.strongest, words: [b.tsx.replace(/\.tsx$/, ".words.json"), path.join(path.dirname(b.tsx), "words.json")].map(resolve).find((f) => existsSync(f)) }),
        )
      // the Export window (reexport.ts): what was made of a film before, and a copy of it at other settings
      if (b.op === "exports") return reply(res, exportsOf(media(String(b.media)), String(b.media)))
      if (b.op === "reexport") return reply(res, reexport(media(String(b.media)), { media: String(b.media), tsx: b.tsx ? resolve(b.tsx) : undefined, quality: b.quality, shape: b.shape, short: b.short }))
      reply(res, render(b.tsx, { x264: b.x264 }))
    },
    "/host/peaks": async (req, res) => {
      const b = (await body(req)) as { media: string; fps?: number }
      reply(res, peaks(media(b.media), b.fps ?? 30))
    },
    // the sound's mel spectrogram, for the timeline's Spectrogram lane and a box drawn on it (FP11c, spectrum.ts)
    "/host/spectrogram": async (req, res) => {
      const b = (await body(req)) as { media: string }
      reply(res, spectrogram(media(b.media)))
    },
    "/host/scenes": async (req, res) => {
      const b = (await body(req)) as { media: string }
      reply(res, scenes(media(b.media)))
    },
    // what the timeline asks to be worked out for a render, once (analyse.ts): the words said, its beat
    "/host/words": async (req, res) => {
      const b = (await body(req)) as { media: string }
      reply(res, wordsFor(media(b.media)))
    },
    "/host/beats": async (req, res) => {
      const b = (await body(req)) as { media: string }
      reply(res, beatFor(media(b.media)))
    },
    "/host/parts": async (req, res) => {
      const b = (await body(req)) as { tsx: string; moves?: PartEdit[]; ops?: SeqOp[]; media?: boolean }
      reply(res, Promise.resolve().then(() => partsFor(b.tsx, b.moves, b.ops, { media: b.media === true })))
    },
    "/host/midi": async (req, res) => {
      const b = (await body(req)) as { op: "out" | "read"; media?: string; source?: string; file?: string; part?: string }
      if (b.op === "read") return reply(res, Promise.resolve().then(() => midiTrack(b.file!, b.part!)))
      try {
        const bytes = midiOut(media(b.media!), b.source ? resolve(b.source) : undefined)
        res.setHeader("content-type", "audio/midi")
        res.end(Buffer.from(bytes))
      } catch (e) {
        res.statusCode = 502
        res.end((e as Error).message)
      }
    },
    "/host/sounds": async (req, res) => {
      const b = (await body(req)) as { media: string; source?: string }
      reply(res, Promise.resolve().then(() => soundsFor(media(b.media), b.source ? resolve(b.source) : undefined)))
    },
    "/host/library": async (req, res) => reply(res, body(req).then((b) => library.ask(b))),
    "/host/library/thumb": async (req, res) => library.thumb(req, res),
    // Index's fast pass (library/fast.ts): raea index serve kept running; asks, progress as events, thumbnails
    "/host/index": async (req, res) => reply(res, body(req).then((b) => askIndex(b as Record<string, unknown>, fastIndex, { cloud: indexCloud, copy: indexCopy }))),
    "/host/index/events": async (req, res) => indexEvents(req, res),
    "/host/index/thumb": async (req, res) => indexThumb(req, res),
    "/host/thumbs": async (req, res) => {
      // the timeline's filmstrip, or with scrub a card's frames for the pointer moving across it (frames.ts)
      const b = (await body(req)) as { media: string; scrub?: boolean }
      reply(res, (b.scrub ? scrubOf : thumbs)(media(b.media)))
    },
    // a render's composition to another app: CapCut, as a draft on its timeline (capcut.ts); Blender or Godot, its 3D
    // opened there (engines.ts)
    "/host/export": async (req, res) =>
      reply(
        res,
        body(req).then((b): Promise<CapcutDraft | Opened> => {
          const { to, source } = b as { to?: string; source?: string }
          if (to === "blender" || to === "godot") return openIn(to, source)
          if (to !== "capcut") throw new Error(`raea exports to CapCut, Blender or Godot, not ${String(to)}`)
          return toCapcut(source)
        }),
      ),
    "/host/play": async (req, res) => {
      const b = (await body(req)) as { op: string; tsx: string; keys?: string }
      if (b.op === "tunables") return reply(res, Promise.resolve().then(() => tunables(readFileSync(resolve(b.tsx), "utf8"))))
      reply(res, record(b.tsx, b.keys).then(async (input) => ({ input, render: await render(b.tsx, { input }) })))
    },
    // a workspace's agents, kept as agents/<id>.json in its raea workspace (raea docs/agents.feature A6)
    "/host/agents": async (req, res) => reply(res, body(req).then((b) => agents(b as AgentsOp))),
    // a workspace's saved curves, kept as timeline/curves.json in its raea workspace (raea docs/timeline.feature TL5c)
    "/host/curves": async (req, res) => reply(res, body(req).then((b) => curves(b as CurvesOp))),
    // the colour at a point of the picture the player shows, for a chroma key picked from it (colour.ts, TL7h)
    "/host/colour": async (req, res) => reply(res, body(req).then((b) => colourAt(b as unknown as ColourAsk, MEDIA))),
    // a text's words read aloud, a sound file of the project's made once (speech.ts, TL7j)
    "/host/read-aloud": async (req, res) => reply(res, body(req).then((b) => readAloud(b as Parameters<typeof readAloud>[0]))),
    // a sound clip's noise reduced and its voice changed, a file of the project's made once (voiceChanger.ts, TL8d)
    "/host/voice-change": async (req, res) => reply(res, body(req).then((b) => changeVoice(b as VoiceAsk, MEDIA))),
    // a clip's picture held steady: its shake found and the moves that hold it kept, a file of the project's (stabilise.ts, TL7k)
    "/host/stabilise": async (req, res) => reply(res, body(req).then((b) => stabilise(b as StabiliseAsk, MEDIA))),
    // a clip's auto cutout: a matte of each frame by Apple's Vision, kept as files of the project's (matte.ts, TL7l)
    "/host/matte": async (req, res) => reply(res, body(req).then((b) => matte(b as MatteAsk, MEDIA))),
    "/host/retouch": async (req, res) => reply(res, body(req).then((b) => retouch(b as RetouchAsk, MEDIA))),
    // avatar collection files: this computer's, the workspace's and plugins' (avatars.ts, docs/avatars.md)
    "/host/avatars": async (req, res) => reply(res, body(req).then((b) => avatars(b as { op?: string; workspace?: string }))),
    // a file attached in the composer, into the project's folder (attach.ts); the body is the file
    "/host/attach": async (req, res) => reply(res, attach(req)),
    // a project's attached file, shown in the page (a comment's image)
    "/host/attachment": async (req, res) => attachment(req, res),
    // a voice note from the composer (voice.ts): recorded here when the page has no microphone, and heard
    "/host/voice": async (req, res) => {
      const b = (await body(req)) as { op: string; id?: string; workspace?: string; project?: string; name?: string }
      const id = b.id ?? ""
      reply(
        res,
        b.op === "start" ? startRecording(b.workspace ?? "", b.project ?? "")
        : b.op === "levels" ? Promise.resolve().then(() => recordingLevels(id))
        : b.op === "stop" ? stopRecording(id)
        : b.op === "cancel" ? cancelRecording(id)
        : b.op === "hear" ? hear(b.workspace ?? "", b.project ?? "", b.name ?? "")
        // voice set up on a Mac that hasn't used it: parakeet-mlx and its model, how far it has got (voice-setup.ts)
        : b.op === "setup" ? Promise.resolve((void setupVoice(), voiceSetupState()))
        : b.op === "setup-state" ? Promise.resolve(voiceSetupState())
        : Promise.reject(new Error(`no voice op ${b.op}`)),
      )
    },
    // a project's assets, for Source's Assets tab (assets.ts): the list, and one file from inside its folder
    // and footage added by path, cloned in after a dry run (footage.ts)
    "/host/assets": async (req, res) => reply(res, body(req).then((b) => (b.op === "footage" || b.op === "footage-add" ? footage(b) : assets(b as { workspace?: unknown; project?: unknown })))),
    "/host/asset": async (req, res) => asset(req, res),
    "/host/asset-length": async (req, res) => reply(res, body(req).then((b) => assetLength(b as { workspace?: unknown; project?: unknown; path?: unknown }))),
    "/host/asset-peaks": async (req, res) => reply(res, body(req).then((b) => assetPeaks(b as { workspace?: unknown; project?: unknown; path?: unknown; fps?: unknown }, existingProjectDir, peaks))),
    // the preview (raea docs/preview.feature, host/preview): what a file is, the composition the stage plays for it,
    // its light copies, and the proxy store
    "/host/describe": async (req, res) => reply(res, body(req).then((b) => describeFile(b as Parameters<typeof describeFile>[0]))),
    "/host/view": async (req, res) => reply(res, body(req).then((b) => viewFile(b as Parameters<typeof viewFile>[0]))),
    "/host/proxy": async (req, res) => proxyFile(req, res),
    "/host/look": async (req, res) => lookFile(req, res),
    // raea's 3D emoji, from media.raea.io kept on this computer (host/emoji3d.ts)
    "/host/emoji3d": async (req, res) => emoji3dFile(req, res),
    // notes on a project's file, pinned to a part and a point (host/preview/notes.ts)
    "/host/file-notes": async (req, res) => reply(res, body(req).then((b) => fileNotes(b as Parameters<typeof fileNotes>[0]))),
    // a picked element's own JSX attributes, read and set where they are written (host/preview/jsx.ts)
    "/host/jsx": async (req, res) => reply(res, body(req).then((b) => askJsx(b as Parameters<typeof askJsx>[0]))),
    // a scene item's inspector (raea docs/scene-feed.feature, host/scene): what its stage plays, a picked part's code,
    // its placement and motion keys written back, a part drawn in, raea check's scene rules, and an entry's still
    "/host/scene": async (req, res) => reply(res, body(req).then((b) => askScene(b as Parameters<typeof askScene>[0]))),
    "/host/scene-poster": async (req, res) => scenePoster(req, res),
    // a script's line or a document changed where the feed shows it, written into its file (host/script-edit.ts)
    "/host/script": async (req, res) => reply(res, body(req).then((b) => editScript(b as Parameters<typeof editScript>[0]))),
    "/host/open-file": async (req, res) => reply(res, body(req).then((b) => openFile(b as Parameters<typeof openFile>[0]))),
    // a feed item's media: shown in the file manager, or exported through the system's save dialog (media-file.ts)
    // A picture or video raea cloud's pages show (board-simple media.js) names its file by the link it plays from: a
    // cloud file's (downloaded once) or a local workspace's (its file already), both as the window's player gets them
    "/host/media-file": async (req, res) =>
      reply(res, body(req).then((b) => mediaAct(b as Parameters<typeof mediaAct>[0], { fileOf: (r) => fileOfAsk(r, { fileOf: async (url, media) => (await fileOfUrl(url, media)) ?? localClouds.fileOf(url)?.file ?? (/^https:\/\//.test(url) ? await download(url) : null) }) }))),
    "/host/proxies": async (req, res) => reply(res, body(req).then((b) => askProxies(b as Parameters<typeof askProxies>[0]))),
    // a project's compositions and components, read from its folder for the Compositions page (compositions.ts); a
    // project with no folder on this computer has none
    // a component's page (props.ts): its props and uses, a still preview, a new default, one use changed
    "/host/component": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const q = b as { op: string; workspace?: string; project?: string; file: string; export?: string; props?: Record<string, Literal>; frame?: number; width?: number; height?: number; prop?: string; value?: Literal; use?: { file: string; line: number }; set?: Record<string, Literal | null> }
          const dir = q.project ? await existingProjectDir(q.workspace, q.project) : null
          if (!dir) throw new Error(osWords("this project has no folder on this Mac"))
          if (q.op === "preview") return preview(dir, q.file, q.export ?? "default", q.props ?? {}, { frame: q.frame, width: q.width, height: q.height })
          if (q.op === "default") return setDefault(dir, q.file, q.export ?? "default", q.prop!, q.value!)
          if (q.op === "use") {
            const out = setUse(dir, q.file, q.export ?? "default", q.use!, q.set ?? {})
            const made = await render(path.join(dir, out.file))
            return { ...out, tsx: path.join(dir, out.file), media: made.media, duration: made.duration }
          }
          const files = compositionsIn(dir).compositions.flatMap((c) => c.versions.map((v) => v.path))
          return componentProps(dir, q.file, files, q.export)
        }),
      ),
    // an agent-made artifact: its .tsx bundled for the sandboxed frame, and a long poll for its next version (artifact.ts)
    "/host/artifact": async (req, res) => reply(res, body(req).then((b) => askArtifact(b))),
    // the person's installed plugins (packages.ts): list, install, approve, enable, remove
    "/host/packages": async (req, res) => reply(res, body(req).then((b) => askPackages(b))),
    // the feed's posts, kept in the project's folder (feed-items.ts): op list reads them, op save writes one
    // what a person sends on an item an outside session posted (raea docs/agents.feature A3b): a line in its inbox
    // (an answer to a question shown in v3, or an artifact's result, settles its project there: local-cloud/shown.ts)
    "/host/inbox": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const line = (b as { line?: { kind?: unknown; item?: unknown; text?: unknown } }).line
          const sent = await sendToInbox((b as { inbox?: unknown }).inbox, line)
          if ((line?.kind === "answer" || line?.kind === "result") && typeof line.item === "string")
            await localClouds.shown.settle(line.item, String(line.text ?? "")).catch((e: Error) => console.error("raea local cloud: an answer didn't settle its project:", e.message))
          return sent
        }),
      ),
    // `raea show` from a session outside raea (show.ts): its files or question as an item in its project's feed, theirs
    // raea show: v2's item, and in v3 a project waiting in this Mac's own raea cloud (local-cloud/shown.ts)
    "/host/show": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const s = await showItem(b as Record<string, unknown>)
          const v3 = await localClouds.shown.post(b as Record<string, unknown>, s).catch((e: Error) => (console.error(osWords("raea show: into raea cloud on this Mac:"), e.message), undefined))
          return v3 ? { ...s, v3 } : s
        }),
      ),
    // what's been shown since the page last asked (show.ts shownSince): the page finds new items without the window moving
    "/host/shown": async (req, res) => reply(res, body(req).then((b) => shownSince((b as { since?: unknown }).since))),
    // a comment task marked from outside raea (`raea show --on ITEM --working ID`, host/tasks.ts), and the page's ask
    // for what's been marked since it last looked
    "/host/task": async (req, res) => reply(res, body(req).then((b) => markTask(b as Record<string, unknown>))),
    "/host/tasks": async (req, res) => reply(res, body(req).then((b) => marksAfter((b as { after?: unknown }).after))),
    // the project's plan.ts (host/plan.ts, raea docs/plan.feature): read, edited by task id, or put back for Undo
    "/host/plan": async (req, res) => reply(res, body(req).then((b) => planRoute(b as Record<string, unknown>))),
    // the sessions started outside raea that are open now (outside.ts), which the page shows in their projects' feeds
    // and one of them opened as a raea chat (outside-chat.ts): adopted as the chat, then followed until raea takes it up
    "/host/outside": async (req, res) =>
      reply(
        res,
        body(req).then((b): unknown => (b.op === "adopt" ? adopt(b) : b.op === "follow" ? follow(b) : b.op === "look" ? look(b) : b.op === "of" ? outsideOf(String(b.project ?? "")) : b.op === "tell" ? tell(b) : b.op === "told" ? told(b) : outsideSessions())),
      ),
    // (outsideOf: the session that showed a project, open or not: its inbox, and its id and folder when this Mac keeps
    // its transcript)
    // what each agent session said and did (sessions.ts): {op: "append", conn, updates} as the page sees them, or
    // {op: "read", conn} when it opens again
    "/host/sessions": async (req, res) =>
      reply(
        res,
        body(req).then((b) => {
          const { op, conn, updates, before, turns, until } = b as { op?: string; conn?: unknown; updates?: unknown; before?: unknown; turns?: unknown; until?: unknown }
          // read: the session's latest stretch, or the one before `before` (host/sessions.ts readSession)
          return op === "append" ? appendSession(conn, updates) : readSession(conn, { before, turns, until })
        }),
      ),
    "/host/feed-items": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const { workspace, project, op, item, text } = b as { workspace?: string; project?: string; op?: string; item?: unknown; text?: unknown }
          if (!project) throw new Error("which project")
          // the e2e host (playwright.config.ts) runs on the real projects: its posts and briefs aren't kept
          if (process.env.RAEA_FEED_KEEP === "0") return op === "save" ? { id: null } : op === "brief-save" ? { saved: false } : op === "brief-read" ? { text: null } : { items: [] }
          if (op === "save") return saveItem(await projectDir(workspace, project), item, project)
          // the project's brief as the page has it (its board's tasks), kept beside its items
          if (op === "brief-save") return saveBrief(await projectDir(workspace, project), text)
          if (op === "brief-read") {
            const dir = await existingProjectDir(workspace, project)
            return dir ? readBrief(dir) : { text: null }
          }
          const dir = await existingProjectDir(workspace, project)
          // each item is in the project and workspace whose folder it was read from, whatever its file says: the page
          // saves it back there and nowhere else
          return { items: dir ? listItems(dir).map((i) => ({ ...(i as object), project, workspace })) : [] }
        }),
      ),
    // a render's layers (docs/review.feature R2d): its table, or the masks of the frames asked for
    "/host/layers": async (req, res) => reply(res, body(req).then((b) => layers(b as { media?: string; frames?: number[] }))),
    "/host/compositions": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const { workspace, project, root, source } = b as { workspace?: string; project?: string; root?: string; source?: string }
          // a piece kept in another raea project's folder (a feed item's source): that folder, found from the file
          // or named outright, as long as it is a raea project
          const other = root ? projectRoot(root) : source ? projectRoot(path.dirname(source.replace(/^~(?=\/)/, os.homedir()))) : null
          if (root || source) return other ? compositionsIn(other) : { dir: null, compositions: [], components: [], lint: [] }
          const dir = project ? await existingProjectDir(workspace, project) : null
          return dir ? compositionsIn(dir) : { dir: null, compositions: [], components: [], lint: [] }
        }),
      ),
    // a project's files as raea reads them (raea docs/projects.feature PJ8, registry.ts): its compositions, components
    // and what isn't connected; null when this raea can't scan
    "/host/registry": async (req, res) =>
      reply(
        res,
        body(req).then(async (b) => {
          const { workspace, project } = b as { workspace?: string; project?: string }
          const dir = project ? await existingProjectDir(workspace, project) : null
          return { scan: dir ? scanProject(dir) : null }
        }),
      ),
    // the workspace's repo as .raea/workspace has it: its folder, layout and projects (projects.ts)
    // a studio made here starts with Get Started in it (get-started.ts); {op: "rename", workspace, name} gives one a new
    // name, its folder moved to match, and {op: "delete", workspace} puts its folder in the Trash (workspace-edit.ts)
    "/host/workspace": async (req, res) =>
      reply(
        res,
        body(req).then((b) => {
          const { op, workspace = "", name = "" } = b as { op?: string; workspace?: string; name?: string }
          if (op === "rename") return renameWorkspace(String(workspace), String(name)) as Promise<unknown>
          if (op === "delete") return deleteWorkspace(String(workspace))
          // a workspace raea made but can't read back is an error the set-up shows, never one handed to the page with no
          // id: the page kept a null workspace, its window went black and set-up came back on every launch (Windows 0.1.6)
          return makeStudio(String(workspace)).then(show).then((w) => {
            if (!w.id) throw new Error(`raea made ${w.path ?? workspace} but couldn't read its id back (raea workspace --json). Update raea, then try again.`)
            return w
          })
        }),
      ),
    // the renders running in a project's folder, for the chat's meter (renderProgress.ts)
    "/host/renders": async (req, res) => {
      const b = (await body(req)) as { project?: string; workspace?: string }
      if (!b.project) return void ((res.statusCode = 400), res.end("project is needed"))
      reply(res, workdir(b.project, b.workspace).then((dir) => ({ renders: rendersIn(dir) })))
    },
    // the person's fingerprint: its report, this computer's readiness, notes left; makes one or starts a bootstrap (fingerprint.ts)
    "/host/fingerprint": async (req, res) => reply(res, body(req).then((b) => fingerprint(b as Ask))),
    // Fingerprint › Rules: every rules file, what waits on the person, and their changes (rules-host.ts)
    "/host/rules": async (req, res) => reply(res, body(req).then((b) => rulesHost(b as unknown as RulesAsk))),
    "/host/taste": async (req, res) => {
      const b = (await body(req)) as { op: string } & Record<string, never>
      reply(res, b.op === "settle" ? Promise.resolve().then(() => settle(b.proposal, b.accept, b.line)) : correction(b.correction))
    },
    // a playable ad's page, under a policy of its own (playable.ts)
    "/host/playable": (req, res) => servePlayable(req, res, MEDIA),
    "/host/suggest": async (req, res) => {
      const b = (await body(req)) as { kind?: string; about?: string }
      if (b.kind !== "channel" || !b.about?.trim()) return void ((res.statusCode = 400), res.end("kind channel and about are needed"))
      reply(res, suggestChannel(b.about))
    },
    "/host/note": async (req, res) => {
      const b = (await body(req)) as Record<string, never>
      reply(res, b.op === "answer" ? answer(b as unknown as Parameters<typeof answer>[0]) : classify(b.words, b.part, b.item))
    },
  }
  return {
    /** answers a /host/* request and says so; anything else is left to the caller */
    handle(req, res) {
      if (localClouds.handle(req, res)) return true
      const name = new URL(req.url ?? "/", "http://host").pathname.replace(/\/$/, "")
      // an asset or its light copy may be asked with a file name after the route (/host/asset/take.mp4?…): raea's
      // window and AVFoundation read a source's kind from its URL's extension
      const route = routes[name] ?? routes[name.replace(/^(\/host\/(?:asset|proxy|look|library\/thumb))\/[^/]+$/, "$1")] ?? (name.startsWith("/host/emoji3d/") ? routes["/host/emoji3d"] : undefined)
      if (!route) return false
      const t0 = performance.now()
      res.once("finish", () => {
        const ms = performance.now() - t0
        telemetry.tally(name, ms, res.statusCode >= 400)
        noteCall(name, ms, res.statusCode)
      })
      // a route that throws, or whose promise fails (a body that isn't JSON: 400), answers the request with it
      void Promise.resolve()
        .then(() => route(req, res))
        .catch((e: unknown) => failed(res, e))
      return true
    },
    listening(url) {
      local = url
      // agents this host starts reach its /host/library through it (`raea library`, engine/cli)
      process.env.RAEA_FEED_HOST ??= url
      // and sessions outside it find it by its file (host-file.ts): `raea show`, kept while it runs
      if (!writeHostFile(url)) console.log("raea: another running raea app holds ~/.raea/app-host.json; outside sessions find that one")
      stopKeeping = keepHostFile(url)
      // a Windows PC without Git gets raea's own now, so a first launch's Make workspace doesn't wait on the download
      void gitOnPath().catch((e: Error) => console.error("raea: no git for Windows yet:", e.message))
      return web.resume()
    },
    reach: (op) => web.ask(op),
    close() {
      stopKeeping()
      removeHostFile()
      cloud?.()
      web.close()
      localClouds.close()
      library.close()
      closeAll()
      closeArtifacts()
    },
  }
}
