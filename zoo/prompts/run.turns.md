owner: raea cloud (raea-platform apps/site/cloud/src/harness/projects.ts and reopen.ts, at its raea.pin); reader: a project's agent (its first message, an answer at a check, and each message raea cloud sends it mid-run), the team and their agents reading a project's log

## first.title
A project from your team: {{title}}

## first.skill
Do it by your skill

## first.no_instructions
(it has no instructions beyond its brief)

## first.brief
Brief:

## first.expected
Expected output:

## first.checks
Checks{{by}}: {{checks}}

## first.signs_off
({{who}} signs them off)

## expected
The finished work the brief asks for, made and rendered: for a video, the video file itself, not a plan, script or shot list of it.

## last_files
The files from the last stop (the delivery named none):

## starting_over
This project is starting over from its brief: an earlier go at it stopped and couldn't be picked up. Its repo still holds what that go made. What the team said along the way still stands: take it into account from the start.

## earlier.at
- At {{step}} ({{how}}{{by}}){{note}}{{answers}}

## earlier.by
by {{who}}

## earlier.approved
approved

## earlier.changes
changes asked for

## earlier.seen
seen

## earlier.unanswered
not answered

## earlier.pending
- A note that hadn't reached you yet ({{by}}): {{text}}

## decision.approved
Approved{{by}}: {{step}}.{{note}} {{next}}

## decision.last
That was the last check: finish the work and answer with the deliverable.

## decision.no_more
Don't call checkpoint again.

## go_on
Go on.

## decision.changes
Changes wanted at {{step}}{{by}}: {{note}}. Make them, then stop at this check again.

## decision.no_note
(no note)

## wrap_up.lead
You've used all your turns for this run. Don't start anything new

## wrap_up
{{lead}}: call raea's checkpoint tool now, at the next review, with what you've done and found so far (with links to any files), what's left, and anything you need from the team to go on.

## wrap_up_last
{{lead}} and don't call checkpoint: answer now with the deliverable as it stands (links to every file), and say plainly anything that isn't done.

## wrap_note
Out of turns: asked it to stop at its next review with what it has

## carry_on.here
carry on from where you were

## carry_on
Your last reply was cut off before it finished. Carry on from where you were.

## carry_note
The model stopped answering mid-reply: asked it to carry on

## restarted
Its run was cut off when its bot restarted (an update): started again

## resume
Your run was cut off: the computer you work on restarted (an update), and your connection dropped mid-turn. Your project folder and what you pushed to its repo are as you left them; anything you'd started in the background has stopped. Look at where things are (git status, the files you were writing, renders that may be half-made), then {{carry_on}}. Don't start over.

## resumed
Its run was cut off by an update or a restart of its computer: picked up where it was

## time_resume
Your run was stopped at its time limit. Your project folder is as you left it, with every cut you rendered in out/cuts/ and each one's check beside it (.check). Don't plan or start over: fix exactly the ERRORs those checks name, using each fix line, in one pass over every cut, render just those cuts again, then publish and go on to the next step.

## time_resume_note
From the team: {{note}}

## timed_resumed
Its run reached its time limit: carried on where it was, with what it made kept

## note.head
A note from your team while you work ({{by}}):

## note.no_words
(no words: just the files below)

## note.files
Files they added for you:

## note.carry_on
Your last step was stopped so you'd read this now. Take it into account and {{carry_on}}: don't start over, and redo only what the note changes.

## note.next
Stop at your next check as before.

## stopped_by_mistake
Your last step was stopped by mistake, not by your team. Carry on from where you were: your project folder is as you left it.

## died
The agent stopped on an error before it finished: {{error}}

## out_of_turns
It ran out of turns before finishing.

## reopen.stop
Edits made: check them

## reopen.team
The team

## reopen.input
{{who}} reopened "{{title}}" for edits:
{{note}}

What was delivered:
{{was}}{{files}}

What it was given:
{{input}}

## reopen.files
The delivered files are in media/: {{files}}. Edit those; never look for them in other folders.
