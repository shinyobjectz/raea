# How raea's system fits together

This folder is the one place that says how the pieces fit, what is broken now, and what a change must not break again.
Memory notes, prompts and other docs point here instead of restating it. `tools/system.sh check` holds every repo to it.

| File | What it holds |
|---|---|
| `map.md` | the layers, who owns each, the services and what builds them; the procedure below |
| `facts.tsv` | each fact about a source file, the one module that makes it, and who reads it |
| `glossary.tsv` | the concepts and the word for each, for people to read |
| `retired.tsv` | the patterns `tools/retired.sh` (the retired gate) refuses, each the enforcement of a glossary row, with what to say instead; the same gate fails a spec or doc cited by a path that is nowhere |
| `retired.skip.tsv` | the files that gate doesn't hold, and why; a spec's scenarios tagged `@history` (what it replaced) aren't held either |
| `broken.tsv` | what is broken now, and nothing else: each row's probe exits 0 when the defect is gone, and then the row goes |
| `census.scopes` | the folders the census counts on their own (an imported app), so neither side pays for the other; the census itself is below |

## When something goes wrong (the procedure)

1. Add a row to the owning repo's `docs/system/broken.tsv` (its id as the file's head says), with a probe that fails
   now. The probe is a shell command run from the repo's root; it exits 0 once the defect is gone.
2. Fix it where `facts.tsv` and this map say it is owned: never by adding a sentence to a prompt, a guide or a memory
   note.
3. Hold the fix with a test in a gate (`.moon/tasks/check.yml`), and delete the row: `git log -S'ID'` has it afterwards. A
   test of what the code does outlives a refactor; a search of the source for a word fails on one, and holds nothing.
4. Write a memory note only for what no probe can check, such as taste and direction.
5. Before merging, ask of the diff: does this make one fact, name or rule in a second place? Does one change now land
   in one place? `tools/system.sh check` asks the parts a script can.

A lesson people had to say again after raea checked for it is a developer's task (`pretty-please/README.md`, level 4), kept
on the lesson and never a row here. Someone does step 1 with it, probe and all, then closes it with
`POST /v1/lessons/:lesson/done {as}`, naming the pull request. `GET /v1/lessons` lists them with what each is waiting for.

## The census

`tools/system.sh check` counts what tends to hide a mistake, here and at the change's base commit (where the branch left
origin/main; on main, the last commit's parent), with the same code on both sides. No count is committed.

- **Swallowed errors, disabled tests, type escapes**: a kind that rose fails, as does `KIND@FOLDER` for a folder
  `census.scopes` names. A rise the change means is said in a commit message, which a squash merge keeps, or in the pull
  request's body: `Census-Raise: KIND[@FOLDER] +N: why it can't be paid for`.
- **Prose a model reads, written in code**: a rise fails, and no line allows it. It goes in the prompt registry.
- **Hand-written lines, env reads, sleeps, dated comments**: shown, never failed. A person decides what they mean.

`tools/system.sh census` shows each count here, at the base and the change. A folder joins `census.scopes` only with code
that enters by a move.

## What CI runs

| When | What | Where it says so |
|---|---|---|
| a pull request | the gates its change touches; every crate's tests on Linux and sdk/cloud's tests, unless the change can't reach them | `ci.yml`, its `changes` job |
| a push to main | the secrets and names guard, and the Linux build the servers take. Main takes only a pull request brought up to date with it, so what lands was tested as it lands | `ci.yml`, `main.yml` |
| every night, and by hand | every gate and every test, on Linux and on a Mac | `ci.yml` |
| every day | each service's commit against main; the tests that need raea itself (`tools/with-engine.sh`), on main's newest Linux build | `drift.yml` |
| by hand | a Mac build of a commit, and those tests on it, the ones that draw too | `main-macos.yml` |

A test earns its place by failing when behaviour breaks. What scores work, or says how much of something there is, is an
evaluation: it lives in `pretty-please/optimize`, and never holds up a merge.

## The layers

A source file is read for its facts once, at the index. Every later layer reads those facts by the file's sha256.

| Layer | Does | Owner (target) | Reads | Must not |
|---|---|---|---|---|
| sync | lists a library's files, hashes each once, queues the new ones | raea-platform (cloud), raea `apps/app` (desktop) | the connected source | read pixels or sound |
| index | makes every fact in `facts.tsv`, keyed by sha256 | raea (indexer, deployed by CI) | the source file | run anywhere but the indexer |
| brief | writes `brief.ts`, the one contract; frozen once a person signs it | raea `engine/core/facts/src/brief` types, `raea/brief` (sdk/raea) its goal presets; the platform writes it | the person, the index | be edited by the agent it binds |
| prep | fetches a project's proxies and fact records into `footage/` | raea-platform `harness/prep.ts` | the index | transcribe, find faces or compute places |
| cut | the agent writes `edit.tsx` over the clips `raea cut` times (`take()` and `<Clip>` once the index holds places) | raea `apps/cli`, `sdk/video` | `footage/` facts | re-derive a fact the index has |
| render | steps the edit, draws it, writes the manifest (`render.json`) and runs the check once | raea engine; box and farm from one image of one commit | the edit | run a check of its own |
| check | arithmetic over manifest x facts; measures on the render only what exists only there | raea `sdk/check` (`raea check`; `raea/check` its author API), findings as JSON | manifest, facts, the render | ask a model's opinion; be parsed as English |
| deliver | review links, approvals, exports | raea-platform; raea `integrations/layers/crates/export` | the render, the check | sign an export (Content Credentials are out until Adobe approves raea's signing) |

Each render's and check's entry in a project's record (`.raea/record`, `engine/core/facts` record.rs) names the layer
it came from as its `step` when whoever ran it says (RAEA_STEP): raea cloud's harness says `cut` for the agent's own
renders and checks and `check` for the check at a stop, so a finding is blamed on its step (pretty-please/optimize `loop.ts`).

What only a render has, and so stays a render measure: loudness and true peak of the mix, freezes, flashing,
blotching, black frames, the keys pass.

## Where code lives: each project's role

Every crate and package has a `moon.yml` whose tags say, in one order, its engine layer (core up to tools; under
`engine/<layer>/` the folder's), its Polylith role and its visibility: `[layer, facility?, role, contract|vendor?, public|private]`.
A `project` is a deployable, a `base` is a thin entry point (CLI verbs, a host shell), a `brick` is one concept behind
one interface (`contract` and `vendor` narrow one), and only a base reaches a `transport`. New logic goes in a brick;
a base only wires bricks together. `.moon/workspace.yml` holds the rules, and `tools/layers.sh` refuses an edge that breaks one.
moon's own `layer:` follows the role: a project is an `application` or a `tool`, every other role a `library` (`tools/layers.sh` checks it).
The root project (`repo`, the development project) holds the repo's gates as tasks (`.moon/tasks/check.yml`), which
`tools/check` runs: an exception to a gate is a row in `broken.tsv`, not a line in an allow file.

Each top folder holds one kind of thing. `tools/layers.sh` fails a project whose role its folder doesn't hold, and
`zoo/check.sh --code` fails a local runner outside `zoo/local/`:

| Folder | Holds | Never |
|---|---|---|
| `apps/` | the programs people run (projects) and their entry points (bases: CLI verbs, host shells); a brick only as a part of the one project folder it sits in, used by nothing outside it (the dashboard's `ai/`, `assistant/`, `document/` and `deck/`: slices of the one app, as Feature-Sliced Design keeps a feature, not packages) | a brick another folder uses |
| `engine/` | the Rust engine's bricks by layer (`core`, `io`, `gpu`, `systems`, `runtime`; the layer is the folder's), and the sandbox's WASI tools (`runtime/sandbox/rtools`: a module the sandbox brick runs, not a program a person or service runs) | a base; a program people run or a service deploys (its page host and its web and shape wasm are `apps/`); TypeScript packages |
| `sdk/` | the TypeScript packages (`@raea/*`), their bases (`sdk/shell`, `sdk/web`), the cloud's deploy (`sdk/cloud`) | Rust crates |
| `integrations/` | `<name>/`: one outside tool or engine's whole connection (Rust, TypeScript, skill, spec), one copy each | a second copy of an integration anywhere |
| `skills/` | every skill and craft guide agents read, one copy each | a second copy of a guide |
| `zoo/` | every model and how it runs: the registry, the hosted vendors' clients, the Modal apps, and `local/`, what raea installs on first use and runs on this machine | a vendor host, key variable or model id written elsewhere (`zoo/check.sh --code`) |
| `pretty-please/` | how raea learns: notes, lessons, the prompts built from them and the runs that prove them (`README.md` is the spec), and `optimize/`, GEPA and the evals | storage, a person's notes or lessons (this repo is public), a prompt (those are in `zoo/`) |
| `docs/` | the documentation standard (`README.md`: what goes where), specs, the manual, and `system/` (this map, facts, glossary, the broken register); a spec of one app sits beside it in its `docs/` (`apps/app/docs`, `apps/dashboard/docs`), one of an integration in its `specs/` | code |
| `tools/` | the repo's gates, scripts and benches, for developing raea | what a release ships or runs (B111: `ensure.sh` still does) |
| `vendor/` | copies of third-party crates (`vendor.toml` says why each is here and what drops it), each with its licence | raea's own code |
| `examples/` | small projects that show one feature each | anything raea itself imports (B112: the app host still does) |
| `experiments/` | code that asks a question, one folder each, with an owner and a day it's decided by (`experiments/README.md`, `tools/docs.py`) | anything raea ships or uses; a feature a person can reach |
| `LICENSES/` | written by `tools/licenses.sh`, never by hand: the licence files of the crates.io crates the plugin catalog builds in, which the release ships; vendor/ keeps its own | a licence of raea's own |

### How raea learns

Pretty Please (`pretty-please/README.md`) owns it, and its four words are the only ones for it: a **note** on a **run**
teaches a **lesson**, which changes a **prompt**. The library is pure; raea-platform's `harness/lessons.ts` keeps a
workspace's lessons in its private storage and builds what a run reads from them, and `apps/app/host/taste.ts` does the same on this machine.
Nothing else learns: a rule a person writes themselves is a setting, and a fix to raea is a row in `broken.tsv`.

### Spaces and identities

The `dashboard-assistant` brick in `apps/dashboard/assistant/index.js` draws the shared assistant and selects the
space color. Spaces, chat history and Ideate use its public entry. The dashboard passes it into project conversations
through the document host and supplies the ordinary chat turn's avatar to the AI kit. Only the visible, current
interaction can animate. The space list, header, welcome and info panel keep the space logo or its default icon
from `spaces.js`. Check with `bun test ./apps/dashboard/test/assistant.test.ts`.

The dashboard's `space-model.js` resolves project membership and the default runtime. The space binding in
raea-platform owns its optional purpose, explicit project selection and workflow choices. Older saved board filters
retain their matching rules. A new empty space starts with no projects. A match controls what appears in the space.
The workspace Account still checks access.

Use the existing client ID for an identity. The kit holds its site, app listing or channel. The listing identifies
an app. Its logo and art come from its own files or captures. Website enrichment is a separate action.
Workflows keep their steps and skill references. A space's purpose gives context to new messages and project ideas.
Changes to guidance or workflow steps remain explicit edits. Check these boundaries with
`bun test ./apps/dashboard/test/desk.test.ts` and the platform space tests.

### Project documents

Start with the consuming project's `moon.yml`. Follow its `dependsOn` edges to the brick that already owns the
behavior. Add a dependency through its public entry. A new concept used only inside one application can be a
brick within that application. A contract shared by separate applications belongs in the SDK.

| Change | Owner | Check |
|---|---|---|
| What the work requires | The brief layer above. The platform's checked brief card is its projection at a review stop. A proposed change waits in the review draft. | An edit to the page cannot change the signed brief. |
| Page data and supported block kinds | `sdk/contract/src/document.ts`. Use the same parser on each side of the boundary. | Round-trip an older document. Reject invalid references. |
| Writing, linked text, groups, artifacts and discussion | The `dashboard-document` brick, entered through `apps/dashboard/document/index.js`. Only the dashboard host in `apps/dashboard/space-document.js` supplies transport, media, voice and chat. Project conversations resume an existing chat per workspace, viewer and project. The host streams replies and supplies the shared chat Markdown renderer to the right panel. The dashboard records client timings for new requests in the browser as `raea.chat.turn`. Drafts are off the work queue. The library catalog owns the project and identity on an upload. | `bun test ./apps/dashboard/test/document.test.ts ./apps/dashboard/test/project-chat.test.ts ./apps/dashboard/test/writing.test.ts` and the dashboard build. |
| Running projects | The platform supplies the recent phase, draft brief and preview files. The dashboard host follows the open project in `project-live.js`. The document shows those updates outside the editor. Only explicit direction sends a project note. A preview never saves a document revision or approves a brief. | `bun test ./apps/dashboard/test/live-brief.test.ts` |
| Revisions and discussion identity | The workspace Account in raea-platform, behind the existing project overview route. Document saves check the current revision. Each comment thread has its own revision. | The platform's document and space tests against the same pinned SDK. |
| Individual cuts and review permissions | The existing dashboard review player. Internal document links target files. Shared reviews keep their own access and presentation. | Review entry and delivery tests, then a private workspace and a guest fixture. |

Project info reads tags and the original identity and workflow from the project. Additional identities and workflows
are references in the revisioned book, resolved against the current workspace. Linking one supplies context only.
The host supplies the shared Markdown renderer. The document brick maps supported text to editor nodes and
keeps richer Markdown in the original paragraphs. Margin markers follow the page, block and unique quote of
each thread. They never enter saved text. Check with `bun test ./apps/dashboard/test/page-margin.test.ts`.
The document brick queues writes on an editing pause and flushes before posting a new anchored comment.
The current revision remains the write precondition. Check with `bun test ./apps/dashboard/test/project-writing.test.ts`.

For a new inline component, add a contract entry, input validation and a renderer. Keep references stable across
renames. Use an isolated artifact for one project's executable content. It opens explicitly and has no workspace
bridge. Never evaluate an artifact in the document. Check the failure path as well as the happy path. Include an
old revision, a concurrent save, a narrow viewport and a return to the original page in a change to this flow.
The normal gates and pin order below still apply. Record the commands and any missing coverage in the pull request.

### Crate names

A crate's name says where it lives: read the folder from the name, and the name from the folder. A path's slashes
become hyphens, and the crate's moon id is its name. `tools/layers.sh` fails a crate whose name breaks the rule, but for
the names register row B126 still owes (the renderer lane's crates, renamed in its own pass).

| Folder | Name | For example |
|---|---|---|
| `engine/<layer>/<path>` | `raea-<layer>-<path>`, systems as `sys` | raea-core-ease, raea-sys-frame, raea-runtime-render-plugins |
| `apps/<path>` | `raea-app-<path>`, or the name of what it ships: its binary, or the library or wasm module the release copies by name (`tools/release.sh`, `tools/release-web.sh`) | raea-app-game; raea (`apps/cli`), raea-app (`apps/app/src-tauri`), raea-page-host, raea-perceive, raea-bundle, raea-web, raea-shape-web |
| `integrations/<name>/<kind>/<part>` | `raea-<name>-<part>`, or `raea-<name>` when the part is the integration itself | raea-character-motion, raea-forma |
| `tools/<path>` | `raea-tool-<path>` | raea-tool-bench-notice |
| `experiments/<path>` | `raea-experiments-<path>` | raea-experiments-tsl-trace-draw |
| `zoo/<path>` | `raea-zoo-<path>`, less a last `rs/` (the Rust folder of a polyglot one) | raea-zoo, raea-zoo-prompts |

A folder name that two layers both use names a different concept in each, which the layer in the name tells apart
(one concept in two layers is one crate: `k` was, until raea-sys-k took its CPU half):

- `media`: raea-io-media, the decoders and encoders; raea-runtime-media, the `raea media` verb on them.
- `scene`: raea-core-scene, a composition's 3D as data; raea-runtime-scene, its rows; raea-runtime-scene3d, the rows
  drawn with Bevy; raea-app-scene, the check's `scene` source.
- `page`: the glossary's page row; raea-page-host is the binary that hosts one page.
- `bundle`: raea-bundle, Rolldown as the library the release ships; raea-runtime-bundle, a composition made into one
  script with it.
- `plugins`: raea-runtime-plugins, the hooks a Bevy plugin registers with; raea-runtime-bevy-plugins, the plugins a
  project declares; raea-runtime-render-plugins, raea's own engine as a plugin group; `sdk/plugins`, their TypeScript.
- `lightbake`: raea-sys-lightbake, the bake; raea-app-lightbake, the verb and its comparison with Cycles.
- `render` and `web`: the engine's crate and the SDK's TypeScript package of the same name.

Text a model reads lives in one managed home: a guide in `skills/`, a one-shot call in `zoo/fns`, text that ships inside
code in the prompt registry (`zoo/prompts/`, named by key through `say()` or `raea-zoo-prompts`; zoo/README.md, "Prompts").

A Rust brick under `engine/systems` is Bevy plugins. Its lib.rs doc says what they read, write and emit and names its
public `SystemSet`s; other bricks order against those sets, never against its system functions. Its test is one line,
`raea_sys_frame::plugin_test!(render, needs, plugins)` (`engine/systems/frame/src/test_app.rs`), which fails when two
systems, one of them raea's, touch the same data in no fixed order.

## How a workspace runs

A workspace is a server, or several, and Cloudflare. **Cloudflare keeps everything; a server works on it and can be wiped.**
Nothing else runs raea cloud's work: a design that needs a second compute provider, a list of machines, or a machine
given to an agent by hand is wrong here (`tools/retired.sh` refuses the old names).

```mermaid
flowchart LR
  P[person or API] --> A[raea cloud's Worker: projects, queue, keys]
  A -->|the workspace's server number| D[door]
  D -->|the tunnel the server opened| S
  subgraph S[the workspace's server]
    V[agent VM, one a working project] -->|a project's folder, by hash| F[farm: 2 renders at once]
    L[library jobs: proxy, index, frame]
    B[(blobs: originals by hash)] --> F
  end
  R[(R2: originals, proxies, finished files, homes)] <--> S
```

| Name | What it is | Starts | Ends | Kept where |
|---|---|---|---|---|
| server | an Intel GPU machine that works for one workspace | `host.sh new NUMBER` | never by itself | a cache only |
| door | the Worker every request to a server goes through (`door.ts`) | - | - | the key all servers' tokens are made from |
| agent VM | the virtual machine one project's agent works in | the first request to that project | 3 idle minutes | nothing of its own |
| home | a project's folder and its agent's session | with the project's first VM | with the project | R2 `raea-server-homes`, under its workspace's key, after each VM ends; on the server 7 days |
| original | a file as it was shot | uploaded or synced | with the library | R2, or the Drive it is synced from |
| proxy | an original's 540p copy, a keyframe a second, for the agent's eyes only (an agent VM calls it a light copy) | when the file joins the library | with the library | R2, by the original's hash |
| blob | an original on the server, by its hash, checked as it lands; its proxy, index and renders all read this one copy (`originals.py`) | the first of them needs it | least recently used, over 180 GB or under 40 GB free | the server |
| farm job | one final cut, rendered whole from originals, then checked | an agent's `raea render` | its files sent on; dropped when nobody follows it for 2 minutes | the server, an hour |
| library job | a proxy, an index or a frame of one file | a file joins the library | its answer read | the server, a day |
| build | raea itself, from main | `roll.yml` | the newest few stay | the server |

**A project, start to end.** Its first request starts its VM and brings its home back from R2. Its footage arrives as
proxies with their words and contact sheets, so the agent never waits for an original. A look at 12 stills or fewer
draws in the VM, on its CPU, from proxies, and only those frames. A final cut goes to the farm, which fetches the
originals it lacks, draws every frame on the GPU, and reads its takes and encodes the cut on Intel's video engines (a
master is libx264's; `engine/io/media/src/ffmpeg/intel.rs` says which takes). Of a take it reads only the part of the
picture each shot shows (`Part`, `engine/io/media/src/codec/mod.rs`), a few frames ahead of the drawing. A cut whose files
haven't changed since its last render in the same turn isn't drawn again; any change draws that whole cut again. Finished
files go to R2. After 3 idle minutes the VM ends and its home is saved.

**Who goes first.** Clients' work does. raea cloud says when it wakes a project's machine that the project is one of raea's
own reruns (`x-raea-test`), and the server keeps that with the project (`agents.py` `testing`). Reruns hold at most half
the places and none a client's project waits for; their renders go one at a time, and one is paused where it is while a
client's render waits or draws (`jobs.py` `way`). A library job waits for clients' renders too, five minutes at most, as an
agent may be looking for that file. A rerun's waits never count towards a second server.

**What one server takes** (an i5-13500 with 64 GB; `sdk/cloud/test/host-map.py` holds the limits to the code):

| Limit | Value |
|---|---|
| agent VMs at once | 6 |
| renders at once | 2 |
| library jobs at once | 2 |
| memory left free before a VM starts | 8 GB |
| footage kept on its disk | 180 GB |
| disk always left free | 40 GB |

Measured on the first server, 24 and 25 December 2026: ten finished 1080x1920 ads, 6 minutes of video in all, took 14.6
minutes with their checks (about 25 finished minutes an hour); indexing a minute of 4K took 108 s and its proxy 9.6 s;
the network gave 280 Mbit/s in and about 200 out; seven projects at once ran as six and one that waited, with 27 GB of
memory free. Since 26 December
2026 it reads only the part of a take that shows, on the video engines: the same 34 s ad of 4K takes went from 70 s to
29.5 alone, and from 96 to 55 beside another. So a burst waits for renders first, new 4K footage waits for the network, and memory waits last.

**A second server** is due when people wait: projects queue for a VM, or finished cuts queue for the farm, for more
than ten minutes on three of the last seven days. Each server keeps its waits and says when that is so
(`deploy/host/waits.py`, `/v1/health` `waits`); raea cloud's staff page shows it and `drift` opens an issue. It comes
by the month and takes days to arrive, so nothing scales by the hour. A project stays whole on one server (its home,
footage and renders), so a second one doubles how many projects work at once and makes no single project faster.

With several, raea cloud puts a project on the server with the most room when it starts, and it stays there (its Directory
keeps which); a file's library jobs go to the least busy. A project can move once all of it is in R2: `/v1/health`
`held` names the ones only that server has, and a server opens its own copy of a home only when R2 has no newer one. So
one taken off the list gets nothing new and goes when it holds nothing.

## Services and what builds them

The target: every service is built by CI from a merged main commit, and answers `/v1/health` with that `commit`.
`tools/system.sh drift` asks each service that says its commit (the workspaces' servers, raea cloud's API, dashboard
and site) and compares it with main; `.github/workflows/drift.yml` runs it daily and opens an issue when one has drifted.
raea-platform builds against one raea commit, the one its `raea.pin` names, and its services say that pin too.

| Service | Source | Built today | Target |
|---|---|---|---|
| raea's Linux build of each main commit | raea `.github/workflows/main.yml` (`tools/release.sh`, `RAEA_MAIN_BUILD=1`) | CI, every push to main | done: kept 90 days as the run's `raea-linux` artifact, never published |
| raea's macOS (Apple Silicon) build of a commit | raea `.github/workflows/main-macos.yml` (`tools/release.sh`, `RAEA_MAIN_BUILD=1`; not in `main.yml`, so `roll.yml` never waits on it) | CI, by hand | done: kept 90 days as the run's `raea-macos` artifact, unsigned, never published |
| a workspace's own server (Intel GPU: its agents, renders, checks, media, scene, proxies, frames, index, search words) | raea `sdk/cloud/deploy/host/`: `farm_host.py` answers, `agents.py` runs each project's agent in a virtual machine that is there only while it works, `jobs.py` renders, `library.py` and `indexer/` the library. Reached only through `door.ts` (Worker `raea-host-door`) and a tunnel the server opens, its SSH too (`ssh.sh NUMBER`). Which workspace has which: raea-platform `harness/servers.ts` (`/v1/admin/servers`). Its disk is a cache: footage and finished files are the library's in R2, a project's folder is kept in R2 `raea-server-homes` | raea itself: CI `roll.yml` after each main build and hourly (`sdk/cloud/deploy/roll.sh`), used from the next job and the next agent. Its own code and images: it takes them from main itself within the hour, builds them, and puts back what it had if they don't answer (`update.sh`, `raea-update.timer`); its models by hand (`host.sh models`). Drift says when any is behind | done |
| raea-cloud (API), its dashboard and site | raea-platform `apps/site/cloud/deploy.sh`; the dashboard's source is raea `apps/dashboard` (`build.ts`), built at `raea.pin` | by hand, only main's head, from a clean tree, with raea at `raea.pin`; each says `commit` and `pin` (`/v1/health`, `/version.json`); `raea.pin` moved by the pull request raea's `pin.yml` opens after each green main build, merged once the platform's gate (its `gate.yml`) passes | CI from main on a `raea.pin` bump, after the platform gate |
| raea-api, admin, hits Workers | raea-platform `apps/site/*` | `wrangler deploy` by hand | CI from main, after the platform gate |
| raea.io (Pages) | raea-platform `apps/site` | by hand | CI from main |
| releases | raea `tools/release.sh` (CI release workflow) | CI | unchanged: published only when Shane says "publish" |
