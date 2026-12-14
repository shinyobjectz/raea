owner: raea cloud (raea-platform apps/site/cloud/src/harness/agui.ts, at its raea.pin); reader: an outside agent or AG-UI client reading Ideate's capabilities (GET /v1/voicebox/agui) and the interrupts a run raises

## identity
An ideation session: a creative producer that shapes a project's brief, or a whole pitch deck, by talking it through, and shows what it means as it goes.

## state.brief
string (Markdown; the caller's)

## state.watching
object ({ id, title, site, url, at, playing }: a reference open on their screen) or null

## state.thinking
object ({ thoughts, links }: the agent's thinking map, voice-think.ts)

## state.making
brief|deck|null (what the session makes; null: the agent decides from what they say)

## state.slides
array of { id, kind, title, body, notes, ref? } (the pitch deck; the caller's)

## state.theme
string|null (the deck's look: a theme's name, or look~ and its colours, typefaces and logo)

## state.stage
{ views: [{ kind, title, sub }], on } (what the caller's stage shows, voice-views.ts)

## forwarded.heard_seconds
seconds of speech heard so far, when the caller runs the voice

## forwarded.workflow
the workflow a new thread is for

## interrupt.choices
Pick one

## interrupt.concepts
Which direction?

## interrupt.concepts.picked
the picked concept's title

## interrupt.show
Fill this in

## heard.picked
[Picked: {{picked}}]

## heard.concept
[Picked concept: {{title}}: {{idea}}{{look}}{{hook}}]

## heard.concept.look
Look: {{look}}

## heard.concept.hook
Opens: {{hook}}

## heard.concept.title
[Picked concept: {{title}}]

## heard.swiped
[Swiped "{{why}}": liked {{liked}}; passed {{passed}}]

## heard.none
none

## heard.no
[They said no to: {{title}}]

## heard.answered
[Answered: {{answers}}]

## heard.answered.titled
[Answered "{{title}}": {{answers}}]
