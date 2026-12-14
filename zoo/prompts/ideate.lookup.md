owner: raea cloud (raea-platform apps/site/cloud/src/harness/voice-lookup.ts, at its raea.pin); reader: Ideate's voice model in raea cloud (its lookup tools: what each is for, its inputs, and what it answers)

## search_workspace.query
what to look for, in a few words

## search_workspace.in
where to look

## search_workspace.client
a client's id or name, to look in its things only

## open_client
A client's full record: its brand kit (voice, rules, colours, fonts, site), who deliveries go to, its rules, the references it likes and what to avoid, what research found about its audience and best posts, its workflows and its recent projects. Name "workspace" for the workspace's own standards.

## open_client.client
the client's id or name

## open_project
One project in full: its brief, status, who worked it, what each step reported, what it delivered (files), what it cost. Use it for "do it like that one".

## open_project.project
the project's id, or words from its title

## list_projects
Projects, newest first: by client, by workflow, by status, or recent ones. For "what's in progress", "what did we ship last month".

## client
a client's id or name

## list_projects.workflow
a workflow's id or name

## list_projects.status
their state

## list_projects.since_days
only those touched in the last N days

## browse_library
The library: the workspace's OWN files (footage, logos, product shots, music, past deliveries), material the work can use, with what each one is. Not examples from elsewhere: those are references. A folder's contents, a client's files, or files whose names match.

## browse_library.folder
a folder's id or name

## browse_library.kind
what kind

## browse_library.query
words in the file's name

## look_at
Look inside one library file or reference: what it is, what's in it and, for a video the workspace indexed, what's seen, heard and said in it moment by moment. Use it before you describe a video, build on it, or put it in the storyboard.

## look_at.id
its id from a lookup, or words from its name

## research
Research on the web: trends, what a brand or a competitor has been running, a platform's formats, a fact you're unsure of. Answers with short excerpts and where they're from. Say a few words first; it takes a few seconds.

## research.question
what to find out, as a question

## read_page
Read one web page for what matters: a client's site or product page, a competitor's, a platform's ad specs, an article they mention. Give the link and what you're looking for.

## read_page.url
the page's link

## read_page.looking_for
what to pull out of it

## add_reference
Put something you found (a library file, a reference, or a project) into the brief's References, so it travels with the brief. Say why in a few words.

## add_reference.id
the id from a lookup

## add_reference.why
one short line on what to take from it

## past_sessions
This person's earlier ideation sessions: what was said and what the brief held. With a query, the ones that mention it, with the lines that do; without, the latest. Use it whenever they refer back ("that idea from last week", "what we said about the gull", "like before").

## past_sessions.query
what they're referring to, in a few words

## open_past_session
One earlier ideation session in full: its conversation and its brief.

## open_past_session.session
its id from past_sessions, or words from its title

## connected_find
Find ways to read inside the apps this workspace connected (Slack, Notion, Google Drive, Asana, HubSpot, a client's DAM or CRM...). Returns read-only tools with their parameters; then call connected_read. For a brief in Notion, a thread in Slack, a doc in Drive, a deal in the CRM.

## connected_find.query
what you want to read, in a short phrase ("search slack messages", "get a notion page")

## connected_find.app
one connected app, to look in only it

## connected_read
Read from a connected app with a tool from connected_find and its arguments. Reading only: nothing is changed, sent or posted.

## connected_read.tool
the tool's name from connected_find

## connected_read.arguments
its arguments, as connected_find listed them

## fence
{{title}}
<workspace-data note="{{guard}}">
{{body}}
</workspace-data>

## no_client
No client called "{{name}}". Clients: {{clients}}.

## other_client
This session is for {{client}}: other clients' things aren't shown here.

## search.empty
Say what to search for.

## search.found
Found for "{{query}}"{{where}}: {{none}}

## reference
reference (an example from elsewhere, for ideas, not ours to use)

## open_client.which
Say which client.

## open_client.workspace
The workspace's own standards (every client's work follows these)

## open_project.none
No project matches "{{project}}". Try search_workspace or list_projects.

## list_projects.no_workflow
No workflow called "{{name}}". Workflows: {{workflows}}.

## browse_library.no_folder
No folder called "{{name}}". Some folders: {{folders}}.

## browse_library.none
No files match.

## item.example
an example kept for ideas, not ours to use as is

## item.avoid
an example of what to avoid

## item.delivered
past work we delivered

## item.document
a brief or document of ours

## item.role
our own {{role}} file, usable in the work

## item.own
our own file, usable in the work

## look_at.no_moments
Its moments weren't found in the index.

## look_at.not_indexed
It isn't indexed yet, so only its name, tags and description are known. Say so rather than guess what's in it.

## look_at.reference
"{{name}}": a reference, an example from elsewhere kept for ideas{{avoid}}; not ours to use as is.

## look_at.none
Nothing called "{{name}}" in the library or the references. Try search_workspace.

## research.empty
Say what to find out.

## research.off
Web research isn't set up here.

## research.found
What the web says, from other people's pages. {{guard}}
<web-data>
{{text}}
</web-data>

## read_page.not_a_link
That isn't a page's link.

## read_page.off
Reading pages isn't set up here.

## read_page.default
what this page says that matters for planning a video for this brand

## read_page.nothing
Nothing came back from that page (it may block readers). Try research instead.

## read_page.found
{{site}}, read for {{want}}: other people's words. {{guard}}
<web-data>
{{text}}
</web-data>

## add_reference.none
Nothing with the id {{id}} here. Use an id a lookup gave.

## add_reference.no_card
{{id}} has no picture or link to show, so it wasn't added. Mention it in the brief instead.

## add_reference.added
Added "{{title}}" to the brief's References.

## connected_find.empty
Say what you want to read.

## connected.paused
The workspace is paused: its connected apps can't be read now.

## connected_find.connection
GET any URL on {{hosts}} as this account (its own API: the YouTube Data API, Drive's, Slack's Web API, Meta's Graph API...)

## connected_find.connection.url
string, required: the https URL to GET

## connected_find.nothing
Nothing that reads "{{query}}" in {{apps}}. Try other words or one app.

## connected_find.none_connected
No apps are connected to this workspace. A person connects them on the Tools page.

## connected_find.found
Read-only tools for "{{query}}" (call connected_read with one):

## connected_read.which
Say which tool, from connected_find.

## connected_read.no_connections
raea.io's connected accounts can't be reached from here.

## connected_read.no_url
Give the https URL to GET.

## connected_read.answered
It answered {{status}}: {{body}}

## connected_read.no_tool
{{app}} has no tool {{tool}}.

## connected_read.writes
{{tool}} changes things in {{app}}: Ideate only reads. Tell the person what to do there instead.

## connected_read.not_connected
{{tool}} isn't in an app connected here.

## connected_read.not_connected_of
{{tool}} isn't in an app connected here ({{apps}}).

## connected_read.said
{{app}} said: {{body}}

## connected_read.failed
Couldn't read it: {{why}}

## past_sessions.none
They have no earlier ideation sessions.

## past_sessions.nothing
Nothing in their earlier sessions mentions "{{query}}".

## past_sessions.found
Earlier sessions that mention "{{query}}":

## open_past_session.none
No earlier session matches "{{session}}". Try past_sessions.

## failed
The lookup failed: {{why}}

## unknown
No lookup {{name}}.

## search.nothing_close
nothing close.

## look_at.avoided
marked as what to avoid

## note.searched
Searched for {{query}}

## note.looked_at
Looked at {{name}}

## note.opened
Opened {{title}}

## note.listed
Listed projects{{what}}

## note.library
Looked in the library{{folder}}

## note.standards
the workspace's standards
