owner: raea cloud (raea-platform apps/site/cloud/src/harness/voice-make.ts, at its raea.pin); reader: Ideate's voice model in raea cloud (what it may do with a yes: the agents and the tool market, paid media and data, social pulls, deep research, a new client, background tasks, a connection; each tool's words and what it answers)

## agent_tools
The workspace's agents and what each one works with: its job, skills, tool groups (editing project files, checking its own work, web search, paid data, generating media), the apps and libraries it reaches, and its computer's tools (raea, ffmpeg, mobile game kits). Use it when they ask what an agent can do, or before promising what the work will draw on.

## agent_tools.agent
an agent's name, to see that one only

## find_tools
Search the tool market: generation models (image, video, voice, music, sound) and paid data sources (social posts, app stores, reviews, ads, company and people data, scrapers, search), each with its maker and price. Free. Use it when they ask what's possible, or before make_media or pull_data.

## find_tools.query
what it's for, in a few words: "talking head video", "tiktok posts by hashtag"

## inspect_data
A data source's inputs and price, from find_tools (its id starts with data:). Free. Always look before pull_data.

## inspect_data.id
the data source's id from find_tools (data:provider:endpoint)

## make_media
Make a picture, a short clip or a sound for the brief (a mood frame, a look test, a voice sample). It's quoted first and shown to them as a card with the price; it runs only if they say yes, and lands in the brief's References. Owners and admins only.

## make_media.model
a generation model's id from find_tools (gen:...)

## make_media.prompt
what to make, in detail

## make_media.duration
seconds, for a clip or a sound

## make_media.why
what it's for in the brief, a few words

## pull_data
Run a paid data source with the inputs inspect_data described (body, query or path). A card shows them its price, and it runs only if they say yes; what it returns comes back to you. Owners and admins only.

## pull_data.body
inputs that go in the body

## pull_data.query
inputs that go in the query

## pull_data.path
inputs that go in the path

## pull_data.why
what it's for, a few words

## social
A brand's or creator's recent posts on TikTok, Instagram or YouTube (views, likes, comments, saves, captions), or a company's ads in the Meta Ad Library (what's running, since when). One call; it runs in the background and the posts rise as a swipe deck when they land. Costs a fraction of a cent. Owners and admins only.

## social.handle
the handle (no @), or for meta_ads the company's name

## social.why
what you're looking for, a few words

## comments
The top comments on one TikTok, Instagram or YouTube post (what people actually say about it). Runs in the background. Owners and admins only.

## comments.url
the post's link

## deep_research
A proper piece of research on the web, run in the background (a few minutes): a brand or client, its competitors and their recent campaigns, a market, an audience, a cultural moment, a platform's rules. Comes back as a short cited report. standard is about 3 cents; deep (owners and admins) about 10 cents and slower. For a quick fact use research instead.

## deep_research.question
what to find out, in a sentence or two, with whatever context matters (the client, the product, the market)

## deep_research.depth
how far to go

## deep_research.title
a few words for it, for the badge

## new_client
Add a new client to the workspace, when they mention one that isn't there yet. A card asks them to confirm; with a website, raea's research on the client (brand, site, socials, ads) starts on its own. Owners and admins only.

## new_client.name
the client's name

## new_client.site
their website's domain, when known (ask for it: research needs it)

## tasks
What's running in the background for this session, and what's done or failed.

## cancel_task
Stop waiting on a background task: what it finds is set aside.

## cancel_task.id
the task's id from tasks

## connect_app
Set up a connection to an app (Slack, Notion, Google Drive, HubSpot, Figma...) when they ask for one: a Connect button rises for them to sign in there. Owners and admins only.

## connect_app.app
the app's name

## connect_app.for_client
true when it's the client's own account (their Slack, their Drive), not the workspace's

## tool.edit
edits the project's files

## tool.check
checks its own work

## tool.web
searches the web

## tool.data
pulls paid data

## computer
Every agent's computer has a shell and git, raea (video, motion graphics, 3D, sound), ffmpeg, and mobile game tools that fetch a game's Android build from Google Play and take it apart into a kit (models, art, sounds, icon). It has no Android emulator, so it can't play a game.

## not_yours
Only an owner or an admin of the workspace can do this. Tell them so, in a few words, and offer to note it in the brief for whoever can.

## under_a_cent
under a cent

## fence
<workspace-data>
{{data}}
</workspace-data>

## agent_tools.no_agent
No agent called "{{agent}}". The agents: {{agents}}.

## agent_tools.none
The workspace has no agents yet.

## agent_tools.no_tools
tools: none switched on

## agent_tools.more
Any agent can be given more tools from the tool market (find_tools): an owner or admin adds them on the agent's page.

## find_tools.none
Nothing in the tool market for "{{query}}".

## find_tools.who
They can't run these themselves (owners and admins can).

## data.off
Paid data isn't set up in this workspace.

## data.not_an_id
That's not a data source's id: find_tools gives ids that start with data:.

## make_media.off
Generating media isn't set up in this workspace.

## make_media.needs
make_media needs a model from find_tools and a prompt.

## make_media.unpriced
It couldn't be priced: {{why}}. Pick another model.

## make_media.too_much
That one costs {{price}}: too much for a sketch in a brief. Pick a cheaper model or a shorter clip.

## make_media.asked
A card asks them to make it for {{price}}. Say what it is and the price in a few words, and wait for their yes: you'll hear what came of it.

## pull_data.asked
A card asks them to run it{{price}}. Say what you'd pull and why, briefly, then wait for their yes: you'll hear what it found.

## social.off
Social data isn't set up in this workspace.

## social.platform
platform is tiktok, instagram, youtube or meta_ads.

## social.whose
Whose posts? Give a handle, or a company's name for its ads.

## started
Started in the background: {{what}}. Say so in a few words and keep going; {{then}}

## social.started
the posts rise as a deck when they land.

## comments.from
Comments come from a TikTok{{youtube}} or Instagram post's link.

## comments.started
Started in the background: {{title}}. Keep going; you'll hear what people say when it lands.

## deep_research.off
Web research isn't set up in this workspace.

## deep_research.empty
Say in a sentence or two what to find out.

## deep_research.owners
Deep research is for owners and admins; run it as standard instead.

## deep_research.started
the report comes to you when it lands.

## deep_research.what
research on {{title}} ({{takes}})

## new_client.unnamed
What's the client called?

## new_client.not_a_site
"{{site}}" isn't a website's domain. Ask for it (something like brand.com).

## new_client.exists
{{name}} is already a client ({{id}}); open_client it instead.

## tasks.none
Nothing in the background.

## connect_app.up
A Connect button for {{app}} is up: they sign in there in a new tab. Say so in a few words. Once it's connected, connected_find reaches it.

## unavailable
That isn't available here.

## cancel_task.done
Stopped waiting on it.

## cancel_task.none
No running task with that id.

## failed
That didn't work: {{why}}

## new_client.asked
A card asks them to add {{name}}{{site}}. Say so in a few words.{{then}}

## new_client.researching
Once added, research on their brand, site, socials and ads starts on its own.

## new_client.no_site
Without a website nothing is researched: ask for it if you can.

## deep_research.deep
a few to ten minutes

## deep_research.standard
a minute to a few
