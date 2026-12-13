# Open items

Everything part J of the docs walkthrough (Claude Doc KzP9uzwvZHbQsrvBpjCNES, rev 60, read 2026-10-24) leaves open. This app decides none of them: each is stubbed with the simplest thing that lets the rest work. When an item is decided in the doc, replace its stub.

| Doc | Open question | How the app stubs it |
|---|---|---|
| J1 | How a library (was bucket) maps to disk and to R2/LFS (platform.feature) | A library is a mock list of files. Each library and file carries a storage location (`local`, `drive`, `backed-up`, `cloud-archive`) shown as an icon and label. Nothing syncs. |
| J1 | Whether a project is still a folder with raea.json | A project is only an id, a name, its feeds, its agents and the libraries it links. There is no folder. |
| J1 | Where a composition lives relative to projects and libraries | `about` names a composition as a plain string (`ides`, `reel`, `pong`). |
| J2 | What remains of space.tsx and @raea/space | Not used. The project fills the space's role in the shell. |
| J10 | Type fields (only common fields are settled) | Each type's fields are the minimum its detail view needs: `duration` for watch/listen, `parts` for raea renders, `game`/`controls` for play, `suite`/`checks`/`data` for test, `doc`/`summary` for read, `doc`/`ask` for artifact. They're marked provisional in `src/model/types.ts`. |
| J10 | `by` (agent name and its run, or the person) was proposed, not confirmed | Not a field. The author comes from the item's ACP connection (`authorOf`), as settled. Run ids aren't shown. |
| J10 | Other link kinds: answers a note, fixes a bug, repro | Only `answeredBy` on a note exists, so watch can show "What this version answers". There are no fixes/repro links. |
| J10 | `component`: how an item is shown, AG-UI style (AG-UI isn't in the project files) | `component.template` names a built-in template (review, compare, point, canvas, storyboard). No protocol is involved. |
| J10 | How a custom card is registered and which fields it's handed | No custom cards. Every type uses its fixed card. |
| J10 | Watch: the list of slots and the template format | Two fixed slots under the player: an RGB histogram and the notes this version answers (`src/detail/blocks/Slots.tsx`). Templates are a fixed switch in `DetailView.tsx`. |
| J10 | Look: the full template list | canvas, storyboard and compare only. |
| J10 | Picking in frame: feasibility for 2D elements, and how a pick is stored | Mock part trees (`parts`: id, parent, `bevy` or `blitz`, a normalised box) over raea stills, the reel and the playtest. Real picks would come from raea/3d's pick and Blitz's hit test. A pick is stored on the note's place pin as the part's name. |
| — | How a move, scale or fade of a picked part goes back to the work | A preview only (`detail/adjust.ts`). Send to agent writes a note ("Try: Title card: move −192, +54 px") and the agent re-renders. No direct edit of the composition. |
| — | How agents declare controls, and what a control id binds to | `component.controls` on the item: id, label, kind (slider, knob, toggle), range, group. Ids name what the mock renderer knows: exposure, contrast, saturation, warmth, vignette, safe-areas on frames; ball-speed, paddle-size, spin, trail on the Pong build. Values preview in CSS or the live loop and reach the agent only as a note. |
| J10 | ACP: how the feed launches agents and relays sessions to this app | The bridge (host/acp, 10-27). The host launches a connection's agent from the ACP registry (`Connection.launch.registry`: kimi, claude-acp, …; an installed binary first) or its own command, over stdio with @agentclientprotocol/sdk 1.9.0, and relays its session to the page (GET /host/acp/events, POST /host/acp). The agent's auth is its own. Fixture agents with no launch keep the recorded session and scripted stand-in (`src/acp/`). |
| J10 | feed_post, feed_propose and the inbox folder: their exact shape | The feed's tools are an MCP server the agent starts from session/new (host/acp/feed-mcp.ts), defined in `FEED_TOOLS` (src/acp/protocol.ts): feed_post {type: watch, look, listen or play; title; file, an absolute path; replaces?; controls?}, feed_propose {type, title, why?}, feed_create {name, query}, feed_brief, feed_items. No inbox folder. |
| — | Authoring a feed over ACP: is `feed_create` a feed tool, and can agents change feeds the person made? | A feed tool in the stand-in that creates a feed with `by` set to the agent. Feeds carry a saved `query` in the search language. Agents can't edit or delete feeds. |
| — | Who may add an agent, and whether agents can add agents | Only the person, from a project's menu (Claude Code, Codex, Gemini CLI presets or a custom command). Agents get no tool for it. |
| J10 | Test: the framework's shape, and how it relates to raea check and raea/playtest | A test item is a run of mock checks. Runs fold by suite + set of failing check ids (`foldTestRuns`). |
| J10 | Test: which data-viz library, and the data types a result can declare | Three hand-drawn SVG charts keyed by `data.kind`: `series`, `boxes`, `counts`. There's no library. |
| J10 | Read: whether the person edits directly or only comments | Comments only, on the whole document. |
| — | Archiving: whether it belongs to the project (every device and collaborator sees it) or to the person, and whether agents' ACP connections close or only pause | Kept per viewer in settings (`settings.archived`), like feed rules. Archiving hides the project from the sidebar; agent connections are untouched in the mock. Restore from Settings › Archives. |
| — | Backup: what a backup is, where it goes, and what raea cloud costs | Mocked: "Back up" records a time and destination (`settings.backup.last`) and copies nothing. Destinations offered: raea cloud (subscription storage, platform-repo layer on R2), a folder or drive (a Git bundle plus LFS objects), and a Git remote with LFS. Pricing isn't shown. Library files aren't included, since other projects may link them. |
| — | The brief: its format, where it lives, and who may edit it | `brief.brief` at the project's root, in the format BRIEF.md describes; the mock bundles one per project (`src/brief/briefs/`) and keeps edits in memory. People edit it on the page or as source; agents would read it on joining and edit it over ACP (no tool for it yet). Tasks link to items by id; a linked task's state is its item's. |
| — | Starting a project | A name and a logline make a project, an Everything feed and a starter brief; no folder or repo is made. |
| J4, J5 | Rendering details that change when Blitz is removed | Out of scope: this is a plain React app in Chrome, not rendered in raea. |

Not open, but decided here for the mock and worth checking:

- The artifact runs in a sandboxed iframe (`allow-scripts` only) from `artifact.html` and posts its result with `postMessage`. In raea it would be a raea-rendered React document.
- The "making" status glyph and the card's "Making" chip show progress without a progress field (progress was dropped from common fields).
- Status changes are set by the mock store (e.g. sending an artifact's result sets it to done). In the real feed, its host sets them.
