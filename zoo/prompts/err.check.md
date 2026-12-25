owner: sdk/check (raea check's runner, on raea's V8 or under node in an agent VM) and engine/runtime/check (its Rust sources); reader: an agent running raea check, when it refuses what it was given or can't run

## check.found_outside_system
found() is for a check's system: raea check runs it on each frame

## check.not_a_check
check {{n}}: its file's default export isn't a check({ id, text }, system)

## media.ffmpeg_failed
ffmpeg {{args}}...: {{said}}

## media.farm_failed
the farm's {{route}}: {{why}}

## media.ffmpeg_couldnt_decode
ffmpeg couldn't decode {{file}}: {{said}}

## mesh.only_needs_model
--only {{only}} asks for the mesh source, which runs on a model (MODEL.glb): name one

## run.no_goal_named
no goal is named {{goal}}: {{goals}}

## source.no_report
raea check-source {{id}} wrote no report (exit {{exit}}): {{said}}

## source.no_answer
raea check-source {{id}} gave no answer in 10 minutes

## tasks.brief_doesnt_run
brief.ts doesn't run, so nothing was written: {{problem}}

## world.only_said
--only {{only}}: {{says}}

## world.verdict_without_scene_rule
a verdict (--real, --fine) is on a scene.faults or scene.motion finding, and --only {{only}} runs no scene rule

## world.no_3d
{{t}} has no 3D, so {{why}} has nothing to check

## world.only_needs_composition
{{why}} asks for the scene source, which runs on a composition (EDIT.tsx): name one

## run.brief_has_none
the brief has none

## cause.frames_short
its render gave {{got}} of {{wanted}} frames {{said}}

## cause.draws_smaller
it draws {{drawn}}, smaller than the export's {{export}}

## read.picture
ffmpeg couldn't read the picture of {{video}}: {{said}}

## read.sound
ffmpeg couldn't read the sound of {{video}}: {{said}}

## flashing.no_timestamp
{{video}}: flashing can't be screened, frame {{frame}} has no timestamp of its own

## flashing.decoded
{{video}}: flashing can't be screened, FFmpeg decoded {{frames}} frames ({{first}})

## flashing.none_decoded
{{video}}: flashing can't be screened, no frame decoded

## floor.no_file
no file at {{video}}
{{usage}}

## picture.no_frame_rate
the video doesn't say its frame rate

## read.no_video_stream
no video stream

## read.needs_named_pipes
one read needs named pipes

## record.no_root
{{report}}: no root, so not a raea check report

## record.since_unknown
--since {{entry}}: no earlier raea check of what this one checks has an entry in the project's record that starts with it

## text.not_words
{{path}}: expected an array of words ({text, start} in seconds or {text, from} in frames)
