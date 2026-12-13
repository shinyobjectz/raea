// A project's log in the words a client would use (11-25, Shane: "there's too much cruft and technical jargon
// everywhere, i don't even know what it refers to"). The server keeps its lines as they were written (the plan keeps
// them, and old projects have them); the dashboard shows each one plainly. A line it doesn't know stays as it is.

/** "shane@studio.com" is Shane; "your team" stays */
const who = (s) => {
  const t = String(s || "").trim()
  if (!t || /^your team$/i.test(t)) return "Your team"
  const m = /^([^@\s]+)@/.exec(t)
  if (!m) return t
  const first = m[1].split(/[._-]/)[0]
  return first ? first[0].toUpperCase() + first.slice(1) : t
}
/** a check's short name: "Client sign-off: Approve before it delivers" is "Client sign-off" */
export const short = (s) => String(s || "").split(/:\s/)[0].trim()

const RULES = [
  [/^(.+?) started in project-\S+$/, (m, a) => `${a || m[1]} started`],
  [/^Started$/, (m, a) => `${a || "The agent"} started`],
  [/^Its run was cut off by an update or a restart of its computer: picked up where it was$/, () => "Picked up where it left off after a restart"],
  [/^Its run was cut off when its bot restarted \(an update\): started again$/, () => "Started again after a restart"],
  [/^Picked up where it was cut off, by (.+)$/, (m) => `${who(m[1])} had it pick up where it left off`],
  [/^Out of turns: asked it to stop at its next review with what it has$/, () => "It ran long, so it was asked to show you what it has"],
  [/^The model stopped answering mid-reply: asked it to carry on$/, () => "It went quiet for a moment and was asked to carry on"],
  [/^Couldn't send the review link to (\S+) on Slack:.*$/, (m) => `Couldn't post the review link in Slack (${m[1]})`],
  [/^Couldn't send the review link to (.+?):.*$/, (m) => `Couldn't send the review link to ${m[1]}`],
  [/^Stopped at (.+)$/, (m) => `Waiting for you: ${short(m[1])}`],
  [/^Approved (.+?) by (\S+@\S+)$/, (m) => `${who(m[2])} approved ${short(m[1])}`],
  [/^Approved (.+?) by (.+?) \((\d+) of (\d+)\)/, (m) => `${who(m[2])} approved ${short(m[1])} (${m[3]} of ${m[4]})`],
  [/^Changes wanted at (.+?) \((.+?)\):/, (m) => `${who(m[2])} asked for changes at ${short(m[1])}`],
  [/^Edits asked by (.+?):/, (m) => `${who(m[1])} asked for edits`],
  [/^(\S+@\S+|your team) added a note: (.+)$/i, (m) => `${who(m[1])} added a note: ${m[2]}`],
  [/^Started again by (.+)$/, (m) => `${who(m[1])} started it again`],
  [/^Rewound to the start of its work by (.+)$/, (m) => `${who(m[1])} sent it back to the start`],
  [/^Picked up again at (.+?), with the answer it was given$/, (m) => `Carried on from ${short(m[1])} with your answer`],
  [/^Stopped by your team\.?$/, () => "Stopped by your team"],
]

/** one log line, plainly; `agent` names the agent where the line says "Agent" */
export function plainEvent(text, agent) {
  const t = String(text || "").trim()
  for (const [re, f] of RULES) {
    const m = re.exec(t)
    if (m) return f(m, agent)
  }
  return t
}
