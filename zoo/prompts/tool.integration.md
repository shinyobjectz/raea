owner: raea cloud (raea-platform apps/site/cloud/src/harness/tools/composio.ts, at its raea.pin); reader: a raea cloud bot working in a workspace's connected apps

## integration_find
Find tools in the apps this workspace connected (its project-management tools, a client's Slack, Dropbox, Box, HubSpot...) by what you want done, in a short phrase ("move an issue to a status", "comment on a task", "list a board's columns"). Free. Each result has its slug, its app, what it does and its parameters when known. Then integration_inspect, then integration_run.

## integration_find.app
one connected app's slug (linear, asana...) to look in only

## integration_find.no_parameters
inspect it for its parameters

## integration_find.none
No tool found for "{{query}}" in {{apps}}. Try other words, or one app.

## integration_inspect
A tool's full parameters (from integration_find), what it does and its hints. Free. Inspect before integration_run; never guess parameters.

## integration_run
Run one tool in a connected app as the account connected there, with its arguments as integration_inspect gave them. It acts for real (an issue moved, a comment posted), so do only what the work asks. Deleting and archiving are refused: tell the person instead.

## refused.paused
This workspace is paused: nothing runs in its connected apps until it's back on.

## refused.no_apps
This agent isn't given any connected app. A person connects apps on the Tools page (Integrations), then adds them under "Connected to" on the agent's page.

## refused.app_not_connected
{{app}} isn't connected here. Connected: {{connected}}

## refused.not_connected
{{slug}} isn't in an app connected here ({{connected}})

## refused.not_connected_run
{{slug}} isn't in an app connected here ({{connected}}). The person connects apps on the Tools page.

## refused.destructive
{{slug}} deletes or archives: raea doesn't do that in a client's tools. Tell the person what to remove instead.
