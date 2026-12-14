owner: raea cloud (raea-platform apps/site/cloud/src/harness/voice-blocks.ts, at its raea.pin); reader: Ideate's voice model in raea cloud (its show tool: each block it can compose, what the block is and the words for its fields)

## block.text
a paragraph or two

## block.heading
a heading inside the stack

## block.callout
something to notice: a risk, a rule, a tip

## block.quote
someone's words: a comment, a line, a review

## block.image
one picture

## block.video
one clip, playable

## block.audio
one sound, playable

## block.gallery
a mood board or a set of pictures; with pick, they choose from it

## block.table
rows and columns: a shot list, a budget, a schedule, a comparison of numbers

## block.list
a short list

## block.stats
a few big numbers

## block.chart
numbers drawn: over time, across things, shares of a whole

## block.timeline
what happens when: a production schedule, a launch plan, a film's beats

## block.steps
steps in order: a process, a plan

## block.compare
two to four options side by side; with pick, they choose one

## block.palette
one palette's colours; with pick, they choose a colour from it (to choose between whole palettes, use cards with colors)

## block.cards
things as cards: personas, characters, locations, products, palette or look options; with pick, they choose

## block.pairs
facts as name and value: a spec, a profile

## block.code
exact text to copy: a caption, a hashtag set, a prompt

## block.link
a page to open

## block.progress
how far along something is

## block.divider
a break between parts

## block.input
something typed: a name, a number, a date, a colour, a paragraph

## block.choice
one or more of a few options

## block.toggle
yes or no

## block.slider
a number in a range: a length, a budget, how bold

## block.rating
a score

## block.rank
things put in order of what matters most

## block.checklist
things ticked off: mandatories, deliverables

## block.buttons
a quick answer in one tap: it submits at once

## item.src
a picture's, clip's or sound's https address

## item.ref
a liked reference's or a library item's id, instead of src

## item.caption
a line under it

## item.title
a card's or column's title

## item.body
a card's words

## item.tag
a small label

## item.label
a name: a stat's, a step's, a fact's, a moment's

## item.note
a line of detail

## item.at
when: a time, a date, a beat ("0:03", "Week 2")

## item.hex
a colour, #rrggbb

## item.name
a colour's or a series' name

## item.points
a compare column's points

## item.colors
a card's or compare column's swatches, #rrggbb each: a palette as one option among several

## item.values
a chart series' numbers, one for each label

## field.id
for a block that asks or can be picked from: the key its answer comes back under, a short word

## field.label
its label or question

## field.text
its words (Markdown in text; plain elsewhere)

## field.by
a quote's author

## field.tone
a callout's tone

## field.src
an https address of a picture, clip or sound

## field.ref
a liked reference's or library item's id, instead of src

## field.url
a link's https address

## field.lang
a code block's language

## field.kind
the kind of an input (text, long, number, email, url, date, time, color) or of a chart (bar, line, pie)

## field.unit
a chart's or slider's unit ("s", "$", "%")

## field.placeholder
an input's hint

## field.required
this must be answered

## field.multi
a choice that takes more than one

## field.ordered
a numbered list

## field.pick
gallery, cards, compare, palette: let them pick

## field.value
a starting value: text, a number, true or false, or a list

## field.options
a choice's or buttons' options

## field.columns
a table's column names (strings), or a compare's columns (objects: title, points, src|ref, tag)

## field.row
a row's cells

## field.rows
a table's rows

## field.labels
a chart's labels along the bottom

## field.series
a chart's series: name and values

## field.colors
a palette's colours: hex and name

## field.items
a list's, rank's or checklist's strings, or objects for gallery, stats, timeline, steps, cards and pairs

## show
Show them something the other components can't: compose it from blocks, stacked top to bottom, risen over the brief. Use it whenever seeing beats hearing (a table, a chart, a timeline, a mood board, side-by-side options, a palette, a spec) or when you need something a sentence can't collect (a form, a number on a slider, a ranking, a checklist). Keep it small: one to five blocks. Blocks that show: {{shows}}. Blocks that ask, each with an id: {{asks}}. What they enter or pick comes back as their next message, keyed by id. When they're to choose between things, give that block pick and an id; to choose between whole palettes or looks, use cards with colors and pick. Call it once a turn. With only blocks that show, it stays up until they put it away and nothing comes back. keep writes it into the brief under that heading as well.

## show.title
what this is, a few words

## show.note
one line under the title, if it helps

## show.blocks
the blocks, top to bottom

## show.submit
the button's words when it asks for something ("Use these"); Done by default

## show.keep
also write it into the brief under this heading (what shows only: a table, a list, a timeline)
