// raea's own kind of content for each piece of the kit in the gallery (gallery.tsx)
const table = `Here is what the libraries hold, by client.

| Client | Clips | Stills | Fingerprints |
| --- | ---: | ---: | ---: |
| Inkwhorl | 48 | 12 | 3 |
| Ardenquay | 31 | 40 | 2 |
| Embertoffee | 9 | 4 | 1 |
| Wrenmarrow | 22 | 0 | 0 |

Wrenmarrow has no fingerprint yet.`
import type { ThreadProps } from "./thread"
import type { Party } from "@/kit/picker"
import type { RunTreeProps } from "@/kit/runtree"
import type { ActivityEvent, Session } from "@/kit/sessions"
import type { SetupStep } from "@/kit/setup"
import type { ThoughtMapProps } from "@/kit/thoughtmap"
import type { Workflow } from "@/kit/cards"
import type { ToolCall } from "@/components/ai/tool-call-card"

const now = Date.now(), H = 3_600_000
export const S = {
  thread: {
    title: "Explore our data",
    goal: { title: "Goal", steps: [
      { id: "report_file", title: "Report file", description: "report.md", status: "done" },
      { id: "pipe_lines", title: "Pipe lines", description: "test $(grep -c '|' report.md) -ge 4", status: "failed" },
      { id: "columns", title: "Markdown table columns", description: "every row names the workflow, how it starts and its agent", status: "pending" },
    ] },
    queue: ["Then make a swipe graph from the top three"],
    turns: [
      { k: "0", asked: "What's in our libraries, by client?", meta: "you · 2 min ago", goal: null, live: false, working: null, end: null, said: table, segs: [
        { k: "0.r0", kind: "run", title: "Read the libraries · Read the fingerprints", live: false, media: "", calls: [
          { k: "a", title: "Read the libraries", family: "feed", status: "completed", note: "", input: { method: "GET", path: "/v1/libraries" }, output: "4 libraries" },
          { k: "b", title: "Read the fingerprints", family: "feed", status: "completed", note: "", input: { method: "GET", path: "/v1/fingerprints" }, output: "6 fingerprints" },
        ] },
        { k: "0.2", kind: "text", text: table, live: false },
      ] },
      { k: "r", asked: "What did TikTok change about its ad specs?", who: "ana", meta: "1 min ago", goal: null, live: false, working: null, end: null, said: "TopView's safe zone changed in October.", next: [], ask: null, segs: [
        { k: "r.r0", kind: "run", title: "Searched the web · Read ads.tiktok.com", live: false, media: "", research: { query: "TikTok ad specifications safe zone last updated", searches: 5, sources: [{ id: "0", title: "ads.tiktok.com", url: "https://ads.tiktok.com/help" }, { id: "1", title: "newsroom.tiktok.com", url: "https://newsroom.tiktok.com" }] }, calls: [
          { k: "c", title: "Searched the web for “TikTok ad specifications”", family: "web", status: "completed", note: "" },
          { k: "d", title: "Read ads.tiktok.com", family: "web", status: "completed", note: "" },
        ] },
        { k: "r.r3", kind: "run", title: "Rendered two stills", live: false, media: "", pictures: [{ path: "stills/hook-a.png", url: "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='540' height='960'%3E%3Crect width='540' height='960' fill='%23c8553d'/%3E%3Ccircle cx='270' cy='420' r='150' fill='%23f2d0a4'/%3E%3C/svg%3E" }, { path: "stills/hook-b.png", url: "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='540' height='960'%3E%3Crect width='540' height='960' fill='%2328536b'/%3E%3Ccircle cx='270' cy='420' r='150' fill='%23c2948a'/%3E%3C/svg%3E" }], calls: [{ k: "p", title: "Rendered two stills", family: "raea", status: "completed", note: "" }] },
        { k: "r.2", kind: "text", text: "TopView's safe zone changed in October.", live: false },
      ] },
      { k: "1", asked: "Post it to Slack", meta: "you · just now", goal: null, live: false, working: null, end: { bad: false, text: "Stopped", reason: "stopped" }, said: "", segs: [] },
      { k: "f", asked: "Post the digest to Slack", meta: "3 min ago", goal: null, live: false, working: null, said: "", next: [], ask: null, end: { bad: true, text: "Slack turned the post away: the bot is not in #growth.", reason: "error" }, segs: [
        { k: "f.r0", kind: "run", title: "Read the digest · Posted to Slack", live: false, media: "", calls: [
          { k: "f1", title: "Read the digest", family: "read", status: "completed", note: "" },
          { k: "f2", title: "Listed Slack's channels", family: "tools", status: "completed", note: "" },
          { k: "f3", title: "Posted to #growth", family: "tools", status: "failed", note: "", error: "not_in_channel" },
        ] },
      ] },
      { k: "2", asked: "Make the weekly recap", files: ["footage-notes.md", "logo.png", "interview.mov"], who: "ana", meta: "just now", goal: null, live: false, working: null, end: null, said: "I can make it in either size.", next: ["Run it once now", "Change it to Fridays"], ask: { question: "Which size should the recap be made in first?", options: ["9:16", "4:5"] }, segs: [{ k: "2.0", kind: "text", text: "I can make it in either size.", live: false }] },
    ],
    onAsk: () => {},
    onRetry: () => {},
  } as ThreadProps,
  composer: { placeholder: "Ask for anything, or / for a goal, @ for something in the workspace…", files: true, commands: [{ id: "goal", name: "goal", desc: "Keep working until this is true" }], things: [{ id: "a", name: "Cutter", desc: "Agent" }, { id: "w", name: "Brief", desc: "Workflow" }, { id: "p", name: "Body shot try 2", desc: "Project" }] },
  agents: [{ id: "general", name: "General agent", desc: "Anything in the workspace" }, { id: "cutter", name: "Cutter", desc: "Cuts footage to a brief" }, { id: "critic", name: "Critic", desc: "Reviews cuts against the brief" }],
  sessions: { activeId: "b", sessions: [
    { id: "a", title: "Weekly recap, both sizes", updatedAt: now - 0.2 * H, status: "streaming" },
    { id: "b", title: "Explore our data", updatedAt: now - 2 * H, pinned: true },
    { id: "c", title: "TikTok's new safe zone", updatedAt: now - 26 * H, unread: true },
    { id: "d", title: "Post the digest to Slack", updatedAt: now - 30 * H, status: "error" },
    { id: "e", title: "Hooks for the spring drop", updatedAt: now - 4 * 24 * H },
    { id: "f", title: "Fingerprint from last month's winners", updatedAt: now - 40 * 24 * H },
  ] as Session[] },
  away: { title: "While you were away", maxRows: 4, events: [
    { id: "1", kind: "approval", title: "Body care launch", summary: "The plan is ready: three 9:16 cuts, one hook each.", source: { name: "Cutter" }, at: now - 0.4 * H },
    { id: "2", kind: "failed", title: "Post the digest to Slack", summary: "Slack turned the post away: the bot is not in #growth.", source: { name: "General agent" }, at: now - 1.5 * H },
    { id: "3", kind: "completed", title: "Explore our data", summary: "Four libraries, six fingerprints. Wrenmarrow has none yet.", source: { name: "General agent" }, at: now - 3 * H },
    { id: "4", kind: "completed", title: "Weekly recap", summary: "Both sizes are in the project's folder.", source: { name: "Cutter" }, at: now - 5 * H },
    { id: "5", kind: "completed", title: "TikTok's new safe zone", summary: "TopView's safe zone changed in October.", source: { name: "General agent" }, at: now - 9 * H },
  ] as ActivityEvent[] },
  dock: [{ id: "g1", title: "Skincare hooks" }, { id: "f", title: "Files", busy: true }, { id: "g2", title: "Mobile game ads, Q4" }],
  document: { title: "notes/report.md", filename: "report.md", document: true, language: "markdown", content: "# What the libraries hold\n\nFour libraries, **six** fingerprints.\n\n- Inkwhorl: 48 clips\n- Ardenquay: 31 clips\n\n| Client | Clips |\n| --- | ---: |\n| Embertoffee | 9 |\n| Wrenmarrow | 22 |" },
  code: { title: "cuts/hook-a.tsx", filename: "hook-a.tsx", document: false, language: "tsx", content: "export function HookA({ title }: { title: string }) {\n  // the first second is the hook\n  return <Caption at={0} for={1}>{title}</Caption>\n}\n" },
  context: { title: "What the agent is holding", model: "General agent", used: 912_000, size: 1_048_576, label: "This chat so far" },
  usage: { title: "Paid tools this month", used: 43.2, limit: 50, resetsAt: new Date(now + 9 * 24 * H).toISOString() },
  parties: [
    { actor: { id: "agent:ag-main", name: "Raea", kind: "agent" }, status: "working", task: "Recipe reels", since: now - 5 * H },
    { actor: { id: "agent:ag-critic", name: "Critic", kind: "agent" }, detail: "Agent", status: "idle" },
    { actor: { id: "email:ana@studio.test", name: "You", kind: "person" }, detail: "Admin" },
    { actor: { id: "email:ben@studio.test", name: "Ben Okafor", kind: "person" }, detail: "Member" },
    { actor: { id: "email:chloe@studio.test", name: "Chloe Park", kind: "person" }, detail: "Member" },
  ] as Party[],
  setup: { title: "Get set up", completeTitle: "You're set up", steps: [
    { id: "workspace", title: "Make your workspace", status: "done" },
    { id: "team", title: "Invite your team", status: "todo", description: "Stops can wait on them, and they can be in the loop.", action: "Invite" },
    { id: "agent", title: "Connect your coding agent", status: "todo", description: "Claude Code or Codex works here as you: it sees what waits on it and answers.", action: "Copy the command" },
  ] as SetupStep[] },
  tree: { defaultExpanded: ["ideate", "make-scene"], agents: [{ id: "ideate", name: "Ideate", status: "running", step: "Talking it through while the rest works", startedAt: now - 95_000, agents: [
    { id: "think", name: "Thinking it through", status: "done", step: "4 thoughts, 3 links · Does the gull make a sound?", startedAt: now - 90_000, endedAt: now - 82_000 },
    { id: "make-scene", name: "Scene maker · fast", status: "running", task: "show me the place in 3d", startedAt: now - 40_000, steps: [
      { id: "read", label: "Reading the brief and the ask", status: "done" }, { id: "draw", label: "Drawing: 20 things so far", status: "done" }, { id: "check", label: "Checking the scene against the ask", status: "running" }] },
    { id: "agent", name: "Workspace agent", status: "error", step: "didn't work", task: "find the seagull ads", output: "The library search timed out.", startedAt: now - 30_000, endedAt: now - 12_000 },
    { id: "task-1", name: "Make a mood board", status: "queued" },
  ] }] } as RunTreeProps,
  map: { title: "What I'm thinking", findLabel: "Find a thought",
    kinds: [{ id: "idea", color: "#2f7de1", label: "Idea", plural: "Ideas" }, { id: "audience", color: "#e8622c", label: "Audience", plural: "Audiences" }, { id: "tension", color: "#1faa77", label: "Tension", plural: "Tensions" }, { id: "question", color: "#e5a00d", label: "Question", plural: "Questions" }],
    words: [{ id: "supports", label: "Supports", inverse: "Supported by" }, { id: "answers", label: "Answers", inverse: "Answered by" }, { id: "against", label: "Pulls against", inverse: "Pulled against by" }],
    thoughts: [
      { id: "t1", label: "The gull owns the castle", kind: "idea", note: "The whole ad from the gull's side: the players are the intruders." },
      { id: "t2", label: "Players who quit at level 3", kind: "audience", note: "They know the castle, and never saw past the gate." },
      { id: "t3", label: "Deadpan vs. the game's chaos", kind: "tension" },
      { id: "t4", label: "Does the gull make a sound?", kind: "question" },
      { id: "t5", label: "A keeper who never looks up", kind: "idea" },
      { id: "t6", label: "People who mute their phone", kind: "audience" },
    ],
    links: [{ from: "t1", to: "t2", why: "supports" }, { from: "t3", to: "t1", why: "against" }, { from: "t4", to: "t1", why: "answers" }, { from: "t5", to: "t1", why: "supports" }, { from: "t6", to: "t4", why: "against" }],
  } as ThoughtMapProps,
  plan: { title: "Plan", name: "Body care launch: three hooks", summary: "Three 9:16 cuts from the street interviews, one hook each. Next: cut the first.", preview: 3, approveLabel: "Approve the plan", steps: ["Pull the three strongest answers from the interviews", "Cut a 20 second edit per hook, captions in the brand face", "Mix: music ducked under speech", "Stop for review before any resizes"] },
  cited: { title: "From the web", text: "- **Aspect ratio:** vertical 9:16 at 1080 × 1920 px; 4:5 and 1:1 are also taken. [1]\n- **Length:** up to 3 minutes, but only the first 60 seconds play in the Shorts feed. [2]\n- **Safe zone:** keep logos and text clear of the top 288 px and the bottom 672 px. [3]", sources: [
    { id: "1", title: "About video ad formats", url: "https://support.google.com/google-ads/answer/2375464" }, { id: "2", title: "YouTube Shorts ads: specs and best practices", url: "https://support.google.com/youtube/answer/12345" }, { id: "3", title: "Safe areas for vertical video", url: "https://www.thinkwithgoogle.com/safe-areas" }] },
  research: { query: "What did TikTok change about its ad specs most recently?", steps: [{ label: "Searched 5 times", done: true }, { label: "Reading pages: 2 so far", done: false }], sources: [{ id: "1", title: "ads.tiktok.com", url: "https://ads.tiktok.com/help/article/topview-ad-specifications" }, { id: "2", title: "newsroom.tiktok.com", url: "https://newsroom.tiktok.com" }, { id: "3", title: "socialmediatoday.com", url: "https://www.socialmediatoday.com" }] },
  workflows: { title: "Workflows", workflows: [
    { id: "a", kind: "manual", name: "Brief", detail: "Started by its form · Agent", on: true },
    { id: "b", kind: "schedule", name: "Daily digest", detail: "On a schedule · Agent", on: true, at: new Date(now + 20 * H).toISOString() },
    { id: "c", kind: "webhook", name: "New footage", detail: "Started by a webhook · Cutter", on: false },
  ] as Workflow[] },
  schedule: { name: "Daily digest", note: "Posts to #growth", repeats: "Every day", at: new Date(now + 20 * H).toISOString() },
  table: { title: "Client", head: ["Client", "Clips", "Stills", "Fingerprints"], numeric: [false, true, true, true],
    rows: [["Inkwhorl", "48", "12", "3"], ["Ardenquay", "31", "40", "2"], ["Embertoffee", "9", "4", "1"], ["Wrenmarrow", "22", "0", "0"]],
    values: [[null, 48, 12, 3], [null, 31, 40, 2], [null, 9, 4, 1], [null, 22, 0, 0]] },
  pictures: [{ id: "a", url: "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='540' height='960'%3E%3Crect width='540' height='960' fill='%23c8553d'/%3E%3Ccircle cx='270' cy='420' r='150' fill='%23f2d0a4'/%3E%3C/svg%3E", alt: "hook-a.png" }, { id: "b", url: "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='540' height='960'%3E%3Crect width='540' height='960' fill='%2328536b'/%3E%3Ccircle cx='270' cy='420' r='150' fill='%23c2948a'/%3E%3C/svg%3E", alt: "hook-b.png" }],
  question: { title: "A choice to make", question: "Which size should the recap be made in first?", options: ["9:16", "4:5"] },
  next: ["Run it once now", "Change it to weekly", "Who gets the digest?"],
  queue: ["Then make a swipe graph from the top three", "And post it to #growth"],
  recovery: { title: "This reply failed", steps: [{ id: "end", title: "Stopped during Posted to #growth", error: "Slack turned the post away: the bot is not in #growth.", detail: "not_in_channel" }] },
  files: [{ id: "0", name: "footage-notes.md", mediaType: "text/markdown" }, { id: "1", name: "logo.png", mediaType: "image/png" }, { id: "2", name: "interview.mov", mediaType: "video/quicktime" }],
  markdown: table,
  calls: [
    { id: "a", name: "feed", title: "Read the libraries", status: "done", input: { method: "GET", path: "/v1/libraries" }, output: "4 libraries" },
    { id: "b", name: "feed", title: "Read the fingerprints", status: "done", input: { method: "GET", path: "/v1/fingerprints" }, output: "6 fingerprints" },
  ] as ToolCall[],
}
