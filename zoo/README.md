# zoo: every model raea runs, managed in one place

Shane, 12-06: one place for every model, split by where it's delivered, so no one confuses again where a model runs
or where it's referenced. The targets can differ completely (model, size, quantisation, runtime), but they're managed
here, side by side.

| file | what |
|---|---|
| `zoo.tsv` | the catalog: one row per model and target. Nothing about a model (weights, runtime, where it lives, licence) is written down anywhere else |
| `ids.tsv` | the ids code sends to a vendor or fetches from Hugging Face, by zoo key (each one also in that key's weights column) |
| `capabilities.tsv` | what the dashboard and the Workers ask for (search, transcribe, Ideate's voice, generation, a step's checks...), by the zoo keys that answer it and the API paths that ask; `gen.py` writes `routes.json` from it: each capability's targets, those where one of its keys ships. The desktop's local Worker answers what its machine has and forwards the rest to raea cloud; the dashboard shows a capability only where it has a route |
| `providers/` | one client per hosted vendor, a folder each (`providers.tsv` lists them with their hosts and key variables): the Rust ones are `raea-zoo`'s modules, beside a vendor's TypeScript or Python client where a bench or the farm needs one |
| `modal/` | the Modal apps that serve or deliver raea's own models (SAO, TokenSynth, Hugging Face weights into a volume, `models.sh`); the render farm is a service and stays in `sdk/cloud/deploy/modal` |
| `local/` | the local runners: what raea installs on this machine the first time it's asked for (`<name>/setup.py`, run through uv, on `local_setup.py`) and runs out of process: the models SAO and TokenSynth (their rows below), and the solvers that share their installer but have no weights, so no row (goo: MLS-MPM and SPH; splat: COLMAP and Brush; matchmove: COLMAP). `raea_io_assets::runner` finds them here and `setup.sh NAME` sets one up by hand, the release ships the folder whole, and `check.sh --code` fails a runner anywhere else |
| `gen.py` | writes the typed keys from the three tables: `ids.rs` (Rust), `ids.ts` (TypeScript), `python/zoo_ids.py`; and, with `gen_fns.py`, the typed prompt functions; generated, never edited |
| `lib.rs`, `Cargo.toml` | the `raea-zoo` crate: the typed keys and the Rust clients |
| `ml/`, `tests/ml.rs` | `raea-zoo`'s `ml` feature: ONNX models on ONNX Runtime, loaded once per process and run on this machine (the model registry, jobs named by what they compute, the model cache and its Hugging Face downloads) |
| `check.sh` | the rules below, checked, and the typed keys up to date; `--code` also fails a vendor's host, key variable or model id written outside zoo/ |
| `code.allow` | the files outside zoo/ that may still name one, each with why |
| `python/raea_zoo.py` | the Python API: which model this target runs, from where, on what device; refuses a model with no row |
| `fns.tsv`, `fns/` | the typed prompt functions: one row and one folder each (below) |
| `prompts/` | the prompt registry: text a model reads that ships inside code, one file per namespace (below); `prompts/sinks/` holds the prose census's ast-grep rules, `prompts/rs/` the `raea-zoo-prompts` crate |
| `prices.tsv`, `subscriptions.tsv` | the API price of each model a subscription's agent runs on, and each subscription's monthly price, each with the vendor's page and the day it was read; `gen.py` writes `prices.ts` (below) |

## Prompt functions

A one-shot model call with a fixed prompt and a typed answer is a function: a row of `fns.tsv` (its model by zoo key, its
output mode, its request fields, the code that calls it) and a folder `fns/<id>/` holding `prompt.md` (a `[system]`
and a `[user]` section, `{{name}}` for each input), `in.schema.json` (the inputs, with one example) and `out.schema.json`
(the answer). `gen.py` writes them into `fns.ts`, `fns.rs` and `python/zoo_fns.py`, each with its version, `id@hash`: a
hash over everything the function asks with, so any edit is a new version and every answer says which one wrote it.
The runtimes (`providers/fns.ts`, `providers/fns.rs`) render the request, ask through the zoo's one OpenRouter client
(OpenRouter's structured output when the row says `schema`, from providers that support it), read the answer leniently
(a `lines` function's answer is JSON lines, one object a line, each held to out.schema.json: one a caller can draw as it
streams, as Ideate's view makers `view.scene`, `view.cut` and `view.board` are read),
hold it to `out.schema.json` and the caller's own check, re-ask once with what's wrong, and otherwise throw with the raw
text: never a default. A caller that asks another model or other request fields than the row's (a bench's override)
gets the version with `~` and a hash of what it sent instead, so a recorded answer never names a request it wasn't.
Two more options are TypeScript's: `attach` (content parts the model looks at beside the user message's text: posters,
a video, a PDF, a sound) and `send` (who answers in OpenRouter's place, as its chat does: raea cloud asks some of its
functions of the workspace's own box agent, through `textSender`, which turns an asker of text into one; the caller names it in `model`, so the version says so). `fns/<id>/request.snap.json` is the request each example renders to; the TypeScript and Rust
tests render the same (`cd zoo && bun test`, `cargo test -p raea-zoo`, both in tools/check or CI). A function may keep
its known failures beside it (`failures.jsonl`: row ids, their split and what was wrong), from train and val rows only:
held-out (`test`) rows are for measuring, never for tuning a prompt or choosing its examples, so their failures are never
committed where an optimizer could read them (zoo/fns/fns.test.ts fails a test row in any failures.jsonl).

A function may also keep a starter eval set beside it (`evals.jsonl`): rows `{id, split, input, expect}`, each input
the function's own (a `{"$file": path}` value is that file of the repo, read as text) and `expect` what its answer must
hold (a value equal, `{"$re"}` matching, `{"$lt"}`/`{"$gt"}` bounding a number, an object's fields each holding, an
array holding each expected element somewhere). The raea app's functions (`note.*`, `taste.propose`, `piece.revise`,
`game.revise`, `research.brief`) and raea cloud's keep one each, run offline by `apps/app/host/evals/fns.ts` on the environment's key (a
row's `attach` goes with it); in the app they ask with the person's own OpenRouter key (`call`'s `key`), and without one
the feature is off and says so, except `research.brief`, which Ideate asks of the person's own AI (`call`'s `send`). Eval rows use made-up companies only, never a client's data or names.

A function may keep the data its callers fill an input from beside it, one copy for every caller: `swipe.read/axes.json`
holds the axes and labels a swipe graph starts with, by lens (`general`, `game ads`), which go into its `{{axes}}`. raea
cloud reads it at its raea.pin, and `gen.py` writes it for the swipe-graph skill as `skills/swipe-graph/tools/axes.gen.mjs`
(the plugin ships `skills/` alone).

Offline, a function's prompt is tuned and its work scored by the eval layer, `tools/evals` (never in a run, never a gate in
`raea check`); its README says how, and its models are the zoo key `raea/evals`.

```ts
import { storyExtract } from "../../../zoo/fns.ts";
const { out, version } = await storyExtract({ script });   // version: "story.extract@<hash>"
```

## Prompts

Text a model reads that ships inside code (a tool's description, help or an error an agent reads, check wording, a
guard line) is a key of the prompt registry, never a literal in code. `prompts/<ns>.md` holds a namespace: its first
line names the code that owns its texts and who reads them (`owner: apps/app; reader: the person's agent`), then one
`## key` section per text, `{{name}}` where a value goes; the key is `ns.key` (a `## ` line that isn't a key's name, `## The fetch was thin`, is the text's own heading). `gen.py` (with `gen_prompts.py`) writes
`prompts.ts` (`say("guard.data", { what })`, a branded `Prompt`, its key and vars checked by tsc), `prompts/rs/src/keys.rs` (with a file a namespace in `keys/`)
for `raea-zoo-prompts`, a core crate with no dependencies (`raea_zoo_prompts::guard::data(what)`), and `python/zoo_prompts.py`
(`say("guard.data", what=...)`), with copies of `prompts.ts` where `zoo/` doesn't ship: `sdk/cloud/server/prompts.gen.ts`
(the box server's image) and `apps/dashboard/prompts.js` (plain JavaScript, served as it is). A function's `prompt.md` takes a key's text as `{{> guard.data what="the post"}}`,
filled in before the function is hashed. A key's version is `key@hash` (sha256 of its text, 12 hex characters), and
`BUNDLE` hashes them all, so a run that records it names every word the registry could have given it.
`check.sh --prompts` (the `prompts` gate) fails a key code names that doesn't exist or isn't given its vars, a key
nothing uses, a run of 9 words in two keys or in a code file (a generated one is exempt), stale generated files, and a
private name. Text still inline where a model reads it is counted as the census kind `prose` (`tools/system.py`, with
the ast-grep rules in `prompts/sinks/*.yml`): each rule's count can only fall, a fall in one never paying for a rise
in another, and no Census-Raise line allows a rise. A rule whose count reached 0 is strict (`severity: error`): any
match of it fails, as does a page action's description (`about`, in the actions a page emits). The errors and refusals an agent reads are rules too (an `invalid()`, an `ApiError`'s or an
`Error`'s message or one of the code's own error classes' (an `HttpError`), a JSON answer's `error`, a tool's `{ refused }`, Rust's `anyhow!`, `bail!` and `ensure!`, and an `Err(...)`'s message or what `map_err`, `ok_or` and `ok_or_else` are given; a test's
own text isn't counted). A module whose text is all keys is named in its root's `strict.txt` (`prompts/strict.txt`
here), a folder (`dir/`) naming every file under it: any match in it fails.

raea-platform's private text is a root of its own, `prompts/` at its top, in the same format: `gen_prompts.py --root
prompts --out FILE`, run at its `raea.pin` from the zoo it links, writes its `say()` over raea's keys and its own (its
`BUNDLE`, and raea's as `RAEA_BUNDLE`), and with `--check` holds its code to both roots and its own keys to being used.
Its keys may say raea's; raea never names its keys, and a namespace is in one root. Its gate runs the prose census
over its tree too (`tools/system.py prose`, copied at the pin): each rule against its own count at the base, since
raea's strict marks are raea's counts, and its own `prompts/strict.txt`. A text goes there only if it names a person, a client, a private service,
pricing or strategy; anything else is raea's, here. A namespace of raea's whose code is that repo's (its cloud's tools,
public words) names the repo in its head line, `owner: raea cloud (raea-platform <its file>, at its raea.pin); reader:
...`: raea's check doesn't ask raea's code to use those keys, and that repo's check does. Its `prompts/outside.txt` names the files its census
doesn't count, on either side, and whose words aren't held to the keys: a page's own words, which only a person reads, and code that runs where the registry
can't be imported (a build script under node, a Vite config, a browser game), a # line above each saying which.

## Targets

| target | what it is | where models live |
|---|---|---|
| `cloud` | Modal: the render farm and cloud boxes (`sdk/cloud/deploy/modal`), and projects' Modal apps (unrender's `raea-unrender`) | volume `raea-models` (`/raea`, `/feed`, `/library`, uploaded by `zoo/modal/models.sh`); a project's own volumes |
| `mac` | the desktop app and CLI on Apple silicon: Core ML and MLX allowed | `~/.local/share/raea-models` (perception), `~/.cache/raea-feed/models` (fetched on first use), `~/.raea/models` (the app library) |
| `windows` | the desktop app and CLI on Windows | the same folders, ONNX Runtime from `onnxruntime.dll` beside the exe |
| `linux` | the CLI on Linux | the same folders |

`desktop` in a row means mac+windows+linux with one build. Split it the moment one OS runs something different.

## Rules

1. **A model runs only if it has a row for the target it runs on.** Code asks the zoo (`raea_zoo.use(key)` from
   Python; the Rust API's folders from Rust). A model id in code with no row fails `check.sh --code --strict`.
2. **Every model says something for every target.** Each key's rows cover cloud, mac, windows and linux once each. A
   target it never runs on gets a row with state `none` and why. A project that is cloud-and-Mac only says so once in a
   `project/*` row.
3. **Parity: a change on one target is decided on the others.** All of a key's rows carry the same `reviewed` date.
   Change the cloud row and the check fails until you've looked at the desktop rows and dated them too: the same
   model, a different build (MLX for CUDA, int8 for bf16), or `none` or `planned` with the reason. Desktop work owes the
   cloud the same. A note with `parity owed` lists what's still open; `check.sh` prints them.
4. **Delivery stays in its one place.** What a release packs is `tools/release/models.tsv` (URL and sha256); what goes
   up to Modal is `zoo/modal/models.sh`. Both carry only models with a row here for that target.

5. **Nothing outside zoo/ names a vendor or a model id.** Code calls the vendor's client here (`raea_zoo::fal`,
   `zoo/providers/openrouter/openrouter.ts`, ...) and names a model by its zoo key: `raea_zoo::raea::nano_banana_2::MADE`
   in Rust, `raea.story_bench.openrouter_extractor` in TypeScript, `zoo_ids.IDS["raea/glm-5.3-flash"]["openrouter"]` in
   Python, so a typo fails to compile (or, in Python, to start). `check.sh --code` fails a vendor's host, the variable
   its key is read from (providers.tsv) or a model id (ids.tsv's, and Hugging Face ids of the known orgs) written in
   raea's files outside zoo/. Prose isn't read: Markdown, the specs and the broken register say these to people. A
   file that must name one anyway is in `code.allow` with why, and that list only shrinks.

## Columns of zoo.tsv

`key  targets  state  runtime  weights  where  licence  reviewed  note`, tab-separated.

- **key**: `project/model`. `raea/...` is the engine and its apps; `unrender/...` is `projects/unrender` in the
  workspace repo (raea-2). The same weights used by two projects are two keys: each project decides its own targets.
- **state**: `ships` (in a release or a deploy), `dev` (a project's pipeline), `bench` (a bake-off arm), `planned`,
  `none`, `found` (in code, use not traced yet).
- **reviewed**: the date a person last decided the key on every target, or `unverified` (filled in from code without
  checking every target; the check counts them, and each one is worth tracing).

## Using it

```bash
zoo/check.sh --code                                  # the rules, nothing outside zoo/ names a vendor or id
python3 zoo/gen.py                                   # the typed keys and functions, after an edit to zoo.tsv, ids.tsv, providers.tsv, fns.tsv or fns/
python3 zoo/python/raea_zoo.py unrender               # unrender's models on this machine
python3 zoo/python/raea_zoo.py unrender --target cloud
```

```python
sys.path.insert(0, os.environ.get("RAEA_ZOO", os.path.expanduser("~/raea/zoo")) + "/python")
import raea_zoo as zoo
row = zoo.use("unrender/whisper")   # this target's row; RuntimeError if it doesn't run here
dev = zoo.device()                  # cuda in the cloud, mps on a Mac
```

A Modal image that runs zoo-managed code adds the folder: `.add_local_dir(Path.home() / "raea" / "zoo", "/root/zoo")`
and `RAEA_ZOO=/root/zoo`.

Hosted models are rows too (Shane 12-06: "all models need to be in zoo and their apis"): every model raea sends a
request to by default (made.app, fal, OpenRouter, Groq, Fish, Tripo, MiniMax, Replicate, Workers AI) has a row whose
runtime starts `hosted API, <provider>` and whose `where` is the provider's, and its vendor is a row of
`providers/providers.tsv`. An agent the person picks and signs in to (Claude Code,
Codex, Kimi Code, Antigravity, OpenCode on their own key) runs the models it chooses and has no row; the model raea
starts one on, where it picks (OpenCode's first model, `raea/claude-sonnet-5.5`), does.

## Prices and subscriptions

An agent signed in with a subscription (Claude, ChatGPT, Google AI) costs a month's price however much it
works, so raea cloud splits each sign-in's price over the month's runs on it, by what each run's tokens would have cost
on the API (raea-platform's `harness/model-cost.ts`, at `raea.pin`). Both prices are here and nowhere else:
`prices.tsv` (USD per million tokens of input, output, cache read and cache write, a row per model and the day it starts
to hold) and `subscriptions.tsv` (USD a month, one per vendor `assumed` until a sign-in's subscription is set). `gen.py` checks them
and writes `prices.ts`: the rows, `priceOf(model, at)` (a reported id that starts with a row's and a `-` is that model),
`apiUsd`, `subscriptionOf` and `assumedSubscription`. A price is read from the vendor's own page, and the row says which page and when;
re-read them when a vendor changes its prices or a new model comes into use (a model with no row is shown with no
price, never guessed).

Not models, so not here: data files that ship beside them (`fixes/fixes-library.db`, packed by the release), and
usage-report APIs (apps/site/cloud harness/coding.ts reads Anthropic's and OpenAI's billing, not a model).
