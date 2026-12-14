owner: raea cloud (raea-platform apps/site/cloud/src/harness/step-checks.ts and step-try.ts, at its raea.pin); reader: a project's agent sent back from a stop or a delivery, the check model asked a step's check, the project's log, and an agent or the workflow editor trying a step's checks (POST /v1/steps/try)

## state.made
What the agent says it made:
{{summary}}

## state.files
Files:
{{files}}

## state.no_files
No files were shown.

## unanswered
clef didn't answer

## no_check_model
no check model here to ask

## uncalibrated
clef: {{percent}}% it's kept, not counted (uncalibrated)

## holds_only
{{said}}; this stop holds only what follows.

## passed
Checks passed at {{name}}: {{checks}}

## not_checked
not checked: {{checks}}

## left_as_notes
left as notes: {{checks}}

## no_time
not fixed: the run had no time left for a fix pass (it has {{run}} min, its workflow's method.minutes.run, and stopped {{ran}} min in; a fix pass and its publish take about {{pass}} min), so these stand as they are: {{checks}}. Approve and the delivery run fixes them first, or give the workflow more time

## failed
Checks failed at {{name}}: {{checks}}

## told_once
told to the agent once, as advice

## sent_back
sent back to fix

## send_back
raea checked what you made, and these didn't pass:
{{checks}}
They're advice, said once: fix in one pass the ones that hurt the cut (a word cut off, text over a face, a line the brief needs), re-render only the cuts you change, leave the rest and say in a line why

## send_back.errors
These raea check ERRORs in your cuts didn't pass:
{{checks}}
They are faults, not advice: fix them all in one pass and render just those cuts again. None is a person's to settle, and until they pass the stop calls the run failed (send-back {{try}}, repeated while the run has time)

## send_back.deliver
, then answer with the deliverable.

## send_back.checkpoint
, then call raea's checkpoint tool again.

## send_back.theirs
These wait for a person, who sees them at the stop; leave them as they are:
{{checks}}

## stops
it stops for you

## stops.after
still failing after {{tries}} tries, so it stops for you

## not_delivered
Not delivered: {{cuts}}. The links here are drafts that still have these ERRORs: don't send them on as finished cuts.

## not_ready
Not ready for sign-off: the run failed at this stop, {{why}}, with {{cuts}}. The links are drafts that still have these ERRORs: send it back with a note, or give the workflow more time.

## not_ready.no_time
with no time left for another fix pass (it has {{run}} min, its workflow's method.minutes.run, and stopped {{ran}} min in; a pass and its publish take about {{pass}} min)

## not_ready.tries
still failing after {{tries}} send-backs

## overlap_ask
[TO CONFIRM] {{finding}}. Two voices overlap there with no clean place to cut, which only you can choose: keep it as it plays, or have that line taken out? Default if approved without answers: that line taken out

## check_failed
Check failed: {{checks}}.

## by_cut
{{cuts}} with ERRORs: {{files}}

## by_cut.no_file
{{file}} has no file

## by_cut.failing
failing: {{checks}}

## try.checks
checks is a list of lines, like ["9:16", "under 30 s"]

## try.no_checks
give it at least one check to try

## try.too_many_checks
try at most {{most}} checks at a time

## try.too_long
a check is at most {{most}} characters

## try.links
links is a list of files: links or library item ids

## try.no_links
give it a file to check: a link or a library item

## try.too_many_links
try checks on at most {{most}} files at a time

## try.not_a_link
{{link}} is neither a link nor a library item

## try.a_day
checks can be tried {{most}} times a day in a workspace, and this one has tried them {{used}} times today: try again tomorrow

## try.no_file
the library item {{id}} has no file or link to check
