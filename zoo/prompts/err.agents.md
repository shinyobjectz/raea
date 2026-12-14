owner: raea cloud (raea-platform apps/site/cloud/src/harness/agents.ts, apps/site/cloud/src/harness/reviews.ts, apps/site/cloud/src/index.ts, at its raea.pin); reader: an agent calling raea cloud (its API, MCP tools or CLI) or a run in it: what a call or step it made refuses or fails with

## primary_agent_deleted_make
the Primary agent can't be deleted: make another one the Primary first

## agent_keep_own_rules
an agent doesn't keep its own rules: add them for all work or for a client (POST /v1/rules), or put them in its instructions

## primary_true_false
primary is true or false

## theres_always_primary_agent
there's always a Primary agent: make another one the Primary instead

## instances_whole_number_null
instances is a whole number from 1 to {{max_instances}}, or null for no limit

## use_internal_teams_own
use is internal (the team's own work) or external (sold, or working for people outside the account)

## model_one_model_connected
model is one of {{model_names}}, or a model a connected sign-in offers (gemini-4-carbon-high, claude-opus)

## engine_one_null_follow
engine is one of {{engines}}, or null to follow the model

## job_most_characters
a job is at most {{max_job}} characters

## job_text
job is text

## look_seed_text_up
look.seed is text, up to 64 characters

## look_style_one
look.style is one of {{avatar_styles}}

## look_face_one
look.face is one of {{faces}}

## look_gear_one
look.gear is one of {{gear}}

## look_finish_one
look.finish is one of {{finishes}}

## name_most_characters
a name is at most {{max_name}} characters

## agent_needs_name
an agent needs a name

## budget_usd_dollars_period
budget is {usd: dollars, period: {{period_words}}}, or null

## tools_list
tools is a list of {{tools}}

## review_list
review is a list of {{reviews}}

## picks_id_market_id
a pick's id is a market id (gen:… or data:…)

## picks_list_up_tools
picks is a list of up to {{max_picks}} tools from the market

## say_which_frame_io
say which Frame.io project the stop goes to

## stop_sent_slack_needs
a stop sent on Slack needs a channel (#reviews) or a person's Slack id

## emailed_stop_needs_email
an emailed stop needs an email address

## stop_sent
a stop is sent by {{send_via}}

## sends_stops_are
sends' stops are {{reviews}}

## stage_has_most_requirements
a stage has at most 8 requirements of 120 characters

## rounds_whole_number_null
rounds is a whole number from 1 to 20, or null for no limit

## approvals_whole_number
approvals is a whole number from 1 to 10

## spend_signed_off_person
Spend is signed off by a person, never an agent

## stage_signed_off_assignee
a stage is signed off by its assignee, anyone with the link, an email, {{forms}}

## who_forms
agent:<id> or mcp:<name>:<email>

## rules_stops_are
rules' stops are {{reviews}}

## stages_colour
a stage's colour is {{stage_colors}}

## stage_needs_name
a stage needs a name

## stages_are
stages are {{reviews}}

## access
access.{{k}} is {{levels}}

## access_has_no_library
access has no "{{k}}": it's library, research, web, social or effects

## access_library_research_web
access is { library, research, web, social, effects }

## maps_stop
{{field}} maps a stop (plan, spend, first_cut, deliver) to {{what}}

## maps_stop.stages
its name and colour

## maps_stop.rules
{who, approvals, rounds, needs}

## maps_stop.sends
where it goes
