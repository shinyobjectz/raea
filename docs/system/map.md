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
| `broken.tsv` | what is broken now and what was fixed: each row's probe exits 0 when the defect is gone |
| `census.scopes` | the folders the census counts on their own (an imported app), so neither side pays for the other; the census itself is below |

## When something goes wrong (the procedure)

1. Add a row to the owning repo's `docs/system/broken.tsv` (its id as the file's head says), with a probe that fails
   now. The probe is a shell command run from the repo's root; it exits 0 once the defect is gone.
2. Fix it where `facts.tsv` and this map say it is owned: never by adding a sentence to a prompt, a guide or a memory
   note.
3. When the probe passes, mark the row `fixed`. From then on, CI fails if the probe fires again.
4. Write a memory note only for what no probe can check, such as taste and direction.
5. Before merging, ask of the diff: does this make one fact, name or rule in a second place? Does one change now land
   in one place? `tools/system.sh check` asks the parts a script can.

A person's note on a run that raea cloud routes to a check or a capability arrives as a draft row it keeps on the note
(its id and probe left blank), never a row here: it stays open until someone does step 1 with it, probe and all, and
marks it promoted with the row's id. A function's draft (a row for `zoo/fns/<id>/failures.jsonl`) is kept and promoted
the same way. `GET /v1/notes/drafts?open=1` lists the open ones; `POST /v1/notes/:note/promote {kind, i, as}` marks one.

## The census

`tools/system.sh check` counts the special cases of each kind (swallowed errors, sleeps, env reads, disabled tests, type
escapes, dated comments) and the hand-written lines, here and at the change's base commit (where the branch left
origin/main; on main, the last commit's parent), with the same code on both sides. A kind that rose fails, as does
`KIND@FOLDER` for a folder `census.scopes` names. No count is committed, so no two pull requests edit the same line.
A rise the change means is said in a commit message, which a squash merge keeps (or in the pull request's body):

    Census-Raise: KIND[@FOLDER] +N: why it can't be paid for

The check prints each rise and the line that allows it, or the line to add. `tools/system.sh census` shows each count
here, at the base and the change. A folder joins `census.scopes` only with code that enters by a move.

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
renders and checks and `check` for the check at a stop, so a finding is blamed on its step (tools/evals `loop.ts`).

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
| `docs/` | specs, the manual, and `system/` (this map, facts, glossary, the broken register); a spec of one app sits beside it in its `docs/` (`apps/app/docs`, `apps/dashboard/docs`), one of an integration in its `specs/` | code |
| `tools/` | the repo's gates, scripts and benches, for developing raea | what a release ships or runs (B111: `ensure.sh` still does) |
| `vendor/` | copies of third-party crates (`vendor.toml` says why each is here and what drops it), each with its licence | raea's own code |
| `examples/` | small projects that show one feature each | anything raea itself imports (B112: the app host still does) |
| `LICENSES/` | written by `tools/licenses.sh`, never by hand: the licence files of the crates.io crates the plugin catalog builds in, which the release ships; vendor/ keeps its own | a licence of raea's own |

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

## Services and what builds them

The target: every service is built by CI from a merged main commit, and answers `/v1/health` with that `commit`.
`tools/system.sh drift` asks each service that says its commit (the farm, the boxes, raea cloud's API, dashboard and
site) and compares it with main; `.github/workflows/drift.yml` runs it daily and opens an issue when one has drifted.
raea-platform builds against one raea commit, the one its `raea.pin` names, and its services say that pin too.

| Service | Source | Built today | Target |
|---|---|---|---|
| raea's Linux build of each main commit | raea `.github/workflows/main.yml` (`tools/release.sh`, `RAEA_MAIN_BUILD=1`) | CI, every push to main | done: kept 90 days as the run's `raea-linux` artifact, never published |
| raea's macOS (Apple Silicon) build of each main commit | raea `.github/workflows/main-macos.yml` (`tools/release.sh`, `RAEA_MAIN_BUILD=1`; not in `main.yml`, so `roll.yml` never waits on it) | CI, every push to main and by hand | done: kept 90 days as the run's `raea-macos` artifact, unsigned, never published |
| a workspace's own render server (Intel GPU: renders, checks, media, scene, proxies, frames, index, search words) | raea `sdk/cloud/deploy/host/` (`farm_host.py` speaks the farm's API; `jobs.py` renders, `library.py` the library); `host.sh setup`, `build ARCHIVE`, `indexer`. Reached only through `door.ts` (Worker `raea-host-door`, `wrangler deploy -c deploy/host/wrangler.jsonc`) and a tunnel the server opens. Which workspace has one: raea-platform `harness/hosts.ts` (`/v1/admin/hosts`), told to its boxes (`server/farm-door.ts`) | by hand | a new main build put on each server by `roll.yml` |
| farms `raea-farm-<build>` (Modal, one a main build) and boxes `raea-box-N` (Fly) | raea `sdk/cloud/deploy/roll.sh` (`modal/farm.py`, `fly/box.sh image`) | CI `roll.yml` after each main build and hourly | done: the build's farm first, then each box that is idle at its turn (`deploy/fly/busy.sh`); a box working stays on its build and reaches that build's farm (`server/farm-door.ts` `farmOf`) until a later run moves it; a farm no box runs is stopped, but the newest two; a box that does not answer is left behind as a failed run's finding; no overlays; health says the commit; drift lists boxes and farms by build |
| ingest, proxy (Modal) | raea `sdk/cloud/deploy/modal/{ingest,proxy}.py`; ingest is the one cloud indexer (raea cloud's index jobs and raea-api's library jobs), its image and server beside it in `ingest/`, bundled by `ingest/cloud-build.sh` from a clean main commit | by hand | CI from main |
| raea-cloud (API), its dashboard and site | raea-platform `apps/site/cloud/deploy.sh`; the dashboard's source is raea `apps/dashboard` (`build.ts`), built at `raea.pin` | by hand, only main's head, from a clean tree, with raea at `raea.pin`; each says `commit` and `pin` (`/v1/health`, `/version.json`); `raea.pin` moved by the pull request raea's `pin.yml` opens after each green main build, merged once the platform's gate (its `gate.yml`) passes | CI from main on a `raea.pin` bump, after the platform gate |
| raea-api, admin, hits Workers | raea-platform `apps/site/*` | `wrangler deploy` by hand | CI from main, after the platform gate |
| raea.io (Pages) | raea-platform `apps/site` | by hand | CI from main |
| releases | raea `tools/release.sh` (CI release workflow) | CI | unchanged: published only when Shane says "publish" |
