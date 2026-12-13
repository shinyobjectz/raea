#!/bin/bash
# What raea's loop made legacy, named nowhere (docs/goal.feature MK41, MK45): every rule is raea/goal's (sdk/goal), run
# by `raea check` at edit, render, publish and done; `raea make` is the asset tools; and the commands, files and
# code they replaced are gone with no alias. A skill, a guide, the manual, help text or code that still names one teaches an agent a command that isn't
# there, so this fails on each, with its file and line and what to say instead.
#
#   tools/legacy-names.sh [DIR...]   this checkout and its submodules, and each DIR given (a raea-platform
#                                    or raea-feed checkout); CI runs it on this one
#
# Not held to it: this script, docs/goal.feature and docs/layout.feature (which say what was replaced), docs/decisions/one-js-engine.md (which
# says which JS engines were removed), the changelogs (docs/manual/whats-new) and dated records (docs/system/baseline.md, census.max, dupes.max),
# code that recognises an older raea by what it prints ("raea make status [DIR] ..."), and the code that moves a
# plan.org to plan.ts once (SKIP below names each).
set -euo pipefail
cd "$(dirname "$0")/.."

# each gone name, and what to say instead
NAMES=(
  'raea make status => raea check (--at done is what the Stop hook and raea cloud run)'
  'raea words check => raea check: its words pack holds an export to CUT.lines.txt'
  'raea frames check => raea check: its frames pack'
  'raea frames place => raea make place'
  'raea sound check => raea check: its sound pack'
  '(frames|sound|words)-check\.json => FILE.check.json (raea check)'
  'engine/runtime/(cut|goal)-plan => sdk/goal/src/packs/ (cut.ts, goal.ts)'
  'raea-runtime-(cut|goal)-plan => sdk/goal (raea/goal)'
  'naming-check\.ts => raea/goal'"'"'s naming pack'
  'raea make (check|seen|look|judge|gates)\b => raea check (the one check; make is the asset tools)'
  'raea ask\b => raea check (docs/check.feature: a model'"'"'s opinion is no check)'
  'raea judge\b => raea check (docs/check.feature: a model'"'"'s opinion is no check)'
  'raea goal (seen|judge|gates)\b => raea check (docs/check.feature: the one check)'
  'check( [^ `]+)? --quick\b => render, then raea check OUT.mp4 (nothing runs after a save)'
  'check( [^ `]+)* --(taste|things)\b => raea check (no model grades taste; 3D is checked from the scene)'
  '([Tt]he|raea'"'"'s) quick[- ]check\b => raea check: nothing is checked after a save, and a render checks its own output'
  '(["'"'"'`]@?raea/ask["'"'"'`]|sdk/raea/src/ask)\b => nothing: raea/ask is gone (a model'"'"'s opinion is no check; raea check)'
  '"make", *"(check|seen|look|judge|gates)" => ["check", ...]: a spawned raea make check is refused with exit 2'
  'raea make plan\b => raea make blockout (a project'"'"'s tasks: raea goal tasks)'
  'raea next\b => raea goal next'
  'raea (clothes|motion|solid|wear|splat|physics|bake|sao|tokensynth|sounds|component)( |`|$) => raea make clothes, motion, solid... (MK45: the asset tools are under make)'
  '(`raea part|raea part (add|list))\b => raea make component (list, show, add)'
  'raea make shots\b => raea make framing, raea make lenschart'
  'raea transcribe\b => raea words'
  'raea controller\b => taste.ts for a standing rule, a feed post with an ask for a decision, the composition for a piece'"'"'s settings'
  '(@?raea/make|sdk/make)\b => raea/goal (sdk/goal)'
  'make\.feature => docs/goal.feature'
  'review/make\.json => review/goal.json'
  'review/goal\.judge\.json => review/judge/NAME.json'
  'make: (cut|scene|kit|shot|goal)\( => goal: cut(...), rules(...) (brief.ts'"'"'s `goal`)'
  'RAEA_CLOUD_(FRAMES|SOUND) => RAEA_CLOUD_CHECK'
  '/v1/faces => /v1/scene (its faces)'
  '(NAMING|SIZES|SOUND)_METHOD => RAEA_METHOD (one paragraph on the loop)'
  'plan\.org => brief.ts'"'"'s `plan` (raea goal tasks; docs/plan.feature, MK40, MK44)'
  'plan\.ts beside (its|the) brief => brief.ts'"'"'s `plan` (raea goal tasks; MK44)'
  '(\bmake|`make`) contract => brief.ts'"'"'s `goal` (cut(), rules()...: MK45)'
  '\bMake(Cut|CutPlan|Quoted|Phrase|Cta|Open)\b => CutGoal, CutPlan, Quoted, Phrase, Cta, CutOpen (raea/brief.gen)'
  'make-checks => goal-checks (raea cloud: the brief'"'"'s goals checked at every stop)'
  '#\+(TODO|LINK_STATES): => plan.ts: `keywords`, `trackers`'
  'sdk/task/src/org\.ts => sdk/task/src/doc.ts and literal.ts'
  'text/org => text/typescript (a plan is plan.ts)'
  # one JS engine (docs/decisions/one-js-engine.md): V8 everywhere; the engines it replaced and their switches are gone
  '[Jj]ava[Ss]cript[Cc]ore => V8, raea'"'"'s one JS engine (docs/decisions/one-js-engine.md)'
  '\b(JSC|Jsc)\b => V8, raea'"'"'s one JS engine (docs/decisions/one-js-engine.md)'
  '[Qq]uick[Jj][Ss] => V8, raea'"'"'s one JS engine (docs/decisions/one-js-engine.md)'
  '([Jj]itless|[Jj][Ii][Tt]-less) => V8 with its JIT (docs/decisions/one-js-engine.md says what would bring an interpreter-only iOS base back)'
  'BEVY_TSX_ENGINE => nothing: there is one engine (raea_native::jsengine::start())'
  'RAEA_JSC_[A-Z_]* => nothing: V8 has no such knob (RAEA_JS_HEAP_S and RAEA_INSPECT log its heap)'
  'use_jsc\b => no engine flag: GodotJS builds V8 by default (integrations/godot/tools/build)'
  # the ask stack and fingerprint's second judge (docs/check.feature CK0, CK4): a model's opinion is no check
  'score --ask\b => raea fingerprint score (a flag put to a model again is no check: docs/check.feature CK4)'
  '--ask (flags|unsure)\b => nothing: score --ask is gone (readings and postmortem keep --ask N)'
  'ask: "(flags|unsure)" => nothing: fingerprint.ts has no ask (docs/check.feature CK4)'
  'fingerprint things\b => the render'"'"'s own end checks and raea scene stage (3D is checked from the scene, not the frames)'
  'fingerprint-things/src/(things|geometry)\.rs => engine/systems/fingerprint/src/located.rs (where a flag is); 3D is the scene sources'"'"''
  '(raea-(app-ask|app-double|core-ask)|raea_(app_ask|app_double|core_ask))\b => nothing: the ask stack is gone (docs/check.feature CK4)'
  '(apps/(ask|double)|engine/core/ask)\b => nothing: the ask stack is gone (docs/check.feature CK4)'
  'io/clef/src/(client|media|route|cache)\b => engine/systems/fingerprint/src/critic.rs, the one part kept (the critic `fingerprint read` asks)'
  'ask\.feature\b => docs/check.feature (a model'"'"'s opinion is no check)'
  'RAEA_(ASK_DIR|ASK_ROUTE|CLEF_REPLAY)\b => nothing: the ask stack is gone'
  # one place for embeddings (docs/index.feature IX15): the encoders are the index's, and fingerprint is one crate
  '(raea-sys-columns|raea_sys_columns|systems/columns)\b => raea-sys-index (engine/systems/index encode/), whose dense pass keeps a file'"'"'s columns as rows'
  '(raea-sys-fingerprint-(use|things)|raea_sys_fingerprint_(use|things)|systems/fingerprint-(use|things))\b => raea-sys-fingerprint (engine/systems/fingerprint)'
  '(raea-fingerprint/columns|RAEA_COLUMNS)\b => the index'"'"'s rows by sha256 (Store::rows, docs/index.feature IX15)'
  'RAEA_CLAP_DTYPE\b => nothing: CLAP is fp32 only'
  # the one check (docs/check.feature CK7): the record read back is the check's own report
  'raea floor\b => raea check FILE, or raea check-source floor VIDEO.mp4 -o OUT.json alone'
  'RAEA_FLOOR_MEASURING\b => nothing: the farm runs check-source floor, and nothing read the flag'
  'raea findings\b => raea check FILE --json (each finding new or carried since which entry, and what is fixed; --open for what stands)'
  'raea gen check\b => raea check MODEL.glb (raea check'"'"'s mesh source; --fit FIXED.glb where gen check took -o)'
  'raea scene (lint|explain|faults|light|stage|lod)\b => raea check EDIT.tsx (raea check'"'"'s scene source: scene.contact, scene.stage, scene.lod, scene.light, scene.clearance, scene.faults, scene.motion; --world for its facts; --real KEY / --fine KEY for a verdict; tools/bench/notice for training)'
  'raea notes check\b => raea check [EDIT.tsx] --only notes (raea check'"'"'s notes source; --only notes.ID for one ask)'
  'raea world\b => raea check EDIT.tsx --world (a composition'"'"'s frames as facts: --frames N|A-B|A,B, --find JSON, --json)'
  # a fingerprint is heads over the index'"'"'s rows (docs/fingerprint.feature FP3a, FP8c): no service of its own, no reembed
  'fingerprint (serve|stop)\b => any raea fingerprint verb, in its own process over the index'"'"'s rows; the encoders stay loaded in raea index serve (its read op)'
  'RAEA_FINGERPRINT_HERE\b => nothing: every raea fingerprint verb runs in its own process'
  'fingerprint reembed\b => any raea fingerprint verb, which moves a fingerprint'"'"'s evidence to this machine'"'"'s encoders from the index'"'"'s rows'
  '(fingerprints/\.serve\.(json|log)|apps/fingerprint/src/(serve|reembed)\.rs)\b => raea index serve (engine/systems/index/src/serve.rs), the one resident process'
  # the native app target is gone (12-12): Blitz on Bevy is the one page stack, and apps run on the web target
  '(raea[-_]rune[-_](host|page|bevy)|engine/runtime/rune)\b => nothing: the native target is gone; an app runs on the web target, raea-page-host (Blitz on Bevy)'
  '(@raea/rune|sdk/rune)\b => nothing: the native target'"'"'s props are gone; style with CSS on the web target (Blitz on Bevy)'
  '(RAEA_RUNE_LAYERS|RuneLayer|RuneSlotsPlugin)\b => nothing: Blitz draws the whole page'
  'raea rune\b => raea app run|check|bundle APP.tsx (the web target, Blitz on Bevy)'
  # Bevy's Solari is gone (renderer plan R9, 12-12): <SolariLighting> is the traced preset, raea GI; no denoiser or scaler
  'RAEA_SOLARI_[A-Z_]+ => nothing: Solari is gone; the traced preset is raea GI (<Camera3d traced>, RAEA_GI_*), the reference <Pathtracer> (RAEA_LIGHT_SPP, RAEA_RT_*)'
  'RAEA_(METALFX|EMIT_TAA)_[A-Z_]+ => nothing: the MetalFX denoiser and scaler went with Solari (raea GI needs no denoiser)'
  'RAEA_LIGHT=solari\b => RAEA_GI=1 (the traced preset) or RAEA_LIGHT=pathtracer (the reference)'
  'SolariSettings\b => nothing: <SolariLighting> takes no props; it is <Camera3d traced>'
  'raea bench\b => raea light check (each light path against the path tracer); the denoise bench went with Solari'
  # five small SDK packages folded into their owners (the names an author imports, raea/<module>, are unchanged)
  '(@raea/dev_tools|sdk/dev_tools)\b => @raea/video/views (sdk/video/src/views.tsx; raea/views to an author)'
  '(@raea/asset|sdk/asset)\b => @raea/app/assets (sdk/app/src/assets.ts) and @raea/modelling/glb (sdk/modelling/src/glb.ts); raea/asset to an author'
  '(@raea/room|sdk/room)\b => @raea/render/room (sdk/render/src/room.tsx and room/; raea/room to an author)'
  '(@raea/ml|sdk/ml)\b => @raea/app/ml (sdk/app/src/ml.ts; raea/ml to an author)'
  '(@raea/wear|integrations/character/wear)\b => @raea/character/wear (integrations/character/sdk/src/wear; raea/wear to an author)'
  # the old topic aliases and raea/dev_tools, which nothing imported: sdk/tsconfig.base.json lists them no longer
  '["'"'"'`]raea/(animate|bevy3d|dev_tools|easing|glb|interpolate|matchmove|media|mix|overlay|paint|panel|pick|region|registry|screen|solid|song|splat|spring|timeline|words)["'"'"'`] => the prelude ("raea"), a Bevy-named module (raea/math, raea/animation, raea/audio, raea/video, raea/3d, raea/asset, raea/lint) or the file itself (@raea/PACKAGE/FILE, as sdk/tsconfig.base.json maps it)'
  '\bsdk/guides\b => skills/raea (each guide has one copy there; raea guide prints it): a path the regroup, the skills'"'"' move or tools/check retired is named nowhere'
  'raea-skills\b => skills/ in shinyobjectz/raea (the plugin: /plugin install raea --marketplace shinyobjectz/raea)'
  '(skills/(raea/3d/blender/[a-z_]+\.py|raea/craft/(checks|match-cuts)/|(fingerprint|swipe-graph)/install\.sh)|apps/cli/src/heard\.ts) => the code'"'"'s owner: integrations/blender/sdk/python/library/, sdk/goal/examples/ (raea guide NAME.ts prints one), sdk/video/src/heard.ts; a skill comes with the plugin or raea skills install'
  '\bdocs/(blender|capcut|character|creatures|drawn-characters|forma|godot|hands|layers|playables|wear)\.feature => the integration'"'"'s own specs folder (integrations/NAME/specs/; character, creatures, drawn-characters, hands and wear under integrations/character/specs/)'
  '\b((apps|sdk)/playable|engine/bevy-plugins|engine/io/provenance)([^[:alnum:]_-]|$) => integrations/playable (crates/playable, sdk); engine/runtime/bevy-plugins; nothing for provenance (no export is signed until Adobe approves raea'"'"'s signing)'
  'tools/(gate\.sh|no-void\.sh|bench/tsc([^[:alnum:]_]|$)) => tools/check (every gate a moon task): the names gate is tools/names.sh, the tsc ratchet tools/tsc.sh'
  # what nothing reached in the engine's Rust (12-13, rust-sweep): the legacy app's asks of a live page, an unset fallback, an unrun ci verb
  '(Live::(changed|clips)|HostCalls::otherwise|raea ci rgba-diff)\b => nothing: no caller was left (raea-page-host'"'"'s live stage draws whenever it steps; an app registers each call with HostCalls::on; raea ci patches samples a frame'"'"'s colours)'
  '(["'"'"'`]raea/(ui|feathers)["'"'"'`]|@raea/render/feathers|sdk/raea/src/(ui|feathers)\.ts|bevy3d/(ui(-[a-z-]+)?\.tsx?|feathers/)) => nothing: Bevy UI and Feathers authoring is gone (cut 12-13: nothing imported it); a page is HTML and CSS drawn by the page runtime, and Bevy'"'"'s own Text2d (with its TextSpan) is raea/sprite'"'"'s'
  # the bench's old pointers (A-KEY-25): the lightspeed scoreboard sits beside its harnesses, and the 10-27 solids prototype is gone
  'tools/bench/(scoreboard\.sh|ci/record\.jq|solids/proto) => tools/bench/lightspeed/scoreboard.sh and record.jq; nothing for the solids prototype (raea/render'"'"'s solid.ts is the SDK'"'"'s solids)'
  # sdk/raea's leftovers beside their newer copies (the old-code sweep): the hand-written coverage matrix, the copy of --layout feature's output, and the generator's first runs
  'sdk/raea/(docs/bevy-coverage\.md|bench/feature-layout|bench/bevy-plugins/generated) => docs/sdk-coverage.md (tools/sdk-coverage makes it) for what of Bevy the SDK reaches; raea init --layout feature for that layout; sdk/render/src/bevy-own.gen.tsx and sdk/plugins/src for generated wrappers'
  '(BLITZ_E2E|VITE_RAEA_WEB)\b => nothing: the raea app'"'"'s e2e window bundle (its specs went 11-23) and its web build (app.raea.io, 11-08) are gone; the iPad'"'"'s page is VITE_RAEA_DEVICE'
  '(host/(director|directions)\.ts|src/director/|evals/run-brief\.ts|views/Board\.tsx|src/brief/board\.ts|useDirector|BoardItem|DirectionDeal|RAEA_PERCEIVE_BIN) => nothing: the raea app'"'"'s feed Director is gone (cut 12-13: its shaping rounds, storyboards, directions and first version); the feed host'"'"'s model (notes, taste, polish) is apps/app/host/model.ts, and a session'"'"'s own agent makes the work'
  '\b(questionsAt|sampleMutants|compileStorylets|dramaManager|toYarn|fromLines)\b => raea/story holds the systems only; a model call about a story is a zoo prompt function (docs/story.feature ST6)'
  'story\.write\b|storyWrite\b => story.extract reads a draft back (docs/story.md: a script is drafted, not written in story data)'
  'sdk/story/models/ => sdk/story/eval/extract.ts (the story.extract eval)'
  'craft/story/sample\.md => craft/story/write.md'
  '(suggestChannel|scrubOf|scrubFor|useScrub|FeedWaiting|TileBones|MoreReading|shortDay|/host/suggest)\b => nothing: the raea app'"'"'s v2 feed cards (feed/cards.tsx, WatchMedia, their scrub sheets and loading shapes) and the channel-naming route went once the dashboard drew the feed; a render'"'"'s filmstrip is /host/thumbs; sdk/task'"'"'s shortDay had no caller'
)
SKIP=(':!tools/legacy-names.sh' ':!docs/denoise.feature' ':!docs/decisions/one-js-engine.md' ':!docs/system/broken.tsv' ':!docs/system/glossary.tsv' ':!docs/system/baseline.md' ':!docs/system/census.max' ':!tools/dupes.max' ':!docs/goal.feature' ':!docs/layout.feature' ':!docs/manual/whats-new/**' ':!**/CHANGELOG*' ':!target/**'
  # the raea app's window shell: the system web view's own library (Tauri's lock file and its Linux packages), not a JS engine of raea's
  ':!apps/app/src-tauri/Cargo.lock' ':!.github/workflows/shell.yml'
  # the one check's spec, which names what it removed, and the refusals themselves (gone(), regroup())
  ':!docs/check.feature' ':!apps/cli/src/goal.rs'
  # the one move from Org to plan.ts (MK40): sdk/task's, the raea app's, raea cloud's and their tests, and the plan
  # spec's history of it
  # (a pathspec's * crosses folders), and runs an agent recorded before it (test fixtures)
  ':!*from-org.ts' ':!*from-org.test.ts' ':!docs/plan.feature' ':!*host/plan.ts' ':!*host/plan.test.ts'
  ':!*harness/plan.ts' ':!*harness/plans.ts' ':!*cloud/test/plan.test.ts' ':!*scripts/migrate.ts' ':!*test/fixtures/runs-audit/*'
  # the brief from before 11-29 that `raea doctor --fix` is tested on (its `make:` is what the fix renames)
  ':!apps/workspace/src/fixtures/brief-make.ts'
  # the same brief with its goal as an older raea wrote it (the old goal call and its field, which the fix renames too)
  ':!apps/workspace/src/fixtures/brief-make-goal.ts'
  # the steps an older agent ran, as the dashboard's working view reads them back (its verdict was a raea goal seen call)
  ':!apps/dashboard/test/workread.test.ts')
# what an older raea prints, matched to say it's older
OLDER='make status \\?\[DIR'
# the old file the move keeps (host/plan.ts renames a plan.org to .raea/plan.org.was), as skills' generated files.md
# lists what host/plan.ts names
KEPT='plan\.org\.was'
# a removed scenario's history, which says the command it was (notice.feature NT12: --ask went with raea ask, and
# raea scene faults with the scene verbs), and a pull request or commit of the archived skills repository, cited as where a change was made
HISTORY='raea scene faults EDIT\.tsx --composition ID --ask N|raea-skills (PR )?(#[0-9]+|[a-z-]+ [0-9a-f]{7}([^0-9a-z]|$))'
# the alias a raea cloud box keeps for its own `raea words` (sdk/cloud/image/raea.sh, sdk/cloud/server/words.ts), where
# its comments say why
ALIAS='raea transcribe` (is the name agents reach for|and cut on guessed frames)'

fail=0
scan() {
  local dir=$1 sub=${2:-}
  for entry in "${NAMES[@]}"; do
    local re=${entry%% => *} say=${entry#* => }
    # a Mac's git grep -E has no \b (BSD regex, so every entry with one matched nothing there): a boundary is spelled
    # as the characters around it
    [[ $re == *'\b' ]] && re="${re%\\b}([^[:alnum:]_]|\$)"
    re=${re//\\b/(^|[^[:alnum:]_])}
    while IFS= read -r hit; do
      [ -n "$hit" ] || continue
      printf 'FAIL legacy name: %s%s: "%s" is gone; say %s\n' "${dir:+$dir/}" "$(cut -d: -f1,2 <<<"$hit")" "$(grep -oE "$re" <<<"$hit" | head -1)" "$say"
      fail=1
    done < <(git -C "${dir:-.}" grep -n -I -E $sub -e "$re" -- . "${SKIP[@]}" 2>/dev/null | grep -vE "$OLDER|$KEPT|$HISTORY|$ALIAS" || true)
  done
}

# this checkout with what isn't committed yet, then each submodule as a repo of its own
scan "" --untracked
for m in $(git config -f .gitmodules --get-regexp '\.path$' | awk '{print $2}'); do
  [ -e "$m/.git" ] && scan "$m"
done
for d in "$@"; do scan "$d"; done
if [ $fail = 0 ]; then echo "legacy names: none"; fi
exit $fail
