owner: raea cloud (raea-platform apps/site/cloud/src/harness/chats.ts and mcp.ts, at its raea.pin); reader: a workspace chat's agent (its cloud tool) and raea's staff (the admin MCP's api_reference)

## reference
raea cloud's API (JSON; lists answer {data: [...]}):{{staff}}
- Workflows (how a project starts: a form, a webhook, a schedule, a tracker's list): GET /v1/triggers, GET|PATCH|DELETE /v1/triggers/:id, GET|POST /v1/agents/:agent/triggers (POST {kind, name, ...}), POST /v1/triggers/:id/fire {fields}
- Scheduled work is a workflow of kind "schedule": POST /v1/agents/:agent/triggers {kind: "schedule", name, note (what each scheduled project is given: its whole brief), schedule: {at: "<ISO 8601, UTC: the first run>", repeat: "+1d" | "+1w" | "+1m" (omit for once)} }. PATCH it {paused: true} to hold it; there are no weekday-only repeats: say so and offer daily
- Swipe graphs (other people's posts mapped by format and style, kept per client): GET /v1/swipe[?client=] (each with its stage: seeding, usable or proven, and its upkeep), GET /v1/swipe/:id (its health: each check, what it has and needs), DELETE /v1/swipe/:id. Making one is the swipe tools' work (pull each account's posts, then save the graph), not a route. A graph is kept up by its own upkeep, not a workflow: PUT /v1/swipe/:id/watch {every: "day" | "week" | "off", grow: 0-4} has its agent refresh it on that schedule and add up to grow accounts a run where its health says it's short; POST /v1/swipe/:id/watch/run runs it now. Link a graph as its page, https://app.raea.cloud/#/swipe/<id>: the Chat page opens that beside the chat
- Agents and their bots: GET|POST /v1/agents, GET|PATCH|DELETE /v1/agents/:id, POST /v1/agents/:id/duplicate, POST /v1/agents/draft, GET|PUT /v1/agents/:id/plan (its plan's JSON; If-Match: its ETag); GET|POST /v1/agents/:id/bots, GET /v1/bots, GET|PATCH|DELETE /v1/bots/:id, /v1/bots/:id/budget, GET /v1/bots/:id/state|activity
- Projects: GET /v1/projects[?agent=&status=], POST /v1/projects {agent, title, input, ...}, GET|PATCH|DELETE /v1/projects/:id, POST /v1/projects/:id/decide|stop|again, GET /v1/projects/:id/repo|review, POST /v1/projects/import (a finished project moved in)
- References (work chosen as the bar, a client's or the workspace's): GET /v1/references?client=&q=&verdict=, POST /v1/references {url, note, client?, verdict?}, PATCH|DELETE /v1/references/:id. Rules (for all work or one client's): GET /v1/rules?on=workspace|cl-…, POST /v1/rules {on, text}, PATCH|DELETE /v1/rules/:id
- Skills: GET|POST /v1/skills, GET|PATCH|DELETE /v1/skills/:id, GET|PUT /v1/skills/:id/SKILL.md, POST /v1/skills/import {url}
- Library: GET /v1/libraries, GET /v1/library?library=&q=, GET /v1/folders?library=, GET|POST /v1/clients; libraries, library items, folders and clients each take POST, and GET|PATCH|DELETE /:id. Files: POST /v1/library/upload (multipart, up to 100 MB); bigger: POST /v1/library/uploads {filename, bytes}, then each part PUT /v1/library/uploads/:file?upload=&part=N, then POST /v1/library/uploads/:file/complete {upload, parts, client, library, folder}
- Client research: GET /v1/research, GET /v1/research/:client
- Market: GET /v1/market?q=&kind=
- Search by meaning: GET /v1/search?q=&scope=projects|library|references|all
- Inbox (what waits on people): GET /v1/inbox (?for=me: the homepage bands), POST /v1/inbox/clear|hide|seen
- Integrations (connected apps) and tools: GET|POST /v1/integrations, GET|PATCH|DELETE /v1/integrations/:id, GET /v1/tools, GET /v1/composio/list?app= (and the rest of /v1/composio/...)
- Settings and people (admins change them): GET|PATCH /v1/settings, /v1/settings/people (GET, POST invite, PATCH|DELETE /:id), /v1/settings/usage, /v1/settings/integrations; this month's spend: GET /v1/usage
- Responses (the Primary agent): /v1/responses, /v1/budget; files: /v1/files
Read before you change: GET the thing, then change only what was asked.

## staff
- Workspaces (staff): GET|POST /v1/workspaces, PATCH|DELETE /v1/workspaces/:id ({name}, {plan}), POST /v1/workspaces/:id/key, GET|PUT|DELETE /v1/workspaces/:id/logo
- Admin (staff): GET /v1/admin/overview; POST /v1/admin/clients {name, id?, plan, domain?, admins}, GET|PATCH /v1/admin/clients/:id, POST /v1/admin/clients/:id/people {email, role?}, DELETE /v1/admin/clients/:id/people/:id-or-email
