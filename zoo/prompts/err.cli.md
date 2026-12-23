owner: apps/cli (raea's verbs: their TypeScript in src/*.ts, on raea's V8, and the Rust crate); reader: an agent running raea, when a verb refuses what it was given or fails

## app.app_didnt_answer
the raea app at {{at}} didn't answer: {{said}}

## app.question_needs_app_isnt
a question needs the raea app, and it isn't on {{computer}} (raea.io)

## app.app_didnt_start_no
the raea app didn't start (no ~/.raea/app-host.json after a minute); open {{app}} and show it again

## app.app_isnt_running_here
the raea app isn't running here: open it, then mark the comments again

## app.libraries_live_app_open_set
libraries live in the raea app: open it on {{computer}} (or set RAEA_FEED_HOST to its address)

## bug.report_needs_line_saying_what
a report needs a line saying what's wrong and --text saying what you did, what you expected and what happened.
{{usage}}

## bug.s_server_didnt_take
raea's server didn't take it{{status}}: {{said}}. github.com/shinyobjectz/raea/issues takes it too.

## clothes.garment_name_letters_digits
{{name}}: a garment's name is letters, digits, - and _ (it names its file)

## clothes.set_setting_path_value_sleeve
--set {{x}}: a setting is PATH=VALUE, sleeve.length=0.3 (raea make clothes settings lists them)

## clothes.colour_colour_rrggbb
--colour {{colour}}: a colour is #RRGGBB

## clothes.say_what_make_from_plain
say what {{name}} is, or make it from the plain base: --plain, --set PATH=VALUE,...
{{clothes_usage}}

## clothes.make_clothes_settings_takes_nothing
raea make clothes settings takes nothing after it
{{clothes_usage}}

## clothes.parts_no_part_parts_are
--parts: no part {{part}}; the parts are {{parts}}

## clothes.parts_share_how_far_along
--parts {{p}}: a share is how far along the limb, above 0 and at most 1

## clothes.stand_takes_how_far_cloth
--stand takes how far the cloth stands off the skin, in millimetres (above 0, at most 80)

## clothes.over_name_garment_already_made
--over {{over}}: name a garment already made (raea make clothes lists them)

## clothes.sole_sole_colour_panels_are
--sole, --sole-colour and --panels are a hard piece's: add --hard

## clothes.sole_takes_sole_thickness
--sole takes the sole's thickness in millimetres (0 to 60)

## clothes.colour_rrggbb
{{c}}: a colour is #RRGGBB

## grade.no_collar_ring_colours_no
{{head}}: no collar ring with its colours and no neck colour: the head was not joined to a body's collar

## grade.no_mesh_material_named_skin
{{glb}}: no mesh with a material named "skin" to grade

## index.needs_host_native_src
raea {{op}} needs a host (the native raea's src/native.ts); this shell has none

## index.engine_native_shell_has
raea {{verb}} is the engine's (the native raea), and this shell has none

## library.which_library
which library?
{{usage}}

## library.no_library_there_are
no library "{{key}}"; there are: {{there}}

## library.library_new_name_cloud
raea library new NAME [--cloud]

## library.library_add_library_path
raea library add LIBRARY PATH

## library.library_search_words
raea library search "WORDS"

## library.library_tag_sha256_tag_tag
raea library tag SHA256 TAG[,TAG...]

## native.failed
raea {{command}}: {{said}}

## native.no_take_under_media_footage
no take "{{name}}" under media/ or footage/ ({{takes}})

## native.cutting_words_needs_transcript_transcribes
cutting {{take}} by its words needs its transcript, and raea transcribes only on a Mac so far: give it one as {{words_file}} ([{ "text", "start_ms", "end_ms" }], beside it), or cut it by time: --at A-B

## native.no_sound_transcribe
no sound to transcribe in {{take}}: {{said}}

## native.transcribing_needs_parakeet_mlx_tools
transcribing {{take}} needs parakeet-mlx (tools/ensure.sh installs it: {{said}}), or cut it by time: --at A-B

## native.cut_needs_lines_what
cut needs lines ("what's said") or spans (--at A-B, in the take's seconds)

## cutplan.no_audio
Cannot verify {{line}}. Restore the source audio and check this clip before cutting.

## cutplan.no_span
No safe edit for {{line}}. Take a wider response or another line.

## cutplan.unverified
Cannot verify {{file}} at {{seconds}} s. {{reason}}

## native.span_outside
the span {{s}}-{{e}} is outside {{file}} ({{seconds}} s)

## native.cutaway_laid_over_cut
a cutaway is laid over the cut's clips: cut a line first, then the cutaway with --append

## native.cutaway_runs_over_last
the cutaway runs {{over}} s over the last clip's end, and it's {{seconds}} s long: give it less, or --j to put some over the next line

## native.finding_face_needs_perceive_beside
finding the face needs raea-perceive (beside raea; RAEA_PERCEIVE names another): {{said}}

## native.fetch_failed
{{url}}: {{status}} {{body}}

## native.brand_give_brand_website
raea brand: give the brand's website (its domain or URL, e.g. {{guess}}.com); raea reads the site itself

## native.brand_gave_no_colours_faces
raea brand: {{url}} gave no colours or faces to a plain fetch ({{thin}}). BRAND.md says what to do: open the site in your browser tool, read the live page's computed styles, and write brand/brand.css and brand/brand.json yourself

## native.step_isnt_native_yet
raea: this step ({{op}}) isn't in the native raea yet

## native.playable_refused
raea playable refused {{file}}: {{said}}

## native.playable_made_no_preview_page
raea playable made no preview page for {{file}}

## pace.line_empty
line {{line}} is empty

## pace.line_isnt_transcript_word
line {{n}} isn't in the transcript word for word: "{{line}}"; it says near there: {{near}}

## pace.not_wav_file
not a WAV file

## pace.not_mono_16_bit_pcm
not mono 16-bit PCM

## pace.wav_no_data
a WAV with no data

## sewn.couldnt_fetch_garmentcode_sewing
couldn't fetch GarmentCode (the sewing patterns): {{said}}

## sewn.garmentcode_has_no_commit_nothing
GarmentCode has no commit {{garmentcode}}; nothing was kept

## sewn.sewing_needs_uv_make_python
sewing needs uv to make its Python environment (https://docs.astral.sh/uv: brew install uv), or GARMENT_PY naming one that has integrations/character/tools/garments/README.md's packages

## sewn.couldnt_make_sewing_environment
couldn't make the sewing environment: {{said}}

## sewn.couldnt_install_sewing_environment
couldn't install the sewing environment's packages: {{said}}

## sewn.couldnt_measure_soma
couldn't measure SOMA's body for the drape: {{said}}

## sewn.no_words_model_here_yet
no words model here yet ({{model}}): make it from the plain base, raea make clothes make {{name}} --plain --set PATH=VALUE,... (raea make clothes settings lists the settings)

## sewn.wasnt_sewn
{{name}} wasn't sewn: {{why}}

## sewn.couldnt_leave_out_skin
couldn't leave out the skin under the sewn garments: {{said}}

## show.no_here
no {{unknown}} here
{{show_usage}}

## show.group_title_then_what_after
--group "{{group}}" is a title, then what it is after a colon: --group "Night: practicals only"
{{show_usage}}

## show.group_has_no_files_put
the group "{{title}}" has no files: put its files after its --group
{{show_usage}}

## show.choose_group_dont_mix
--choose and --group don't mix: each option is its own group
{{show_usage}}

## show.choose_gives_2_6_options
--choose gives 2 to 6 options, each with its files
{{show_usage}}

## show.choose_every_file_goes_after
with --choose, every file goes after the option it's in
{{show_usage}}

## show.choose_own_question_no_question
--choose is its own question: no --question or --fyi with it
{{show_usage}}

## show.recommend_n_names_one_choose
--recommend N names one of the --choose options, from 1{{to}}
{{show_usage}}

## show.despite_takes_check_why_goes
--despite takes the check and why it goes anyway: --despite type-small "a sign seen in passing"
{{show_usage}}

## show.label_place_then_tag_label
--label "{{v}}" is a place, then its tag: --label "0,0,.5,1 v1, hook first"
{{show_usage}}

## show.detail_goes_after_label_whose
--detail goes after the --label whose paragraph it is
{{show_usage}}

## show.one_detail_label
one --detail for the label "{{text}}"
{{show_usage}}

## show.preview_goes_after_question_choice
--preview goes after the --question or the --choice it shows
{{show_usage}}

## show.choice_goes_after_question
a --choice goes after its --question
{{show_usage}}

## show.labels_go_files_you_show
labels go on the files you show: raea show FILE --label "PLACE TAG"
{{show_usage}}

## show.label_labels_not_both
--label or --labels, not both
{{show_usage}}

## show.several_questions_previews_each_file
with several questions or previews, each file is a --preview of the question or choice it shows
{{show_usage}}

## show.fyi_shows_files_only_looked
--fyi shows files only to be looked at: a question, or marking comments, is answered
{{show_usage}}

## show.labels_isnt_json
--labels {{name}} isn't JSON: {{said}}

## show.labels_list_labels_labels_each
--labels {{name}} is a list of labels, or { "labels": [...] }, each { text, detail?, box? | point? | part?, frame?, t?, to? }

## show.status_states_sign_go_working
--status, --states and --sign go with --working: raea show --on ITEM --working ID --status S
{{show_usage}}

## show.sign_n_shows_one_comment
--sign N shows one comment's clip: raea show --on ITEM --working ID --sign N --clip FILE --render HASH
{{show_usage}}

## show.clip_render_go_sign_n
--clip and --render go with --sign N, the ask the clip is for
{{show_usage}}

## show.states_says_one_state_each
--states says one state for each --ask: {{asks}} asks, {{states}} states
{{show_usage}}

## show.which_item_comments_are_item
which item the comments are on: --on ITEM
{{show_usage}}

## show.working_marks_comments_without_showing
--working marks comments without showing anything: raea show --on ITEM --working ID
{{show_usage}}

## show.done_files_settles_comments_item
--done with files settles comments on the item they replace: add --replaces ITEM
{{show_usage}}

## show.labels_labels_werent_read
--labels {{labels_file}}: its labels weren't read (raea's own handler reads the file)

## show.playable_shows_one_game
--playable shows one game's .tsx as its playable: raea show GAME.tsx --playable
{{show_usage}}

## wardrobe.integrations_character_tools_clothes_failed
integrations/character/tools/clothes/{{file}} failed in Blender:
{{said}}

## wardrobe.couldnt_fetch_soma
couldn't fetch SOMA's body from {{url}}: {{said}}

## wardrobe.soma_x_came_back
SOMA-X's {{file}} came back changed (SHA-256 {{got}}, not {{sha}}); nothing was kept

## wardrobe.no_garment_assets_clothes_json
no garment {{over}} (assets/clothes/{{over}}.json): raea make clothes lists the ones made

## wardrobe.garment_cant_laid_over
a garment can't be laid over itself

## wardrobe.no_garment_was_written
no garment was written

## wardrobe.no_garment_make_clothes_lists
no garment {{garment}}: raea make clothes lists the ones made

## wardrobe.put_garments_innermost_first_their
put the garments innermost first (their layers are {{layers}})

## wardrobe.not_body_folder_no_body
{{body}}: not a body folder (no body.glb)

## wardrobe.not_head_folder_no_head
{{head}}: not a head folder (no head.json)

## wardrobe.make_clothes_no_step
raea make clothes: no step {{step}}

## pace.no_match_first_word
(no match for its first word)

## library.none_yet
none yet (raea library new NAME)

## show.option_has_no_files
the option "{{label}}" has no files: put its files after its --choose
{{show_usage}}

## show.option_needs_name
the option "{{label}}" needs a name
{{show_usage}}

## show.one_preview_choice
one --preview for the choice "{{label}}"
{{show_usage}}

## show.one_preview_question
one --preview for "{{ask}}"
{{show_usage}}

## no_tool_beside
no {{tool}} beside {{bin}} (a release keeps it in share/raea/{{folder}})

## app.older
the raea app running here is older than this raea: quit it and open it again to update, then run the command again

## traces.no_session
no such session (raea traces lists them)

## goal.tasks_or_next
raea goal tasks|next (raea check checks the work)
       {{usage}}

## bundle.form
raea bundle SCRIPT.ts -o OUT.js

## test.failed
{{files}} test file(s): some failed

## run.exit
{{script}} ended with exit {{code}}

## render.bundle_out
-o OUT.mp4|OUT.png|DIR

## render.frame_number
--frame takes a frame number

## missing
no {{what}} at {{path}}: {{reinstall}}

## reinstall
reinstall raea (curl -fsSL https://raea.io/install | sh)

## skill.no_skills
no skills under {{path}}: {{reinstall}}, or in a checkout, git submodule update --init skills

## moved_to_make
raea {{tool}} is now raea make {{tool}}: the asset tools are under make, the loop under goal (raea help)

## guide.no_worked_file
no worked file named {{name}} in {{dir}}: checks/NAME.ts, or match-cuts/chain.ts, plan.ts, thirds.ts and board.tsx

## guide.no_guide
no guide named {{name}}: router, craft, {{modes}}, {{verbs}}, motion, {{names}}, bevy, {{bevy}}

## context.usage
usage: raea context PROJECT (a folder with brief.ts, or a brief.ts file)

## context.no_brief
no brief at {{path}}: a project starts as brief.ts (`export default brief({ title: ... })` from "raea/brief")

## skill.reference_takes
--reference takes cli, feed, files or sdk

## skill.no_skill
no skill {{name}}

## skill.not_installed
no skill {{name}}{{why}}: {{installed}}

## skill.bevy_moved
(raea-bevy is the raea skill's 3D guide now: 3d.md beside its SKILL.md)

## skill.no_reference
no reference {{reference}} in {{name}}: cli, feed, files or sdk

## skill.which_agent
which agent: --agent claude|codex|kimi|gemini|grokbot

## skill.pin_takes
--pin takes a move: quieter, bolder, layout, adapt...

## sound.audio_wav
--audio {{audio}}: the sound is written as a .wav (OUT.wav)

## sound.form
raea render EDIT.tsx -o OUT.wav

## sound.no_folder
the edit has no folder

## sound.no_sound
{{edit}} makes no sound: no <Audio>, no <Video> with sound and no Tone in any frame

## sound.couldnt_make
{{flag}} {{file}}: couldn't make {{dir}}: {{error}}

## spec.cant_check
raea spec can't check a {{kind}}: brief, script, taste or parts
{{usage}}

## refused.unchanged
The file is unchanged since raea last refused it ({{error}}).

## refused.removed_after
removed after line {{line}}

## refused.changed
Since raea last refused this file ({{error}}), these lines changed: {{lines}}.

## refused.away
That error was at line {{line}} (before your change); {{lines}} away from it. If this error is in a change the last one didn't ask for, put those lines back as they were.

## fix.no_library
raea fix: the library isn't installed here: {{reinstall}}
