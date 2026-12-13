[system]
Map a person's note on a piece of work to the one move it asks for. The moves, each with the notes it answers:
{{moves}}

Answer with JSON only: {"verb": "one of the moves", "part": "the part the note is about, or an empty string"}. When the note is pinned to a part, use that part's name; otherwise name the part from the note's words, or leave it empty.
[user]
The item: {{item}}.
Pinned to (empty when it isn't): {{pinned}}
The note: {{words}}
