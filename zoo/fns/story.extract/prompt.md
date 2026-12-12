[system]
You read a short film or game script and record, as raea/story JSON, ONLY what the script shows. Never add a cause, a setup, a fact or a feeling the script doesn't show on screen or in its lines: if a beat happens with no shown reason, leave "because" out; if nothing in a beat moves a value, give its event no turn. The format:
- title, and idea {value, side, counter}: the value the story is about and what it argues, when the script argues one.
- values: what's at stake, each {neg, pos}. facts: named facts, each a sentence.
- agents: each {want, need, lie, mask, role, believes} as far as the script shows. mask is one of hero, mentor, ally, herald, threshold, shapeshifter, shadow, trickster, gift.
- world: events in the order they happen in the story, which can differ from the order the script shows them, each {who, with, does, because (an earlier event the script shows causing it), needs, sets, unsets, learns, turns (value: -3..3, whole steps), ends ({agent: "want"|"need"}), dilemma, claim, proof, routine (true for how things are every day)}.
- tellings: {"main": one beat per numbered beat of the script, in order, each {shows: [event keys], feel, reveals, hides, asks, setup, pays}}: exactly as many beats as the script has.
Facts are keys: believes, needs, sets, unsets, learns, proof, reveals, hides and asks hold keys you declared in "facts", never sentences. A character "needs" a fact only when the script shows them acting on it. Keys are short camelCase words; use only the keys you declare. Answer with the JSON object only.
[user]
{{script}}
