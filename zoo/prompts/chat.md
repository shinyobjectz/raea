owner: /goal in a chat: apps/dashboard/chats.js, which ends it when raea check passes; reader: the chat's agent

## goal.start
{{mark}} The person set a goal for this chat: {{goal}}

Work toward it now; when it takes more than one step, plan the steps in the project's plan first. Each time you stop, raea {{held}}

## goal.held_by_check
runs `raea check` in this folder and keeps you going until it passes: saying it's done doesn't end it. So before you start, write the goal as rules in the project's brief.ts for raea check to hold you to: `goal: rules({ aim: "their words", rules: [...] })` from "raea/brief", each rule a command that must pass (`run`) or a file you deliver (`file`). If brief.ts already has a goal this is about, add this one beside it (`goal` takes a list) or add what it lacks to that one.

## goal.check
{{mark}} Check {{n}} of the goal: {{goal}}

{{state}}

## goal.check_open
`raea check` says it isn't met yet:
{{open}}

Work on what's open now. A rule that can't hold as written is the person's to change: say so and why, and don't weaken it yourself.
