owner: raea cloud (raea-platform apps/site/api/src/clef.ts, at its raea.pin); reader: an agent calling raea-api (raea.io's API: the raea app, its CLI and their agents call it): what a call it made refuses or fails with

## images_videos_sounds_look
images, videos or sounds to look at or listen to

## error
1 to {{most}} {{what}}

## criteria
{{id}}: 2 to 16 criteria

## scores_criteria_are_levels
{{id}}: a score's criteria are 2 to 10 levels, a list of words

## yes_no_questions_criteria
{{id}}: a yes or no question's criteria say what true and false mean

## instructions_say_what_answer
{{id}}: instructions say what to answer

## type_noul_choice_score
{{id}}: type is noul, choice or score

## questions_id_letters_digits
a question's id is letters, digits, _ . or -: {{id}}

## questions
1 to 64 questions

## state_questions_images_videos
{state?, questions, images? | videos? | audio?}

## raea_api_cut_videos
this raea-api doesn't cut videos (no Media Transformations binding): send the clips instead

## cutter_answered
the cutter answered {{status}}

## windows_clip_over_mb
the window's clip is over {{media_max_mb}} MB: send its clips instead

## window_came_back_empty
the window came back empty

## video_here_post_v1
that video isn't here: POST /v1/clef/media first

## video_asked_about_reference
a video asked about by reference is at most {{cut_input_max}} bytes: send its clips instead

## sha256_size_videos_sha
{sha256, size}: the video's SHA-256 (lowercase hex) and its bytes

## sound_true_false
sound is true or false

## window_more_than_most
a window is more than 0 and at most {{window_max_s}} s

## seconds_more
{{what}} is seconds, 0 or more

## source_sha256_sound_videos
source is {sha256, from?, to?, sound?}: a video's SHA-256 (lowercase hex) and seconds

## source_images_videos_sounds
a source, or images, videos and sounds: not both
