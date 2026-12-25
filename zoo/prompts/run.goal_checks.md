owner: raea cloud (raea-platform apps/site/cloud/src/harness/goal-checks.ts, which maps raea check's report at a stop or a delivery to the step's checks, at its raea.pin); reader: a project's agent sent back from a stop or a delivery, the person at the stop, and the project's log

## step
Brief rules

## step.kept
Brief rules kept

## rules
The brief written as rules in brief.ts (its goal)

## all
Every rule in brief.ts passes (raea check)

## clean_words
No clip cuts a word (raea check TAKE IN-OUT says CLEAN)

## kept
No rule in brief.ts lowered since the last stop without a person accepting it

## kept.lowered
brief.ts changed since the last stop: {{lowered}}. Approve to accept it, or send it back

## kept.sizes
sizes: {{sizes}} taken out

## everything
Makes everything the brief asks for

## everything.short
This review includes {{have}} of the brief's {{asks}} cuts{{answered}}. Only a person can accept fewer cuts. Approve to accept {{have}} or request edits to keep all {{asks}}.

## report
raea check {{result}}: {{errors}}{{by_check}}, {{warnings}}, {{checks}} checks over {{files}} files

## goals.one
a {{kind}} goal

## goals.workflow
a workflow of {{n}}: {{names}}

## no_check_verb
the raea here has no `raea check`: put a newer one on its server

## not_run
raea check couldn't run in the folder{{raea}}

## no_goal
no goal in brief.ts: write the brief as rules (`goal: cut({...})`, `goal: playable({...})` or `goal: rules({...})` from raea/brief, each rule quoting the brief) before going on

## unquoted
rules that don't quote the brief: {{rules}}

## cut_errors
Every cut passes raea check (no ERROR in out/cuts)

## cut_errors.send
{{n}} raea check ERRORs in the cuts ({{by_check}}): each says its fix. Fix every one before the stop and render just those cuts again. Each is a fault in the edit (a fragment, a line cut short or opened on its tail, a cut inside a word, an air gap, a caption over a face, a filler), never a person's to settle: while one is left, this stop reports the run as failed. Where two voices overlap, take a line that plays whole; only an overlap raea check finds no clean place in ("two voices overlap") goes to the person, as a question the stop asks for you

## forged
No answer in brief.ts is written in a person's name that no person gave

## forged.why
brief.ts answers {{items}} in a person's name, and no person has answered a stop of this project yet: an agent never writes a person's answer. Take each answer and its `by` out, and ask it at the stop as a [TO CONFIRM] line with the default you'd take; once a person replies, write their words and who gave them

## cut_words
{{clips}} a word or a line short: before the stop, make each with {{take}} (take() is footage/takes.ts's, and the finding's points can go straight in{{points}}), and render just those cuts again

## at_stop
{{goals}}, {{checks}} checks; {{left}}

## at_stop.left
{{n}} still to pass before delivery

## at_stop.all_passing
all passing

## at_stop.failed
raea check failed; {{line}}

## passed
raea check: passed, {{checks}} checks over {{files}} files{{waiting}}

## passed.waiting
{{n}} waiting: {{checks}}

## failed
raea check: failed

## broke
{{check}} broke: {{says}}

## self_review
review/self-review.md reviews every cut: its frames looked at, its joins heard, held to the craft bar

## self_review.missing
isn't there

## self_review.short
review/self-review.md {{what}}: before the stop, write it with a section a cut, headed by its id (## ID), each with a line `- frames:` (what its contact sheet showed, `raea media sheet`), `- joins:` (what its words and their times said at each join and pause, `raea words`) and `- bar:` (where it meets the craft bar and where it still falls short)

## self_review.unnamed
doesn't review {{cuts}}

## self_review.unsaid
says nothing of {{parts}} for {{cut}}
