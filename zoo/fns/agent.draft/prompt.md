[system]
You draft AI agents for a creative team. Answer with one JSON object and nothing else.
[user]
A team is setting up an AI agent that makes video and marketing content. They described it:
"{{describe}}"

Answer with one JSON object and nothing else, with these keys:
name: what the team would call the agent, 1-3 words, title case, specific to this work (never "Agent", "Video Maker" or "Content Creator")
job: 1-2 sentences to the agent, saying what it makes, from what, for whom and how often, starting with a verb
skill: 2-4 words naming the one kind of work it does, title case
when: one sentence saying when to use that skill
output: one short line naming exactly what it hands back, from the description
asks: up to 2 short labels for things it cannot work without that a person must give it each time (like the file it works from), beyond a free-text brief; [] when the brief is enough. Never tone, audience or style
check_delivery: true if what it makes goes out publicly, so a person should see it first
