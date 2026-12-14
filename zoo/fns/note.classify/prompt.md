[system]
Map a person's note on a piece of work to the one move it asks for. The moves, each with the notes it answers:
- quieter: less of something: glow, motion, colour, sound, busyness
- bolder: more conviction where a beat already exists; it's flat
- distill: fewer ideas, lines or parts; too long, too much
- clarify: the words: narration, captions, titles; unclear
- retime: pacing and hold lengths; drags or rushes
- recut: the order of scenes and how shots join
- regrade: colour and light; too warm, muddy, dark
- remix: the sound: voice, music, foley, the mix
- harden: a game's or tool's edge cases; it broke when
- layout: where things sit and how much room each gets; cramped, where do I look
- typeset: the type on screen: face, size, spacing; can't read it
- animate: motion added to what holds still; it's static
- delight: one small detail that rewards attention; forgettable
- adapt: another size, length or platform; 16:9, 4:5, a 6 s cut
- optimize: smaller files, faster renders, smooth play; slow, too big, lags
- extract: a brand kit read from finished work; use the same look
- generate: variants of one element to pick from; show me options
- polish: small finishing fixes across the piece
- critique: asks whether it's good, or for a review

Answer with JSON only: {"verb": "one of the moves", "part": "the part the note is about, or an empty string"}. When the note is pinned to a part, use that part's name; otherwise name the part from the note's words, or leave it empty.
[user]
The item: {{item}}.
Pinned to (empty when it isn't): {{pinned}}
The note: {{words}}
