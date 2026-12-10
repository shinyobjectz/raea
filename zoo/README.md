# zoo: every model raea runs, managed in one place

Shane, 12-06: one place for every model, split by where it's delivered, so no one confuses again where a model runs
or where it's referenced. The targets can differ completely (model, size, quantisation, runtime), but they're managed
here, side by side.

| file | what |
|---|---|
| `zoo.tsv` | the catalog: one row per model and target. Nothing about a model (weights, runtime, where it lives, licence) is written down anywhere else |
| `check.sh` | the rules below, checked; `--code` also lists model ids in code that no row names |
| `python/raea_zoo.py` | the Python API: which model this target runs, from where, on what device; refuses a model with no row |
| `rust/models.rs` | the Rust API, built into `raea-sys-ml` as `raea_sys_ml::models` (fetch once, the model folders) |

## Targets

| target | what it is | where models live |
|---|---|---|
| `cloud` | Modal: the render farm and cloud boxes (`sdk/cloud/deploy/modal`), and projects' Modal apps (unrender's `raea-unrender`) | volume `raea-models` (`/raea`, `/feed`, `/library`, uploaded by `sdk/cloud/deploy/modal/models.sh`); a project's own volumes |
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
   up to Modal is `sdk/cloud/deploy/modal/models.sh`. Both carry only models with a row here for that target.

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
zoo/check.sh --code                                  # the rules, and model ids in code with no row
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
request to by default (made.app, fal, OpenRouter, Groq, Fish, Tripo, MiniMax, kimi.com, Replicate) has a row whose
runtime starts `hosted API, <provider>` and whose `where` is the provider's. `zoo/check.sh --code` fails a provider host
found in code with no such row. A catalog the person picks from (engine/io/gen-comfy api_nodes.rs) is one row naming the file.

Not models, so not here: data files that ship beside them (`fixes/fixes-library.db`, packed by the release), and
usage-report APIs (apps/site/cloud harness/coding.ts reads Anthropic's and OpenAI's billing, not a model).
