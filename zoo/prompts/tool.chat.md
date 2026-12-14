owner: raea cloud (raea-platform apps/site/cloud/src/harness/chats.ts, at its raea.pin); reader: a workspace chat's agent (its cloud and watch_project tools)

## cloud
Call raea cloud's API for this workspace, as {{who}} ({{may}}). A change they aren't allowed answers 403: say so plainly instead of working around it.

{{routes}}

## cloud.you
the person you're talking to

## cloud.admin
a workspace admin: may change anything in the workspace

## cloud.member
a member: may read and run work, not change settings or people

## cloud.path
starting /v1/, with its query: /v1/triggers, /v1/search?q=summer

## cloud.body
the JSON body of a POST, PUT or PATCH (SKILL.md: a string)

## cloud.if_match
an ETag a PUT needs (an agent's plan)

## cloud.refused
only /v1/ routes of this workspace's own (not chats, workspaces or admin)

## watch_project
Wait for a project to need something: answers as soon as it stops working (it waits for a person at a stop, it's done, or it failed), or after a minute and a half if it's still working. Use it instead of sleeping and reading the project yourself. When it answers "still working", call it again straight away, without saying anything first: words with no tool call end your turn.

## watch_project.id
the project's id, as /v1/projects lists it

## watch_project.refused
a project's id, like t-3abc

## watch_project.working
still working: call watch_project again now, and say nothing until it stops

## watch_project.waits
it stopped and waits for a person: read the project (cloud GET /v1/projects/{{id}}) for what it asks, and decide it if you were asked to (POST /v1/projects/{{id}}/decide)

## watch_project.ended
it ended: {{status}}
