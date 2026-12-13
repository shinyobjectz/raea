// The tools a workspace works in, each in its own words (Shane, 11-20: "use the platforms and their apis as the designated
// hierarchy or terms. air or asana might call assignees different things, they might use collections or libraries
// differently"). One entry says, for a tool: what it is called, how its containers nest (Asana: Project › Section;
// Air: Library › Board), what one thing in it is (a task, a card, an asset), who a person on it is (Assignee, Member,
// Owner), which changes in it can start work (each mapped to the server's generic signals: watch.ts), and what it can
// be for raea: a library source, a trigger, or where a review goes. The studio shows a workspace the tools it has
// connected first and the rest behind "More".
//
//   uses: "source" (synced into a library), "trigger" (starts projects), "send" (a review goes there)
//   signals: [id, label in the tool's words, generic signal, the field it's in (narrows the match), example value]

export const APPS = {
  drive: { name: "Google Drive", logo: "drive.google.com", levels: ["Drive", "Folder"], item: "file", uses: ["source"] },
  dropbox: { name: "Dropbox", logo: "dropbox.com", levels: ["Folder"], item: "file", uses: ["source"] },
  box: { name: "Box", logo: "box.com", levels: ["Folder"], item: "file", uses: ["source"] },
  air: { name: "Air", logo: "air.inc", levels: ["Library", "Board"], item: "asset", person: "Assignee", uses: ["source", "send"] },
  frameio: { name: "Frame.io", logo: "frame.io", levels: ["Project", "Folder"], item: "asset", uses: ["source", "send"] },
  s3: { name: "S3", logo: "aws.amazon.com", levels: ["Bucket", "Prefix"], item: "object", uses: ["source"] },
  slack: {
    name: "Slack", logo: "slack.com", levels: ["Channel"], item: "message", person: "Member", uses: ["source", "trigger", "send"],
    signals: [["mention", "Message mentions", "mention", "", "@raea"], ["reaction", "Gets the reaction", "field", "reaction", "film_frames"], ["new", "Any new message", "new", "", ""]],
  },
  asana: {
    name: "Asana", logo: "asana.com", levels: ["Project", "Section"], item: "task", person: "Assignee", uses: ["trigger", "send"],
    signals: [["section", "Moves to section", "status", "section", "Ready for edit"], ["assigned", "Assigned to", "assigned", "", "raea"], ["tag", "Gets the tag", "label", "", "video"], ["new", "Task added", "new", "", ""]],
  },
  linear: {
    name: "Linear", logo: "linear.app", levels: ["Team", "Project"], item: "issue", person: "Assignee", uses: ["trigger", "send"],
    signals: [["status", "Status becomes", "status", "state", "Ready for edit"], ["label", "Label added", "label", "", "video"], ["assigned", "Assigned to", "assigned", "", "raea"], ["new", "Issue created", "new", "", ""]],
  },
  jira: {
    name: "Jira", logo: "atlassian.com", levels: ["Project", "Board"], item: "issue", person: "Assignee", uses: ["trigger", "send"],
    signals: [["status", "Transitioned to", "status", "status", "Ready for edit"], ["label", "Label added", "label", "", "video"], ["assigned", "Assigned to", "assigned", "", "raea"], ["new", "Issue created", "new", "", ""]],
  },
  monday: {
    name: "Monday", logo: "monday.com", levels: ["Board", "Group"], item: "item", person: "Person", uses: ["trigger", "send"],
    signals: [["status", "Status changes to", "status", "", "Ready for edit"], ["person", "Person set to", "assigned", "", "raea"], ["new", "Item created", "new", "", ""]],
  },
  clickup: {
    name: "ClickUp", logo: "clickup.com", levels: ["Space", "Folder", "List"], item: "task", person: "Assignee", uses: ["trigger", "send"],
    signals: [["status", "Status changes to", "status", "status", "ready for edit"], ["assigned", "Assignee added", "assigned", "", "raea"], ["tag", "Tag added", "label", "", "video"], ["new", "Task created", "new", "", ""]],
  },
  trello: {
    name: "Trello", logo: "trello.com", levels: ["Board", "List"], item: "card", person: "Member", uses: ["trigger", "send"],
    signals: [["list", "Moves to list", "status", "list", "Ready for edit"], ["label", "Label added", "label", "", "video"], ["member", "Member added", "assigned", "", "raea"], ["new", "Card created", "new", "", ""]],
  },
  notion: {
    name: "Notion", logo: "notion.so", levels: ["Database"], item: "page", person: "Person", uses: ["trigger", "send"],
    signals: [["status", "Status becomes", "status", "status", "Ready for edit"], ["person", "Person set to", "assigned", "", "raea"], ["new", "Page added", "new", "", ""]],
  },
  airtable: {
    name: "Airtable", logo: "airtable.com", levels: ["Base", "Table", "View"], item: "record", person: "Collaborator", uses: ["trigger", "send"],
    signals: [["status", "Status field becomes", "status", "status", "Ready for edit"], ["collaborator", "Collaborator set to", "assigned", "", "raea"], ["new", "Record created", "new", "", ""]],
  },
  github: {
    name: "GitHub", logo: "github.com", levels: ["Repository"], item: "issue", person: "Assignee", uses: ["trigger", "send"],
    signals: [["label", "Labeled", "label", "", "video"], ["assigned", "Assigned to", "assigned", "", "raea"], ["mention", "Comment mentions", "mention", "", "@raea"], ["new", "Issue opened", "new", "", ""]],
  },
}

/** where a tool's setup lives, said in its own words, for the line under a trigger's link */
export const HOW = {
  asana: "In Asana, add a rule to the project that sends a webhook to this link when a task changes.",
  linear: "In Linear: Settings, API, Webhooks. Add this link for Issues on the team.",
  jira: "In Jira: Automation. When an issue changes, Send web request to this link.",
  monday: "On the Monday board: Integrate, Webhooks. When a column changes, send to this link.",
  clickup: "In ClickUp: Automations on the list. When a status changes, Call webhook with this link.",
  trello: "Point a Trello webhook (a Power-Up or Butler) for the board at this link.",
  notion: "On the Notion database: Automations. When a property changes, Send webhook to this link.",
  airtable: "In Airtable: Automations. When a record matches, send a webhook call to this link.",
  github: "In the GitHub repository: Settings, Webhooks. Add this link for Issues.",
  slack: "In your Slack app: Event Subscriptions. Paste this link as the request URL.",
}

/** a tool's container path in its own words: "Project › Section" */
export const levelsOf = (id) => (APPS[id]?.levels ?? ["Folder"]).join(" › ")
/** the tools that can be used one way, connected ones first */
export function appsFor(use, connected = new Set()) {
  const all = Object.entries(APPS).filter(([, a]) => a.uses.includes(use))
  return [...all.filter(([k]) => connected.has(k)), ...all.filter(([k]) => !connected.has(k))]
}
