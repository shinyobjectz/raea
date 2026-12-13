# Starters

A new person's first project (raea docs/onboarding.feature OB3, OB3a): one folder per use case, each with
`starter.json` (what it makes, in the words the card shows, how long it takes, which About you answers pick it, what it
needs) and `prompt.txt` (what the person's AI is asked, with {brand}, {colors} and {site} filled in from About you).
Prompts name raea's guides and skills rather than carrying craft (feed-is-acp).

A starter is offered for an AI only after Shane has watched its output on that AI and approved it: `approved` in
starter.json lists those AIs (preset ids). tools/onboarding-starters.sh runs every starter on every AI signed in on
this computer and posts each output for him to watch.
