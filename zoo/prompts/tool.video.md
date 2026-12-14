owner: raea cloud (raea-platform apps/site/cloud/src/harness/tools/video.ts, at its raea.pin); reader: a raea cloud video agent (its edit_file, render, look and publish tools)

## edit_file
Replace an exact span of text in a file (in the conversation's folder). old_text must appear exactly once unless replace_all; include enough lines around the change to make it unique. Cheaper than write_file for any change to an existing file.

## edit_file.missing
old_text isn't in {{path}}: read it again and copy the span exactly

## edit_file.twice
old_text is in {{path}} {{n}} times: give more of the lines around it, or replace_all

## render
Render a composition to a video, checked once as it ends (or every cut at once with compositions: [ids], waited for here): raea render with its manifest, then `raea check` on the export: real faults only (a word clipped, a face cut by the frame, text over a face or the app's buttons, captions over talking, a must-say, never-say or CTA missed, the wrong size or name), each ERROR with its fix. Publish and the stops read that check; nothing runs it again. Fix the ERRORs in the composition in one pass; a warning is a note for the person, so leave it. Use stills (at) to see particular frames before a full render. Cutting footage: before the first full render, test each take's clips, one call a take (`raea check footage/TAKE.mp4 IN-OUT IN-OUT ...`, about 10 s), and put in the USE span it prints for any clip it calls cut; a clipped word found here costs a minute's look and a turn before the farm.

## render.edit
the composition file; default edit.tsx

## render.out
the export; default out/edit.mp4

## render.composition
a composition id, when the file has several: one cut. Two or more cuts go in one call with compositions (they render at once; calls of one cut each run one after another)

## render.at
render only these frames, as stills you are shown (no video, no check)

## render.compositions
every cut's composition id, ending in its size as its file will (acme_hook_v1-9x16 for 1080x1920; an id without one is refused before anything starts): all rendered at once to out/cuts/ID.mp4, each with its check. Use it for the full renders of every cut. It answers within 4 minutes: any still rendering keep going, and you call it again with wait: true for them

## render.wait
with compositions: don't start them again, only wait for the ones already rendering (after an answer that said some still were). After an edit it is no way to render the edit: a cut whose files changed since its render is started again, and the answer says so

## render.restarted
Not only waited for: {{ids}} {{was}} last rendered before {{files}} changed, so {{they_are}} started again with the change (a wait that answered with the earlier render's check would have called an edit rendered and checked that never was).

## render.behind
Rendered from the files as they were: {{ids}} started before {{files}} changed, so {{their}} render and check here don't hold that change. To draw {{them}} with it, call render with compositions: {{list}} and no wait once {{they_are}} done.

## render.unsized
Nothing started: each composition id names its size, as its file will ({{renames}}). Rename the compositions in the edit, then call render again with every id.

## render.too_long
{{id}}: NOT RENDERED: {{why}}. It was stopped as the farm read its length, and it isn't one of its {{renders}} renders. Bring the edit inside the brief's length (drop or trim a clip: `raea cut` says each clip's length), then render it again.

## render.draft
a draft, not a final: it read the light copies of {{copies}}, whose full-size originals the render farm couldn't read (no link from the library and no file in footage/originals/; the render's NOTE says why). It isn't published or shown; render it again once they can be read.

## render.checking
(its check is still running: publish it, and publish says what the check found)

## render.no_check
(no check found for it)

## render.running
Still rendering (they keep going): {{ids}}. {{publish_first}} render with compositions: {{list}} and wait: true to wait for them; don't start them again.{{late}}

## render.running.publish_first
Publish the cuts above that rendered first (each takes seconds, and a wait holds every call after it), then call

## render.running.late
This run has {{min}} min left, which publishing and the report need: publish every cut that's ready now; {{those}} may not be done in time.

## render.unstarted
Never started: {{ids}}. Call render with compositions: {{list}} (no wait) to start them.

## render.earlier
Not rendering this turn: {{ids}}. A wait only collects renders this turn started, and starts again a cut whose files changed since its render; these have no render this turn and no change since an earlier one. To render them, call render with compositions: {{list}} and no wait (one call: they render at once).

## render.same
Not drawn again: {{ids}} (their files are the same as at their last render this turn, so that render is the one above; change a file to render one again).

## render.capped
Not rendered again: {{ids}} (a cut renders at most {{renders}} times a turn, its first render and one fix pass, unless its last render has an ERROR). Its last render stands{{before}}: publish it. After a stop is answered, its cuts can render again.

## render.capped.before
, made before the change

## render.done
Each cut above was checked once, as its render ended; publish reads that check and never runs it again. {{fault}} the ERRORs in one pass ({{cut}}; the finding's seconds can go straight in) and render just those cuts again (compositions: [those ids]); every cut renders at most {{renders}} times a turn, so that pass is this turn's last (a turn after a stop is answered, or after raea sends the work back, renders afresh). {{warning}} Every cut with no ERROR is ready to publish.

## take
take(TAKE, from, to), which moves its edges to where no word is cut

## take.cut
a clip that cuts a word: make it with {{take}}

## render.fault
An ERROR is a fault in the cut: fix

## render.warning
A warning is a note for the person: leave it.

## render.batch
{{done}} of {{n}} cut(s) rendered after {{seconds}} s{{how}}{{capped}}

## render.batch.at_once
, all started at once

## render.batch.again
({{n}} started again, the rest waited for)

## render.batch.waited
of waiting

## render.batch.capped
({{n}} not rendered again)

## render.checked
{{fault}} it in the composition and render again. {{warning}}

## render.no_time
No time for another render pass: this run has {{left}} left, and a pass took {{pass}} (up to {{busy}} on a busy farm) plus {{publish}} to publish and report. Publish the cuts as they are now; each one's check ERRORs go to the person with it as notes.

## render.look.same_files
Nothing started: the cuts' files are just as they were when the look found faults in {{faulted}}, so no change since reached the edit (a sed whose pattern matched nothing, a generator not run again). Make the fix land in the edit and call render again. If you mean to keep what the look found, call render again with the files unchanged and it goes ahead.

## render.look.length
{{id}}: {{seconds}} s long, and the brief gives it {{from}} to {{to}} s

## render.look.more
(and {{n}} more like it, to the same fix)

## render.look.faults
Nothing started: two stills a second of each cut, drawn here in {{seconds}} s, shows {{n}} {{faults}} the render would send back after a farm pass of about 4 minutes. {{kinds}}:
{{list}}
Fix each (a text out of the zone it names: smaller, wrapped, or placed with the components' own regions; a cut's length into the brief's range; a line's level as the finding says; a clip that cuts a word: `raea check TAKE IN-OUT ...` on each such clip, a take's clips in one call, and put in the USE span it prints, both edges clean, never an edge moved by hand to the boundary named, which can cut the next word), then call render again with every id. If a finding is wrong (the text is meant to be there), call render again with the files unchanged: it asks once whether that's meant, and the call after goes ahead.

## render.look.one_kind
Fix them all in one edit

## render.look.by_kind
By kind: {{kinds}}. Fix every kind in one edit before calling render again (each look takes about as long as this one, and shows only what's left)

## render.look.kind.cut
a clip that cuts a word or lands on sound (each with the span to use; a clip made with take() from footage/takes.ts can't)

## render.look.kind.level
a line's level

## render.look.kind.composition
the composition or its files

## render.look.kind.gap
a gap between clips (a Sequence holding a take() clip is clip.frames long)

## render.look.kind.length
a cut's length

## render.look.kind.zone
text in the app's UI zone

## render.look.kind.contrast
text contrast

## render.look.kind.over
text over a face or the shot

## render.look.kind.captions
no captions

## render.look.kind.face
a face cut by the frame

## render.look.kind.small
text too small

## render.look.kind.other
other

## render.look.captions
{{words}} words are said over {{seconds}} s and its stills show {{n}} {{texts}} of them, and no caption track: put <Captions> inside each <Clip> (it shows the clip's own words, timed, with nothing passed; design it through its children), as the render's check asks

## render.import_hint
An .{{ext}} doesn't import as a module: give it as a path, `staticFile("{{file}}")` (or "./media/{{file}}") where a src goes.

## look
Look at a picture, or a video (its contact sheet, or stills at the given seconds): you are shown them. Use it on footage before you edit (what's in it, where the faces and text are) and on what you made.

## look.seconds
for a video: stills at these times instead of a sheet

## look.failed
couldn't make a picture of {{path}}:
{{out}}

## publish
Publish a file from the conversation's folder (a render, a still) as a raea-cloud file: returns its id and a link that plays or downloads it. A video you made is published with what its check found (the check its render kept; nothing is checked again), and is never held back for it. Only full-size work goes out: a render made from footage's light copies is rendered again from the originals first (the render farm reads them by itself), and your own looks (review/) aren't published.

## publish.errors
its check's errors (fix them in one pass if the cut has a render left; otherwise they go to the person as notes):

## publish.again
rendered again from the full-size footage first (it had been made from light copies)

## publish.not_ready
{{refusal}} The full-size footage it needs ({{files}}) isn't ready for the render farm yet (its link is being made, or footage/originals/STATUS says why); publish it again in a minute or two, and it's rendered again from it first.

## publish.coming
{{refusal}} Publish renders it again from the full-size footage, which isn't all here yet: {{why}}

## publish.draft
Publish what you rendered into out/.

## publish.original
Publish a render that uses it: the render tool reads its full-size original by itself.

## publish.render_it
Render it with the render tool, which reads the full-size footage by itself (it waits for footage still coming), and publish that.
