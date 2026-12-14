owner: apps/app (src/acp/protocol.ts FEED_TOOLS: each tool's description and its inputs'; host/acp/hub.ts and host/rules-tools.ts: what a call answers or refuses; skills/raea/reference/feed.md is written from it); reader: every agent the raea app launches, through its MCP server `feed`

## feed_post
Post an item to the project's feed: a render to watch (.mp4), a still to look at (.png/.jpg) or a storyboard of stills (look with files, in order), audio to listen to (.wav/.mp3/.m4a), a game to play (its .tsx), a 3D scene to look around in (scene: a 3D composition's or component's .tsx, or a model; with files, a board of them: a storyboard's shots, a grid of props or characters. The person moves through each one live, pins comments to points in its space, and moves, draws and re-times parts in its code), a script to read (read: its NAME.script.ts, raea's Script, which the feed shows as a screenplay and as an A/V table; or a .md for prose), or an artifact (a React .tsx of your own that the person uses in the feed: a picker, a form, a tool. Its default export is the component; it imports react, @raea/app (its item, its result back to you, comments) and its own files, nothing else; Tailwind classes use the feed's tokens; saving the file updates it in place), or an item a plugin the person installed draws (type plugin, its JSON as the file). The person sees it in the feed and leaves notes on it; a new version of an item names the one it replaces.

## feed_post.type
watch, look, listen, play, scene, read, artifact or plugin

## feed_post.files
look: a storyboard's frames after the first (file), absolute paths, in order; the person sees them side by side. scene: the other scenes, props or characters after the first, in order

## feed_post.names
scene: what each entry is called on the board, in the files' order (file first); left out, each takes its file's name

## feed_post.plugin
plugin: the installed plugin and its item view, as "@you/raea-moodboard#moodboard"; the file is the JSON that view reads

## feed_post.ask
artifact: one line on what you want from the person, shown on its card

## feed_post.title
what the person sees on the card

## feed_post.file
absolute path of the file to post

## feed_post.replaces
the id of the item this is a new version of

## feed_post.changed
with replaces: one short line on what this version changed ("title bigger, cut the second shot"); the card shows it beside the new picture

## feed_post.answers
with replaces: the ids of the person's comments on that item this version settles; each shows done, linked to this version

## feed_post.export
true when this is a deliverable (an export for the client or a platform): it shows under Exports in the project's Table

## feed_post.final
true when this version is ready to share with reviewers, as you'd send it: it's tagged final and offered first when the person makes a review link. Say so only when it is, after the person's notes on it are settled

## feed_post.tags
tags; key:value tags (platform:tiktok, aspect:9x16, cut:15s, market:uk) become the Table's columns, so use the same keys across a project's exports

## feed_post.uses
the library files it was made from (footage, stills, music)

## feed_post.uses.library
the library's id

## feed_post.uses.path
the file's path in the library

## feed_post.controls
play: the game's controls

## feed_post.labels
what each part of it is, shown as tags beside the picture that point at their place on hover: when one still holds several things (a contact sheet, a side by side, before and after, a grid of props), label each rather than naming them by their position in the title. A few words each, a detail paragraph only when a tag isn't enough. Places are fractions of the picture, 0-1 from its top left

## feed_post.labels.text
the tag, a few words (up to 60 characters)

## feed_post.labels.detail
a paragraph more, opened from the tag

## feed_post.labels.box
x0, y0, x1, y1: the part of the picture it names

## feed_post.labels.point
x, y: a point it names

## feed_post.labels.frame
look with files: which still, from 0

## feed_post.labels.t
watch: the moment it's about, seconds (with to, the span)

## feed_post.labels.to
watch: the span's end, seconds

## feed_post.labels.part
scene: the part it names, by its source key or name

## feed_post.labels.space
scene: a point in the scene's space, x, y, z metres

## feed_propose
Propose a planned item for the person to accept: what you would make next, before making it.

## feed_propose.title
the item you would make

## feed_propose.why
one line on why

## comment_task
Mark the person's comments on an item as you work them: each edit comment they send is a task they watch in the feed. Call it with state "working" as you start one (sub: a subagent's name when several of you split them), and "done" with a one-line note when it's settled without a new version or can't be; a version that settles comments says so with feed_post's answers instead. The note that sends them lists their ids.

## comment_task.item
the item the comments are on

## comment_task.comments
the comments' ids

## comment_task.state
working: you've started them; done: they're settled

## comment_task.sub
the subagent working them, when several split the comments

## comment_task.note
done: one line on what changed, or why it can't be done

## item_tags
Set the tags of an item already in the project's feed (feed_items lists them with their tags), to give the project's Table its structure: key:value tags (platform:tiktok, aspect:9x16) are its columns, the tag export makes the item a deliverable, and the tag final says this version is ready to share (it's offered first for a review link; put it on the newest version only, once it is). Replaces the item's own tags.

## item_tags.item
the item's id

## item_tags.tags
its tags, whole

## feed_brief
Read the project's brief as it stands now, as brief.ts (`export default brief({...})` from "raea/brief"): what to make, who it's for, the one thing to believe, its deliverables. Its tasks are the plan's: plan_read.

## plan_read
Read the project's plan, brief.ts's `plan`: its open tasks under their stage headings, each with its id, keyword (one of the plan's keywords), priority, tags, dates, progress, the feed item it stands on and who has it, and how many are closed. full: the whole plan as well. Read it before you plan or change a task; the ids are how the other plan tools name tasks.

## plan_read.full
the whole plan as well: closed tasks, notes, checkboxes

## plan_add
Add tasks to the project's plan, in order: before work of more than one step, its steps; whatever you find left to do. Each goes under a stage heading (under: its words, made when there's none) or a task (under: its id, a subtask), or before or after a task; with none of them, at the end. A task is yours unless agents names others. Answers with the new ids and the open tasks.

## plan_add.tasks
the tasks, in order, each { title, under?, before?, after?, state?, priority?, tags?, deadline?, scheduled?, item?, agents?, from?, checks?, note? }: under a stage heading's words or a task's id; deadline and scheduled as YYYY-MM-DD; agents by id (you when left out); checks its checkboxes

## plan_add.tasks.title
what's to be done, in a few words

## plan_add.tasks.under
a stage heading's words, or a task's id to make this its subtask

## plan_add.tasks.before
a task's id: just before it

## plan_add.tasks.after
a task's id: just after it

## plan_add.tasks.state
todo (the default), making or review

## plan_add.tasks.priority
A, B or C

## plan_add.tasks.tags
tags (a dash becomes _)

## plan_add.tasks.deadline
the day it's due: YYYY-MM-DD

## plan_add.tasks.scheduled
the day to start it: YYYY-MM-DD

## plan_add.tasks.item
the feed item it stands on

## plan_add.tasks.agents
who has it, by agent id; you when left out, nobody with []

## plan_add.tasks.from
what asked for it: a message id, or ITEM#COMMENT

## plan_add.tasks.checks
checkboxes under it: its small steps

## plan_add.tasks.note
a line of text under it

## plan_update
Change tasks in the project's plan by id: set its keyword (one of the plan's keywords; where an open task stands is read from its item and the work on it, so it needn't be marked as you go), tick a checkbox (check: its place, 0 first) or add one, change its words, priority, tags, dates, item or who has it, add a note, move it, or remove it (a mistake only: drop work that no longer applies with plan_close). Answers with the open tasks.

## plan_update.changes
the changes, in order, each { id, state?, title?, priority?, tags?, deadline?, scheduled?, item?, agents?, note?, check?, done?, add_check?, move?, remove? }: state todo, making, review, done or dropped; check a checkbox's place (0 first) to tick; move { before, after or under }

## plan_update.changes.id
the task's id, from plan_read

## plan_update.changes.state
todo, making, review, done or dropped (or one of the plan's own keywords)

## plan_update.changes.title
new words

## plan_update.changes.priority
A, B or C; empty takes it off

## plan_update.changes.tags
its tags, whole

## plan_update.changes.deadline
YYYY-MM-DD; empty takes it off

## plan_update.changes.scheduled
YYYY-MM-DD; empty takes it off

## plan_update.changes.item
the feed item it stands on

## plan_update.changes.agents
who has it, by agent id, whole

## plan_update.changes.note
a line of text added under it

## plan_update.changes.check
a checkbox under it by its place (0 first): ticked, or as done says

## plan_update.changes.done
with check: ticked (true) or not (false)

## plan_update.changes.add_check
a checkbox added under it

## plan_update.changes.move
where it goes, with its subtasks

## plan_update.changes.move.before
a task's id

## plan_update.changes.move.after
a task's id

## plan_update.changes.move.under
a stage heading's words or a task's id

## plan_update.changes.remove
take it and its subtasks out of the plan

## plan_close
Close a task in the project's plan when its work is done: DONE with the time (CLOSED) and the feed item it made, or dropped when it no longer applies. Close each task you finish in the turn you finish it, with the item you posted. Done with checkboxes unticked or subtasks open is refused, naming them, unless all is true. Answers with the open tasks.

## plan_close.id
the task's id, from plan_read

## plan_close.state
done (the default) or dropped

## plan_close.item
the feed item that did it: feed_post's answer

## plan_close.note
one line on what was done, or why it was dropped

## plan_close.all
every checkbox and subtask under it is done too: they are ticked and closed with it

## workspace_read
Read the workspace: its channels (id, name, logline), its agents, and its repo as raea keeps it (repo: its folder, layout, and each project's path, storage and id, from .raea/workspace). Workspace sessions (Chat) only.

## channel_create
Make a channel (a client, a game, a show) from one sentence on what it is. Returns its id.

## channel_create.about
one sentence on what the channel is

## editor_selection
What the person has open in the composition editor right now: the composition, its version file, the playhead (seconds), the part they picked in the frame (id, name, box as fractions of the frame, any unsaved move/scale), and how many unsaved changes there are. Read it when they say "this", "here" or "the selected one". With a timeline open under a film, a scene or a sound, it also gives `timeline`: the item, fps, the playhead and length in frames, each track and its clips by id (start and length in frames, their speed and keyed properties), the picked clips, and how many edits stand unsent.

## editor_edit
Change the composition open in the editor, the way the person does, in the version they're editing: it shows on their picture and their undo takes it back, and it's saved with their changes. Move, scale or fade a part on the picture (`part`: an id from editor_selection's parts; dx/dy in pixels, scale/opacity as multipliers), or move, trim, split or delete a <Sequence> on the timeline (`clip`: an i from editor_selection's clips; from/to/split in seconds, delete: true). Or, on the open timeline, make any of its edits as one step with `ops`: a list of raea/editor operations on the clip ids and frames editor_selection's `timeline` gives (`{ op: "split", at: 90, ids: ["seq-2"] }`, `{ op: "move", ids, by }`, `{ op: "trim", id, edge: "start"|"end", to }`, `{ op: "remove", ids }`, `{ op: "set", id, set: { speed, volume, props } }`, `{ op: "key", id, prop, at, value, ease }`, `{ op: "transition", ... }`); they land in the person's undo history, the clips they touch light up, and Send carries them with the person's. One change a call (one `ops` list is one change). Read editor_selection first.

## editor_edit.part
a part id from editor_selection's parts

## editor_edit.dx
pixels right

## editor_edit.dy
pixels down

## editor_edit.scale
times its size now (1.2 = 20% bigger)

## editor_edit.opacity
times its opacity now

## editor_edit.clip
a clip's i from editor_selection's clips

## editor_edit.from
the clip's new start, seconds

## editor_edit.to
the clip's new end, seconds

## editor_edit.split
split the clip here, seconds

## editor_edit.delete
delete the clip

## editor_edit.ops
raea/editor operations on the open timeline's clip ids (editor_selection's timeline), made as one step

## feed_items
List the project's items, newest first: id, type, title, status, what each replaces, and the notes people left on it.

## board.title
the board's title

## board.section.id
a short id, unique on the board

## board.section.title
the frame's name

## board.link.from
a note's id

## board.link.to
a note's id

## board.link.label
words on the arrow

## board.note.id
a short id, unique on the board, to change it by later

## board.note.text
what the card says

## board.note.item
a feed item's id: its poster on the card, linked to the item

## board.note.image
an image's library path

## whiteboard_read
Read a whiteboard item: its plan (what you or another agent wrote) and every element on the board by id, with its text, the frame it's in, what an arrow joins, and by: plan or person (what people drew by hand).

## whiteboard_read.board
the whiteboard item's id

## whiteboard_write
For mapping, not for showing the plan: how ideas, options and references connect, a structure to rearrange. A plan the person should decide on is better shown as what it will be: previz (a rough raea render, feed_post watch), a storyboard (key frames as one look item with files), or a script (read: its NAME.script.ts, shown as a screenplay or an A/V table); use those first. Make a whiteboard (a plan, with no board) or change one (board plus a plan to replace its plan, or a patch). Say what is on it and how it's grouped; the feed lays it out, so never give positions. Sections become frames side by side: notes stacks cards, flow stacks them with arrows between, refs shows feed items' posters. People's own drawing on the board is kept.

## whiteboard_write.board
the whiteboard to change; leave out to make a new one

## whiteboard_write.plan
the whole board

## whiteboard_write.patch
changes by id to the board's plan

## whiteboard_write.patch.title
a new title

## whiteboard_write.patch.sections
sections added, or replaced whole by id

## whiteboard_write.patch.notes
notes changed by id (fields given replace the note's), added (with section and text), or moved (a new section)

## whiteboard_write.patch.notes.section
the section's id

## whiteboard_write.patch.links
links added, or relabelled

## whiteboard_write.patch.remove
ids of sections, notes, links (FROM->TO) or any element on the board

## share_link
Share an item for review: its file goes up to the person's raea storage (Pro or Team) and a link anyone can open is made, raea.io/r/<token>, where reviewers watch it and comment on the picture without an account. Hand the link on as you're asked. Sharing an item that already has a live link adds this file to it as the next version, on the same URL. Good for 30 days unless days says otherwise; downloads off unless download is true; an optional password.

## share_link.item
the feed item to share (feed_items lists them); its media is the file

## share_link.title
what the reviewer sees as its name; the item's title when left out

## share_link.days
how long the link works, 1 to 365 (30 when left out)

## share_link.download
let reviewers download the file

## share_link.password
a password reviewers must give

## share_links
List the person's review links, newest first: each one's url, item, state (live, expired, stopped), views, comments from reviewers, approval and expiry. With item, that item's alone. With link, one link in full: its versions, every comment (guest is a reviewer's) and who viewed it.

## share_links.item
only this item's links

## share_links.link
one link's id, in full

## share_change
Change a live review link: its title, how many more days it works (from now), downloads on or off, its password (an empty string takes it off). Or stop it (stop: true): the link stops working for everyone at once. Or answer a reviewer's comment on it (reply, with parent: the comment's id), or mark one resolved.

## share_change.link
the link's id (share_links lists them)

## share_change.title
its new title

## share_change.days
it works this many days from now, 1 to 365

## share_change.download
let reviewers download the file

## share_change.password
a new password; empty to take it off

## share_change.stop
stop sharing: the link stops working

## share_change.reply
an answer to show on the link's page

## share_change.parent
the comment it answers

## share_change.resolve
a comment's id to mark resolved

## bug_report
Tell raea about a bug you found in raea itself: a raea command that fails or hangs, a result that's wrong, help or a guide that says one thing while raea does something else. Not for a bug in your own composition. It sends words only (raea takes paths, emails and keys out first), and a bug already reported is counted on its first report. Then carry on with a workaround.

## bug_report.title
what's wrong, in a line

## bug_report.text
what you did, what you expected, what happened

## bug_report.command
the raea command that went wrong, when there was one

## bug_report.error
what it printed

## bug_report.dry_run
show what would be sent, and send nothing

## storage_status
What raea keeps on {{this_computer}} and in its cloud: every byte by place (projects' files, Git LFS's second copies, the feed's renders, drafts, light copies, playback copies), the cloud's room on the person's plan, and this project's media files each with its state: synced (here and in raea's cloud), upload (committed, not sent yet), uncommitted (new or changed), cloud (only in raea's cloud: a pointer here, back when opened), local ({{this_computer}} only: Free, or not saved to raea), unchecked (raea's cloud couldn't be asked). Read it before rendering big or when the person asks where space went.

## storage_status.max
how many of the project's files to list, biggest first (50 when left out)

## storage_plan
A dry run of old and unused files: feed renders no item mentions (class render; unowned for ones posted before raea recorded who posted them, which a workspace outside raea's folder could still name), earlier versions (NAME-v1 beside a newer NAME-v2) in a project's out/ that nothing mentions, frame folders and half-written .part files a render left. Each with its path, size, class and why, how many files in which workspaces raea read for their names (written out, URL-encoded, or fitting a template like out/shot-${i}.mp4), and the list's id. Never listed: anything mentioned, final work (final, master, export, deliver, approved anywhere in its name), a file without an explicit -vN in out/ (shot-1, spot-30 are different files), the newest of a name's versions, anything opened or changed in the last week, a project's sources. Moves nothing.

## storage_plan.max
how many candidates to list, biggest first (300 when left out)

## storage_trash
Ask the person to move files from a storage_plan list to the Trash. Moves nothing itself: the list shows in Settings › Storage › Old and unused, ticked, and the person moves it (each file checked again, then to the Trash, where Put Back returns it) or keeps it. Show the person the list in your reply first, and call this only with the paths they agreed to. Never rm or overwrite a render or a project's file yourself.

## storage_trash.plan
the list's id, from storage_plan

## storage_trash.paths
the paths from that list the person agreed to

## storage_trash.why
one line the person sees with the list

## footage_add
Bring footage, sounds or stills into this project's assets/footage/ by their paths (files, or folders of them). Without go, a dry run: each clip, where it lands, and whether it's a clone (same APFS disk: takes no space) or a copy (another disk: its full size), refused if a copy would leave {{the_computer}} under its reserve. With go: true, the clips are cloned in. For a drive or an archive that should stay where it is, ask the person to link it as a library instead (Library → New library).

## footage_add.files
absolute paths of the clips or folders

## footage_add.go
true: add them (after a dry run you've read); left out: the dry run only

## rules_read
Read every rule this project's work follows, nearest first: the project's own (its taste.ts), the workspace's house rules, then the person's taste (taste.ts for everything, then motion, games, sound and ui). Each rule has its words, its section, and when known: when it applies, what checks it (a check raea measures, a script in the project), and who wrote it (an agent's rule the person hasn't kept yet says waiting). Read it before you start, and again before you post: the person changes rules while you work.

## rule_add
Add a standing rule to the project's rules (or the workspace's house rules, level workspace), when the person states a preference that should hold for all of this work from now ("make this a rule", "always…", "never again…", "note that for later"), not a fix for one item. One plain sentence that holds for future work, with when it applies. It holds at once, written to the project's taste.ts and committed; it waits for the person in that file, where they keep, change or drop it, or move it into their own taste. Never for the person's own taste: they move a rule up themselves. check only when raea can measure the rule; run for a script in the project that exits 0 while the rule holds.

## rule_add.text
the rule, one plain sentence in the person's terms ("Words never cover the action.")

## rule_add.when
when it applies, the "if this" ("a line is on screen in a 9:16 ad"); left out, always

## rule_add.why
one line: what the person said or did that makes it a rule

## rule_add.section
its section: a topic (Sound, Captions, Camera) or Always or Never; Always when left out

## rule_add.check
a check raea measures, as FORM VALUE: text-hold S, text-above P%, text-below P%, text-margin N, loudness L, still-max S

## rule_add.run
a script in the project's (or workspace's) folder, by its path there, that takes the file and exits 0 while the rule holds

## rule_add.level
project (the default) or workspace

## project_collaborators
The people invited into this project (Team): list them, invite someone who has a raea account by their GitHub username or email (they reach the project's media once they accept, and the person's GitHub adds them to its repo), or remove someone.

## project_collaborators.invite
a GitHub username or email to invite

## project_collaborators.remove
a collaborator's user id to remove (the list gives it)

## rules_read.how
Follow every rule, nearest first: the project's, then the workspace's, then the person's own; where two disagree the nearer wins. A rule's when says when it applies. When the person states a standing preference ("make this a rule", "always", "never again"), add it with rule_add: it holds at once, and they keep, edit or drop it in its rules file.

## rule_add.added
It holds from now. It waits for the person in the rules file, where they keep it, change it or drop it.

## refused.not_allowed
{{tool}} isn't one of this agent's tools; the person can allow it in the agent's settings

## refused.no_page
no feed page is open to take this call

## refused.not_a_file
{{who}}: {{file}} isn't an absolute path to a file on this machine

## refused.post.plugin_named
feed_post: a plugin item names its plugin and view: feed_post { type: "plugin", plugin: "@you/raea-moodboard#moodboard", file: "/abs/board.json" }

## refused.post.plugin_off
feed_post: the plugin {{plugin}} isn't installed and on here; the person installs it in Plugins

## refused.post.plugin_view
feed_post: {{plugin}} has no item view {{view}} (its item views: {{views}})

## refused.post.plugin_file
feed_post: a plugin item's file is the JSON its view reads, not {{file}}

## refused.post.plugin_size
feed_post: a plugin item's JSON is at most 256 KB

## refused.post.plugin_json
feed_post: {{file}} isn't JSON: {{error}}

## refused.scene_file
{{who}}: a scene is a 3D composition or component (its .tsx), or a model (.glb, .gltf, .fbx, .obj, .usd, .blend, a splat), not {{file}}

## refused.post.artifact_file
feed_post: an artifact is a .tsx file, not {{file}}

## refused.post.script
feed_post: {{file}} isn't a script raea can read: {{why}}

## refused.post.read_file
feed_post: read takes a NAME.script.ts (a script: `export default script({...})` from "raea/brief") or a .md (prose), not {{file}}

## refused.post.read_size
feed_post: {{file}} is over 512 KB; post the part the person should read

## refused.post.read_empty
feed_post: {{file}} is empty

## refused.post.type
feed_post can't post a {{type}} item: its type is {{types}}

## refused.post.script_shape
a script is a NAME.script.ts whose default export is script({ title, scenes: [{ heading, beats: [{ onScreen, … }] }] }) from "raea/brief"

## refused.post.read_needs_file
read is posted with its file: a NAME.script.ts (a script), or a .md (prose): feed_post { type: "read", file: "/abs/path/spot.script.ts" }

## refused.post.scene_needs_file
a scene is posted with its file, the 3D composition, component or model it opens: feed_post { type: "scene", file: "/abs/path/kitchen.tsx" }; files adds more, as a board

## refused.post.artifact_needs_file
an artifact is posted with its .tsx file: feed_post { type: "artifact", file: "/abs/path/picker.tsx" }

## refused.rule.text
rule_add: text is the rule, one plain sentence

## refused.rule.long
rule_add: a rule is one sentence; this is over 300 characters

## refused.rule.level
rule_add: level is project or workspace. The person's own taste is theirs: add it to the project, and they move it up if it should hold everywhere

## refused.rule.why
rule_add: why is one line: what the person said or did to make it a rule

## refused.rule.check
rule_add: raea can't measure {{check}}; a check is one of {{forms}} with a number, or leave it out

## refused.rule.no_project_folder
rule_add: this session has no project folder on this Mac; use level workspace

## refused.rule.no_workspace_folder
rule_add: this session's workspace isn't on this Mac

## refused.rule.run
rule_add: run is a script inside the {{level}}'s folder, by its path there ({{run}} isn't one)

## refused.rule.no_place
rule_add: this session's {{level}} isn't in a workspace on this Mac; use level workspace

## refused.rule.have
rule_add: “{{text}}” is already one of the {{level}}'s rules
