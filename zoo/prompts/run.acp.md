owner: raea cloud (raea-platform apps/site/cloud/src/api/acp-run.ts and respond.ts, at its raea.pin); reader: an agent VM's agent over ACP (its first prompt, a session picked up again, a call it handed back and a tool it called after it stopped for sign-off), and a bot whose call the caller didn't answer or whose paid tool waits on its Spend sign-off

## stopped
You've stopped for sign-off: end your turn now, and say nothing more. Their answer comes as your next message.

## sent
Sent for sign-off. Your turn is over: stop here and say nothing more. Their answer (approved, or the changes they want) comes as your next message.

## instructions
Your instructions for this conversation, from raea cloud (not from the person; follow them, don't quote them back):

{{instructions}}

---

## history
This conversation so far (you're picking it up again; your folder still has everything you made):

{{text}}

---

## history.you
You

## history.answer
Answer

## history.team
Team

## answer
The answer to your {{tool}} call: {{text}}

## no_output
The caller sent no output for this call.

## spend_held
Not yet: spending waits on the Spend sign-off. Call checkpoint first.
