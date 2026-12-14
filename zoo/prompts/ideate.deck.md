owner: raea cloud (raea-platform apps/site/cloud/src/harness/voice-slides.ts, at its raea.pin); reader: Ideate's voice model in raea cloud (what a session makes, a brief or a pitch deck: the deck's tools, what each answers, and what its instructions say a good deck needs)

## slide.title
the headline, under ten words: a claim the room can agree or argue with ("Players quit on day two"), not a label ("The problem")

## slide.body
what's on the slide, Markdown: one line, or up to three short bullets. Under 45 words; the rest belongs in notes

## slide.notes
what's said over the slide, a sentence or three: the argument, the numbers, the story

## slide.kind
what the slide does in the pitch

## slide.layout
how it's laid out, only when asked or when the default is wrong: cover (the opener), statement (one big claim), bullets (points), split (words beside its picture), metric (one big number, which leads the body: "38% quit on day two"), quote, closing (the ask, on the accent colour); auto lets the slide choose by what it holds

## slide.ref
a reference's id for the slide's picture, when a picture helps: one they liked, or one you put there with add_reference (their own past work, a product shot, a file from the library)

## slide.which
the slide: its number in the deck, or its title

## set_making
Say which document this session makes: a brief (work to make: an ad, a film, a campaign asset) or a deck (a pitch to present: to win a client, sell an idea, get a budget or a yes). Call it once on your own when they didn't choose and you can tell from what they said, and again whenever they ask to switch. Say which in a word as you do.

## set_making.making
what the session makes

## set_making.why
one short line on why

## write_deck
Write the whole pitch deck at once, in order, every slide complete: its title, its body (what's on the slide: a line or two, or up to four points each starting with '- ') and, where it helps, notes (what's said over it). Never titles alone: a slide with no body is an empty slide. Replaces the deck there was, so use it to start or to restructure, not for a small change. It comes back with what a pitch still lacks.

## write_deck.title
the deck's title

## add_slide
Add one slide to the deck.

## add_slide.after
put it after this slide (its number or its title); 0 puts it first; omitted: at the end

## rewrite_slide
Rewrite one slide: only the fields you give change. An empty ref takes its picture off.

## move_slide
Move one slide to a new place in the deck.

## move_slide.to
the place it should have, counting from 1

## move_slide.before
or: the slide to put it before

## move_slide.after
or: the slide to put it after

## remove_slide
Take one slide out of the deck.

## design_slide.background
the canvas's colour: a look colour's name or a hex

## design_slide.picture
a picture under everything, full-bleed: a reference's id (one they liked, or put there with add_reference) or an https address

## design_slide.shade
with a picture: how dark a shade lies over it so words read, 0-0.9

## design_slide.elements
what's on it, drawn in order (later ones on top)

## design_slide.element.type
what it is

## design_slide.element.w
width

## design_slide.element.h
height (a line: 0 for flat)

## design_slide.element.text
text: the words, Markdown: lines, '- ' points, **bold**, *italic*

## design_slide.element.font
text: head (the look's title face), body (its text face) or a typeface's name

## design_slide.element.size
text: size in canvas px (a big title 120-200, a heading 64-96, text 36-48, a label 28)

## design_slide.element.weight
text: 300-900

## design_slide.element.upper
text: in capitals

## design_slide.element.tracking
text: letter spacing in em (-0.04 for big titles, 0.1 for small capitals)

## design_slide.element.leading
text: line height, times the size

## design_slide.element.color
text or a line: a look colour's name or a hex

## design_slide.element.fill
a box's colour (or a text's background): a look colour's name or a hex

## design_slide.element.stroke
an outline's colour

## design_slide.element.radius
rounded corners, px

## design_slide.element.opacity
0-1

## design_slide.element.rotate
degrees

## design_slide.element.src
image: a reference's id or an https address

## design_slide.element.fit
image or logo: cover (fill the box, cropped) or contain (all of it)

## set_look
Set the deck's look: its colours, its two typefaces and its logo, for every slide. When the deck is for a client, set it from their brand kit (open_client gives its colours, type and logo) as soon as you know whose deck it is, and whenever they ask for it on brand or a different look. A colour is a hex. bg, ink and accent are needed; soft (quieter text), line (rules), on_accent (text on the accent) and colors (the brand's others, for designed slides) are made from those when left out. A typeface is a name as the brand gives it ("Söhne", "Playfair Display"); a Google Fonts face is loaded, any other shows where it's installed. Say in a few words what you set.

## set_look.name
what the look is called: the brand's name, or a word for it

## set_look.bg
the slides' background, a hex

## set_look.ink
the text, a hex

## set_look.accent
the brand's colour for emphasis and the closing slide, a hex

## set_look.soft
quieter text, a hex

## set_look.line
rules and edges, a hex

## set_look.on_accent
text on the accent, a hex

## set_look.colors
the brand's other colours, hexes

## set_look.heading_font
the titles' typeface

## set_look.body_font
the text's typeface

## set_look.logo
the logo's https address (open_client gives it); empty for none

## set_look.needs
A look needs bg, ink and accent as hexes (#rrggbb).

## notes.empty
The deck is empty.

## lacks.why_now
why now (the situation, the problem or the insight)

## lacks.idea
the idea in one line

## lacks.how
how it works or what it looks like

## lacks.proof
proof (past work, numbers, a reference from the workspace)

## lacks.ask
the ask or next step

## notes.complete
It has the parts a pitch needs.

## notes.long
That's long for a pitch: aim for 8 to 12, and merge or cut.

## no_slides
The deck has no slides yet: write it with write_deck.

## write_deck.none
No slides came through: each needs a title. Try again with slides: [{ title, body, notes, kind }].

## add_slide.untitled
A slide needs a title.

## design_slide.none
None of those elements could be drawn: each needs a type (text, box, image, logo, line), x, y, w and h, text its words, an image its src.

## move_slide.where
Say where it goes: to (its new number), or before or after another slide.

## design_slide
Lay one slide out by hand, when a layout can't do what it needs: a brand moment, words over a full-bleed picture, a comparison side by side, a diagram, a logo wall, a title set big and off-centre. The canvas is {{w}} x {{h}} pixels, 0,0 at the top left; keep words at least 100 px in from every edge and at least 28 px tall, and give everything room. Name colours by the look's names (bg, ink, soft, accent, onAccent, line) so the slide follows the deck's look, or a hex for a colour of the brand's own. It replaces the slide's design (the title, body and notes stay, for the outline and to say over it); elements: [] takes the design off. The slide shows its design until a layout is chosen for it (rewrite_slide layout "free" brings it back).

## set_look.set
{{look}} Every slide has it now.

## notes.lacks
A pitch usually also needs: {{lacks}}. Add what fits, or leave it out on purpose.

## notes.crowded
Crowded: slide {{slides}}. Keep a slide under {{words}} words and move the rest to its notes.

## notes.labels
Slide {{slides}} has a label for a title: make it the claim the slide proves.

## no_slide
There's no slide "{{which}}". The deck: {{deck}}. Name it by its number.

## write_deck.bare
{{which}} has a title and nothing on it: write each one's body now with rewrite_slide ({{slides}}), before you say it's done.

## write_deck.every
Every slide

## write_deck.some
{{bare}} of the {{all}} slides

## write_deck.written
The deck is written.{{fill}} {{notes}}

## add_slide.full
A deck holds {{most}} slides at most: remove one first.

## add_slide.added
Added as slide {{at}} of {{of}}.{{crowded}}

## rewrite_slide.done
Slide {{slide}} rewritten.{{crowded}}

## crowded
It's crowded ({{words}} words): keep it under {{most}} and move the rest to its notes.

## design_slide.off
Slide {{slide}}'s design is off: it's laid out by what it holds again.

## design_slide.done
Slide {{slide}} is designed: {{n}} element{{s}}.{{dropped}}{{off}}{{tight}}

## design_slide.dropped
{{n}} couldn't be drawn and were left out.

## design_slide.off_canvas
{{n}} sit off the canvas.

## deck_now
The deck now: {{deck}}.

## move_slide.moved
Moved "{{title}}" to {{at}}. The deck now: {{deck}}.

## good
What a good pitch deck needs: it is an argument in order, one idea a slide. Open on a title slide that says what's being proposed and for whom; then why now (their situation, the problem, the insight you found, from open_client and research, not guessed); the idea in one line; how it works and what it looks like (examples, a sample frame or concept, a reference); proof it will work (the workspace's past work through search_workspace and open_project, numbers, a case); the plan (deliverables, timeline), the budget when it's known; who does it; and end on the ask or next step. Eight to twelve slides. A slide's title is a claim, not a label. Its body is one line or up to three bullets, under {{words}} words; what you'd say over it goes in its notes. Give a slide a picture when it helps (ref: a reference they liked, or the workspace's own work or files put there with add_reference): proof and example slides nearly always want one.

## making.deck
This session makes a pitch deck, not a brief: the document beside the call is the deck, an ordered set of slides. {{good}}

## making.deck.build
How you build it: find the pitch first (who is in the room, what you want them to say yes to, the one thing they should remember), then lay the whole outline down with write_deck and say in a sentence how it runs. Fill it in a few slides at a time with rewrite_slide, add_slide, move_slide and remove_slide as you talk; name a slide by its number. Use everything else as you would for a brief (lookups, research, references, examples to swipe, show, asks, scratch notes): what you find goes onto slides. Don't write brief sections with write_section here unless they ask for one. They can edit any slide themselves, and reorder them. If they ask for a brief instead, call set_making and write the brief from what the deck says. Call ready when the deck argues its case from the first slide to the ask.

## making.deck.look
How it looks: the deck has one look (set_look: colours, typefaces, logo), and each slide a layout chosen by what it holds. When it's for a client, put it in their brand with set_look from open_client's kit before they have to ask; when they ask for it on brand, do it then and there, never just say you will. Most slides read best on a layout; design one by hand (design_slide) when it needs more than a layout gives: the cover, a brand moment, words over a big picture, things side by side, a diagram. A designed slide is still one idea, in the look's colours and faces, with room around everything. {{look}}

## making.deck.now
The deck now:
{{deck}}

## making.brief
This session makes a brief (the person chose it, or you did). If they ask for a pitch deck or slides instead, call set_making with deck, say so in a word, and build the deck from what the brief already holds.{{earlier}}

## making.brief.earlier
A deck from earlier in this session is kept beside it:
{{deck}}

## making.choose
Brief or deck: an ideation session makes one of two documents, and they haven't chosen (two small buttons offered it as the session opened). A brief is for work to be made: an ad, a film, a set of assets, a campaign. A deck is a pitch to present: winning a client or an account, selling an idea upward, a proposal, a budget, anything they'll put in front of a room and talk through. On your opening words, before they've said what this is, don't choose: ask what they're making. As soon as they've said anything about it, decide from what they said and call set_making on that same turn, and say which in a word ("I'll build this as a deck."); don't ask them to pick. {{unclear}}They can switch any time by asking. {{good}}

## making.choose.unclear
When it isn't clear, it's a brief.
