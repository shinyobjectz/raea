owner: raea cloud (raea-platform apps/site/cloud/src/harness/account.ts, at its raea.pin); reader: an agent calling raea cloud's API (its MCP tools, the CLI, its own HTTP calls): what a call it made refuses or fails with

## sign_in
sign in to raea cloud first

## agent_mcp_only
only an agent signed in over the workspace's MCP server is kept here

## no_site
{{client}} has no site in its kit: add it (kit.site), and its accounts are read off it

## social_unset
social lookups aren't set up on this server

## no_route
no route {{method}} {{path}}

## make_agent
make an agent first

## agent_no_questions
an agent asks no questions: a workflow does (PATCH /v1/triggers/:id {input})

## plan_changed
the plan changed since you read it: read it again and make your change on that

## plan_size
a plan is at most 2 MB

## draft.describe
say what it should do

## draft.no_model
no model to draft with here

## draft.not_json
the draft didn't come back as JSON

## bot.project_open
this bot has a project open: stop it or let it finish first

## bot.primary
this is the Primary agent's first bot, the one /v1/responses answers with: it can't be deleted

## response_agent_strings
response and agent are strings

## credential_strings
key, was and credential are strings

## no_skill_of
{{agent}} has no skill {{skill}}

## not_in_libraries
{{item}} isn't in your libraries

## look_only
Look only: nothing from these libraries goes into the work

## not_fetchable
its original can't be fetched: {{why}}

## no_route_path
no route {{path}}

## no_agent_here
there's no agent {{agent}} here

## not_started
it hasn't started on a computer yet

## not_found
no {{what}} {{id}}

## skill_not_given
{{agent}} hasn't been given the skill {{skill}}: add it to its skills first

## client.agent_only
{{agent}} works for {{client}} only

## client.skill_of
{{skill}} is {{client}}'s skill

## no_coder
no Claude, Gemini or Codex is connected: connect one in Settings › Models

## needed
{{names}} {{be}} needed

## board.no_workflow
{{board}} has no workflow: give it one, or name a workflow

## project.workflow
a project starts on a workflow: name its workflow (a trigger's id) or a board that has one

## paused
{{name}} is paused

## values_object
values is an object: the workflow's questions by key

## input_text
input is text

## ids_list
ids is the list of projects to clear (1 to 1000)

## password_length
a password is 4 to 200 characters

## expires_at
expires_at is a time still to come (ISO 8601), or null

## show_work
show_work is true (the link shows the work while it happens) or false

## artifacts_unbound
Cloudflare Artifacts isn't bound here (ARTIFACTS)

## project.no_repo
this project has no repo yet: it gets one when it starts

## project.changeable
a project's title, assignee, loop and cleared can be changed; its brief can't

## cleared_boolean
cleared is true (off the board) or false (back on it)

## project.title
a project's title says what it is

## project.working
this project is working: stop it first

## project.publish_delivered
only a delivered project can be published

## project.publishes_nothing
this project publishes nothing yet: publish it from its card, or add Publish under its workflow's Delivered

## project.published
it's already published: move or cancel the post instead

## publish_unset
Publishing isn't set up here: sign in to raea and connect an account (Connections)

## stop.no_choice
this stop doesn't ask for a choice

## stop.choice
choice is the index of one of its {{options}} options

## stop.approve
approve is true or false

## stop.accept
only a project that needs info can be accepted as is

## note.text
text is the note (or send files)

## note.on_its_way
a note is on its way to it already: try again in a moment

## run_not_of_project
{{run}} isn't one of this project's runs

## no_trace
no trace kept for {{run}} (runs before 11-25 weren't traced)

## project.start_again
only a failed or stopped project can be started again

## project.fork_working
this project is still working: fork it once it stops

## no_agent
no agent {{agent}}

## tag.to
to: one to 10 {email, name}

## tag.text
text: what they were tagged in

## project.reopen_delivered
only a delivered project can be reopened

## client.other_agent
{{agent}} works for another client

## project.settle_delivered
only a delivered project is settled again

## project.no_run
this project has no run to read again

## project.ended
this project has already ended

## client.other_only
{{agent}} works for another client only

## client.other_item
{{item}} is another client's

## link_delivered
{{item}} is a link: only a file is delivered

## not_shown_outside
{{title}} wasn't shown from outside

## link_shown
{{item}} is a link: only a file is shown

## note.no_model
No model is set up to route a note here

## note.project_gone
its project {{project}} is gone

## not_waiting
{{title}} isn't waiting for anyone

## replay.never_delivers
a replay stops here and never delivers: make its draft live from the note on its workflow's page

## revise.describe
say what to change

## bot_gone
the bot that worked on this project is gone

## publish_connect
Connect your raea.io account to publish (Share, Connect raea.io)

## upkeep.no_agent
there's no agent to run this graph's upkeep

## brand.no_profile
Claude gave no profile

## states_map
states maps {{states}} to the {{app}} status each moves the item to

## status_semicolon
a status can't hold ";"

## ideate_off
{{name}} doesn't have Ideate on

## connect.no_client
There's no client on this session: the connection would be the workspace's. Ask whether that's what they want.

## connect.no_app
No app called {{app}} can be connected.

## connect.connected
{{name}} is connected now: it needed no sign-in.

## ids_of
{{param}} is a list of ids

## ids_most
at most 50 {{param}}

## trigger.kind
kind is {{kinds}}

## schedule.at
schedule.at is a time (ISO 8601, UTC)

## schedule.repeat
schedule.repeat is Org's: +1d, +1w, +1m

## schedule.time
a schedule needs a time

## schedule.given
say what each scheduled project is given

## trigger.reply_board
only a board trigger can reply on its item

## trigger.at_once
at_once is how many of its projects work at once, 1 to 50, or null for no limit

## note.text_words
text is the note, a few words at least

## note.replay_run
a replay's run is looked at, not noted on: note the run it replays

## function_kind
kind is register or function

## replay.no_stop
{{workflow}} has no person stop for a replay to stop at

## replay.no_brief
{{workflow}} has no saved brief to replay

## replay.first
replay its draft first: it goes live once a replay has reached its stop

## no_version
{{id}} has no version {{version}}

## webhook.none
no such webhook

## webhook.workspace_paused
this workspace is paused

## webhook.paused
this webhook is paused

## webhook.daily_cap
at most {{cap}} a day

## webhook.empty
the body is empty

## form_file_size
a file is at most {{mb}} MB: send a link to a bigger one

## webhook.not_object
the body must be a JSON object

## not_served
{{method}} isn't served on {{path}}
